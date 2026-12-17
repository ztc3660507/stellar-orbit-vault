import {
  Account,
  Address,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk'
import { hashText, type Quote } from './crypto.ts'
import { errors, type Agent, type Vault } from './policy.ts'

export const RPC = 'https://soroban-testnet.stellar.org'
export const OWNER = 'GC3QPEUXLOIGW7MBCRT5A3DMKN2ADITWMRRLA77CLDH7TGO7RMC4GMMK'
export const PROVIDER = 'GDJHX7JY2SX6UJG2GNJ3BEPDKTWUXLITIVOUTK7J5D24IOLK34MNVLTQ'
export const SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC'
export const EXPLORER = 'https://stellar.expert/explorer/testnet/'
export const names = ['agent-alpha', 'agent-beta']
export const address = (s: string) => new Address(s).toScVal()
export const bytes = (b: Uint8Array) => nativeToScVal(b, { type: 'bytes' })
export const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' })
export const u64 = (n: bigint) => nativeToScVal(n, { type: 'u64' })
export const u32 = (n: number) => nativeToScVal(n, { type: 'u32' })
export const settlementArgs = (q: Quote, sig: Uint8Array) => [
  bytes(q.agentId),
  address(q.merchant),
  i128(q.amount),
  bytes(q.resourceHash),
  u64(q.nonce),
  u32(q.deadline),
  bytes(sig),
]

export async function request<T>(method: string, params?: object, timeout = 12000): Promise<T> {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeout),
  })
  if (!r.ok) throw new Error('RPC HTTP ' + r.status)
  const data = await r.json()
  if (data.error || !data.result) throw new Error(data.error?.message || 'Empty RPC response')
  return data.result
}

export interface RawSimulation {
  error?: string
  latestLedger: number
  cost?: { cpuInsns?: string; memBytes?: string }
  transactionData?: string
  events?: string[]
  results?: { xdr: string }[]
}
export function metrics(events: string[] = []) {
  const values: Record<string, number> = {}
  for (const encoded of events) {
    const { topics, data } = xdr.DiagnosticEvent.fromXdr(encoded, 'base64').event.body.value
    if (topics.length === 2 && scValToNative(topics[0]) === 'core_metrics') {
      values[String(scValToNative(topics[1]))] = Number(scValToNative(data))
    }
  }
  return { cpu: values.cpu_insn ?? null, memory: values.mem_byte ?? null }
}
export function parseSimulation(raw: RawSimulation) {
  const message = raw.error || ''
  const match = message.match(/Error\(Contract,\s*#(\d+)\)/)
  const code = match ? Number(match[1]) : null
  const cost = metrics(raw.events)
  const accepted = !message && !!raw.results?.[0]?.xdr
  const status = accepted
    ? 'Accepted'
    : (code && errors[code]) || message.match(/Error\(([^)]+)\)/)?.[1] || 'RPC error'
  return {
    accepted,
    code,
    status,
    ledger: raw.latestLedger,
    detail: message.slice(0, 450),
    cpu: raw.cost?.cpuInsns ? Number(raw.cost.cpuInsns) : cost.cpu,
    memory: raw.cost?.memBytes ? Number(raw.cost.memBytes) : cost.memory,
    instructionBudget: raw.transactionData
      ? xdr.SorobanTransactionData.fromXdr(raw.transactionData, 'base64').resources.instructions
      : null,
  }
}

export function simulate(contract: string, method: string, args: xdr.ScVal[] = []) {
  const tx = new TransactionBuilder(new Account(PROVIDER, '0'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(contract).call(method, ...args))
    .setTimeout(90)
    .build()
  return request<RawSimulation>('simulateTransaction', { transaction: tx.toXDR() })
}
export async function view<T>(contract: string, method: string, args: xdr.ScVal[] = []): Promise<T> {
  const raw = await simulate(contract, method, args)
  if (raw.error || !raw.results?.[0]) throw new Error(parseSimulation(raw).status)
  return scValToNative(xdr.ScVal.fromXdr(raw.results[0].xdr, 'base64')) as T
}
export async function network() {
  const [version, ledger] = await Promise.all([
    request<{ protocolVersion: number }>('getVersionInfo'),
    request<{ sequence: number; protocolVersion: number }>('getLatestLedger'),
  ])
  if (version.protocolVersion !== ledger.protocolVersion) throw new Error('Protocol mismatch')
  return { protocol: version.protocolVersion, ledger: ledger.sequence }
}
export async function state(id: string) {
  const [vault, ...agents] = await Promise.all([
    view<Vault>(id, 'get_vault_info'),
    ...names.map((label) => view<Agent>(id, 'get_agent', [bytes(hashText(label))])),
  ] as const)
  if (vault.token !== SAC || agents.some((p, i) => p.label !== names[i]))
    throw new Error('Unrecognized vault')
  return { vault, agents }
}
