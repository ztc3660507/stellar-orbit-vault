import type { Quote } from './crypto.ts'

export const XLM = 10_000_000n
export const errors = [
  '',
  'AlreadyInitialized',
  'NotInitialized',
  'InvalidAmount',
  'InvalidPolicy',
  'AgentAlreadyExists',
  'AgentNotFound',
  'AgentFrozen',
  'UnauthorizedMerchant',
  'QuoteExpired',
  'PerTxCapExceeded',
  'WindowCapExceeded',
  'ReceiptReplayed',
  'InsufficientVaultBalance',
] as const

export function stroops(input: string) {
  if (!/^\d{1,32}(\.\d{1,7})?$/.test(input)) throw new Error('Enter XLM with up to 7 decimals')
  const [whole, part = ''] = input.split('.')
  return BigInt(whole) * XLM + BigInt(part.padEnd(7, '0'))
}
export function xlm(value: bigint, digits = 0) {
  const part = (value % XLM).toString().padStart(7, '0').replace(/0+$/, '').padEnd(digits, '0')
  return (value / XLM).toLocaleString('en-US') + (part ? '.' + part : '')
}
export type Agent = {
  label: string
  frozen: boolean
  max_per_tx: bigint
  max_per_window: bigint
  window_ledgers: number
  allowed_merchant: string
  window_spent: bigint
  total_settled: bigint
  agent_pk?: Uint8Array
}
export type Vault = {
  owner: string
  token: string
  policy_nonce: bigint
  balance: bigint
  total_settled: bigint
  active_agents: number
  frozen_agents: number
  pq_pubkey?: Uint8Array
}
export function policyCode(p: Agent, q: Quote, ledger: number, spentNonces: bigint[], balance: bigint) {
  if (p.frozen) return 7
  if (q.amount <= 0n) return 3
  if (q.merchant !== p.allowed_merchant) return 8
  if (ledger > q.deadline) return 9
  if (spentNonces.includes(q.nonce)) return 12
  if (q.amount > p.max_per_tx) return 10
  if (q.amount > p.max_per_window - p.window_spent) return 11
  if (q.amount > balance) return 13
  return 0
}
export const rollingSpend = (items: { ledger: number; amount: bigint }[], now: number, window: number) =>
  items.reduce((sum, it) => (it.ledger <= now && now - it.ledger < window ? sum + it.amount : sum), 0n)
