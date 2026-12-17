import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js'
import { p256 } from '@noble/curves/nist.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concatBytes, bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'

export { bytesToHex as hex, hexToBytes as unhex, sha256 }
export const hashText = (s: string) => sha256(utf8ToBytes(s))
export const context = utf8ToBytes('orbit-vault-v1')
const fixed = (b: Uint8Array, n: number) => {
  if (b.length !== n) throw new RangeError('Expected ' + n + ' bytes')
  return b
}
function address(s: string, contract = false) {
  if (!(contract ? /^C[A-Z2-7]{55}$/ : /^[GC][A-Z2-7]{55}$/).test(s))
    throw new Error('Expected a 56-character Stellar address')
  return utf8ToBytes(s)
}
function integer(n: bigint, size: number, signed = false) {
  const bits = size * 8
  if ((signed ? BigInt.asIntN(bits, n) : BigInt.asUintN(bits, n)) !== n)
    throw new RangeError('Integer outside wire range')
  return hexToBytes(
    BigInt.asUintN(bits, n)
      .toString(16)
      .padStart(size * 2, '0'),
  )
}
const u64 = (n: bigint) => integer(n, 8)
const u32 = (n: number) => integer(BigInt(n), 4)
const i128 = (n: bigint) => integer(n, 16, true)
const start = (name: string, id: string) =>
  concatBytes(utf8ToBytes('ORBITVAULT:' + name + ':v1'), address(id, true))

export interface Policy {
  agentId: Uint8Array
  agentPk: Uint8Array
  maxPerTx: bigint
  maxPerWindow: bigint
  windowLedgers: number
  merchant: string
}
export interface Quote {
  agentId: Uint8Array
  merchant: string
  amount: bigint
  resourceHash: Uint8Array
  nonce: bigint
  deadline: number
}
export function registerPayload(id: string, nonce: bigint, p: Policy) {
  if (p.agentPk[0] !== 4) throw new Error('Uncompressed P-256 key required')
  return concatBytes(
    start('REGISTER_AGENT', id),
    u64(nonce),
    fixed(p.agentId, 32),
    fixed(p.agentPk, 65),
    i128(p.maxPerTx),
    i128(p.maxPerWindow),
    u32(p.windowLedgers),
    address(p.merchant),
  )
}
export const freezePayload = (id: string, nonce: bigint, agent: Uint8Array) =>
  concatBytes(start('FREEZE_AGENT', id), u64(nonce), fixed(agent, 32))
export const withdrawPayload = (id: string, nonce: bigint, to: string, amount: bigint) =>
  concatBytes(start('WITHDRAW', id), u64(nonce), address(to), i128(amount))
export const settlePayload = (id: string, q: Quote) =>
  concatBytes(
    start('SETTLE_X402', id),
    fixed(q.agentId, 32),
    address(q.merchant),
    i128(q.amount),
    fixed(q.resourceHash, 32),
    u64(q.nonce),
    u32(q.deadline),
  )

export const guardianKey = () => ml_dsa44.keygen()
export const signGuardian = (message: Uint8Array, sk: Uint8Array) => ml_dsa44.sign(message, sk, { context })
export const verifyGuardian = (sig: Uint8Array, message: Uint8Array, pk: Uint8Array) =>
  ml_dsa44.verify(sig, message, pk, { context })
export function sessionKey() {
  const secretKey = p256.utils.randomSecretKey()
  return { secretKey, publicKey: p256.getPublicKey(secretKey, false) }
}
const options = { prehash: false, lowS: true, format: 'compact' } as const
export const signSession = (message: Uint8Array, sk: Uint8Array) => p256.sign(sha256(message), sk, options)
export const verifySession = (sig: Uint8Array, message: Uint8Array, pk: Uint8Array) =>
  p256.verify(sig, sha256(message), pk, options)
