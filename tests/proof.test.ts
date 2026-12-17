import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import proof from '../web/src/data/testnet-deployment.json'
import {
  hex,
  unhex,
  hashText,
  sha256,
  verifySession,
  verifyGuardian,
  registerPayload,
  freezePayload,
  settlePayload,
} from '../web/src/lib/crypto.ts'
import { SAC, PROVIDER, EXPLORER } from '../web/src/lib/stellar-rpc.ts'
import { errors } from '../web/src/lib/policy.ts'

it('binds the downloadable WASM and transaction links to the proof', () => {
  expect(hex(sha256(readFileSync('artifacts/orbit_vault.wasm')))).toBe(proof.wasmHash)
  expect(proof.transactions).toHaveLength(9)
  for (const tx of proof.transactions) {
    expect(tx.hash).toMatch(/^[a-f0-9]{64}$/)
    expect(tx.url).toBe(EXPLORER + 'tx/' + tx.hash)
    expect(tx.cpu).toBeGreaterThan(0)
    expect(tx.memory).toBeGreaterThan(0)
  }
  expect(proof.transactions.at(-1)?.authEntries).toBe(0)
  expect(proof.probes.map((p) => p.status)).toEqual([10, 12, 8, 7].map((i) => errors[i]))
  expect(JSON.stringify(proof)).not.toMatch(/"[^"]*(secret|private|seed)[^"]*"\s*:|\bS[A-Z2-7]{55}\b/i)
})
it('re-verifies all three on-chain guardian signatures with the exact contract bytes', () => {
  expect(proof.approvals).toHaveLength(3)
  for (const [i, approval] of proof.approvals.entries()) {
    const p = proof.agents.find((a) => a.agentId === approval.agentId)!
    expect(p.agentId).toBe(hex(hashText(p.label)))
    const agentId = unhex(p.agentId)
    const payload =
      i === 2
        ? freezePayload(proof.contractId, 2n, agentId)
        : registerPayload(proof.contractId, BigInt(i), {
            agentId,
            agentPk: unhex(p.agent_pk),
            maxPerTx: BigInt(p.max_per_tx),
            maxPerWindow: BigInt(p.max_per_window),
            windowLedgers: p.window_ledgers,
            merchant: p.allowed_merchant,
          })
    expect(verifyGuardian(unhex(approval.signature), payload, unhex(proof.vault.pq_pubkey))).toBe(true)
  }
})
it('verifies the two HTTP 402 retries and provider deltas', () => {
  expect(proof.token).toBe(SAC)
  expect(proof.quotes).toHaveLength(2)
  const alpha = proof.agents[0]
  for (const q of proof.quotes) {
    expect(q.http).toEqual([402, 200])
    expect(q.required.accepts[0].payTo).toBe(PROVIDER)
    expect(BigInt(q.after) - BigInt(q.before)).toBe(BigInt(q.amount))
    const msg = settlePayload(proof.contractId, {
      agentId: unhex(alpha.agentId),
      merchant: PROVIDER,
      amount: BigInt(q.amount),
      resourceHash: hashText(q.path),
      nonce: BigInt(q.nonce),
      deadline: q.deadline,
    })
    expect(hex(sha256(msg))).toBe(q.receiptId)
    expect(verifySession(unhex(q.signature), msg, unhex(alpha.agent_pk))).toBe(true)
  }
})
