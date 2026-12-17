import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { Networks, TransactionBuilder, scValToNative, Address } from '@stellar/stellar-sdk'
import { request, EXPLORER, SAC, PROVIDER, view, bytes, u64 } from '../web/src/lib/stellar-rpc.ts'
import {
  hex,
  unhex,
  hashText,
  sha256,
  freezePayload,
  registerPayload,
  settlePayload,
  verifyGuardian,
  verifySession,
} from '../web/src/lib/crypto.ts'

export async function archiveApprovals(proof) {
  const approvals = []
  for (const record of proof.transactions.filter((t) => /^(register_agent|freeze_agent)/.test(t.step))) {
    const raw = await request('getTransaction', { hash: record.hash })
    assert.equal(raw.status, 'SUCCESS')
    assert.equal(raw.ledger, record.ledger)
    const tx = TransactionBuilder.fromXDR(raw.envelopeXdr, Networks.TESTNET)
    assert.equal(hex(tx.hash()), record.hash)
    const fn = tx.operations[0].func.value
    assert.equal(Address.fromScAddress(fn.contractAddress).toString(), proof.contractId)
    const method = new TextDecoder().decode(fn.functionName.bytes)
    assert.equal(method, record.step.split(' / ')[0])
    const id = hex(scValToNative(fn.args[0]))
    const agent = proof.agents.find((a) => a.agentId === id)
    const policyNonce = approvals.length
    const message =
      method === 'freeze_agent'
        ? freezePayload(proof.contractId, BigInt(policyNonce), unhex(id))
        : registerPayload(proof.contractId, BigInt(policyNonce), {
            agentId: unhex(id),
            agentPk: unhex(agent.agent_pk),
            maxPerTx: BigInt(agent.max_per_tx),
            maxPerWindow: BigInt(agent.max_per_window),
            windowLedgers: agent.window_ledgers,
            merchant: agent.allowed_merchant,
          })
    const signature = scValToNative(fn.args.at(-1))
    assert.ok(verifyGuardian(signature, message, unhex(proof.vault.pq_pubkey)))
    approvals.push({ method, agentId: id, policyNonce, hash: record.hash, signature: hex(signature) })
  }
  assert.equal(approvals.length, 3)
  return approvals
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = 'web/src/data/testnet-deployment.json'
  const proof = JSON.parse(readFileSync(file))
  assert.equal(proof.token, SAC)
  assert.equal(proof.merchant, PROVIDER)
  const chain = await view(proof.contractId, 'get_vault_info')
  assert.equal(chain.owner, proof.owner)
  assert.equal(hex(chain.pq_pubkey), proof.vault.pq_pubkey)
  assert.equal(chain.token, SAC)
  const approvals = await archiveApprovals(proof)
  for (const tx of proof.transactions) {
    const raw = await request('getTransaction', { hash: tx.hash })
    assert.equal(raw.status, 'SUCCESS')
    assert.equal(raw.ledger, tx.ledger)
    const parsed = TransactionBuilder.fromXDR(raw.envelopeXdr, Networks.TESTNET)
    assert.equal(hex(parsed.hash()), tx.hash)
    assert.equal(tx.url, EXPLORER + 'tx/' + tx.hash)
    console.log('Verified', tx.ledger, tx.step)
  }
  const alpha = proof.agents[0]
  for (const q of proof.quotes) {
    const msg = settlePayload(proof.contractId, {
      agentId: unhex(alpha.agentId),
      merchant: PROVIDER,
      amount: BigInt(q.amount),
      resourceHash: hashText(q.path),
      nonce: BigInt(q.nonce),
      deadline: q.deadline,
    })
    assert.equal(hex(sha256(msg)), q.receiptId)
    assert.ok(verifySession(unhex(q.signature), msg, unhex(alpha.agent_pk)))
    const receipt = await view(proof.contractId, 'get_receipt', [
      bytes(unhex(alpha.agentId)),
      u64(BigInt(q.nonce)),
    ])
    assert.equal(hex(receipt.receipt_id), q.receiptId)
  }
  if (process.argv.includes('--archive'))
    writeFileSync(file, JSON.stringify({ ...proof, approvals }, null, 2) + '\n')
  else assert.deepEqual(approvals, proof.approvals)
  console.log('Verified two signed receipts and three guardian approvals.')
}
