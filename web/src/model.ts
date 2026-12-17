import proof from './data/testnet-deployment.json'
import { unhex } from './lib/crypto'
import type { Agent, Vault } from './lib/policy'
export { proof }
export const fmt = (value: number) => value.toLocaleString('en-US')
export const short = (s: string, n = 6) => s.slice(0, n) + '…' + s.slice(-n)
export const id = proof.contractId
export const snapshot: { agents: Agent[]; vault: Vault } = {
  vault: {
    ...proof.vault,
    balance: BigInt(proof.vault.balance),
    total_settled: BigInt(proof.vault.total_settled),
    policy_nonce: BigInt(proof.vault.policy_nonce),
    pq_pubkey: unhex(proof.vault.pq_pubkey),
  },
  agents: proof.agents.map((p) => ({
    ...p,
    agent_pk: unhex(p.agent_pk),
    window_spent: BigInt(p.window_spent),
    max_per_tx: BigInt(p.max_per_tx),
    max_per_window: BigInt(p.max_per_window),
    total_settled: BigInt(p.total_settled),
  })),
}
export type Data = typeof snapshot & { ledger: number }
