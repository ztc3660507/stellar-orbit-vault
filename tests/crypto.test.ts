import { describe, it, expect } from 'vitest'
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js'
import { p256 } from '@noble/curves/nist.js'
import {
  registerPayload,
  freezePayload,
  withdrawPayload,
  settlePayload,
  hashText,
  sha256,
  hex,
  context,
  guardianKey,
  sessionKey,
  signGuardian,
  signSession,
  verifyGuardian,
  verifySession,
} from '../web/src/lib/crypto.ts'
import { PROVIDER, SAC } from '../web/src/lib/stellar-rpc.ts'

const id = hashText('agent-alpha')
const pk = Uint8Array.of(4, ...new Array(64).fill(0xab))
const nonce = 0x0123456789abcdefn
const amount = 0x102030405060708090a0b0c0d0e0f10n
const resource = hashText('/v1/market-oracle')
const quote = { agentId: id, merchant: PROVIDER, amount, resourceHash: resource, nonce, deadline: 0x11223344 }
const pre = (name: string) => Buffer.from('ORBITVAULT:' + name + ':v1' + SAC, 'ascii').toString('hex')
const merchant = Buffer.from(PROVIDER, 'ascii').toString('hex')
const n = '0123456789abcdef',
  a = '0102030405060708090a0b0c0d0e0f10'
describe('canonical byte sequences', () => {
  it('register', () => {
    const bytes = registerPayload(SAC, nonce, {
      agentId: id,
      agentPk: pk,
      merchant: PROVIDER,
      maxPerTx: amount,
      maxPerWindow: (1n << 127n) - 1n,
      windowLedgers: 0x11223344,
    })
    expect(hex(bytes)).toBe(
      pre('REGISTER_AGENT') +
        n +
        hex(id) +
        '04' +
        'ab'.repeat(64) +
        a +
        '7f' +
        'ff'.repeat(15) +
        '11223344' +
        merchant,
    )
  })
  it('freeze', () => expect(hex(freezePayload(SAC, nonce, id))).toBe(pre('FREEZE_AGENT') + n + hex(id)))
  it('withdraw includes signed i128', () =>
    expect(hex(withdrawPayload(SAC, nonce, PROVIDER, -2n))).toBe(
      pre('WITHDRAW') + n + merchant + 'ff'.repeat(15) + 'fe',
    ))
  it('shares the Rust withdrawal vector', () =>
    expect(hex(sha256(withdrawPayload(SAC, nonce, PROVIDER, -2n)))).toBe(
      'eb1b3a7e35e92c487bd86a85405ec13b553c252e9e3dcd1279052ee5c3ba820d',
    ))
  it('settle', () =>
    expect(hex(settlePayload(SAC, quote))).toBe(
      pre('SETTLE_X402') + hex(id) + merchant + a + hex(resource) + n + '11223344',
    ))
  it('rejects overflow, bad widths and bad addresses', () => {
    expect(() => freezePayload(SAC, 1n << 64n, id)).toThrow()
    expect(() => withdrawPayload(SAC, 1n, PROVIDER, 1n << 127n)).toThrow()
    expect(() => settlePayload(SAC, { ...quote, deadline: -1 })).toThrow()
    expect(() => freezePayload(SAC, 0n, id.slice(1))).toThrow()
    expect(() => freezePayload(PROVIDER, 0n, id)).toThrow()
  })
})
it('FIPS 204 uses external message and a bound context', () => {
  const k = guardianKey(),
    msg = freezePayload(SAC, nonce, id)
  const sig = signGuardian(msg, k.secretKey)
  expect(k.publicKey).toHaveLength(1312)
  expect(sig).toHaveLength(2420)
  expect(verifyGuardian(sig, msg, k.publicKey)).toBe(true)
  expect(new TextDecoder().decode(context)).toBe('orbit-vault-v1')
  expect(ml_dsa44.verify(sig, msg, k.publicKey)).toBe(false)
  expect(verifyGuardian(sig, freezePayload(SAC, nonce + 1n, id), k.publicKey)).toBe(false)
  sig[12] ^= 1
  expect(verifyGuardian(sig, msg, k.publicKey)).toBe(false)
})
it('P-256 signs one hash in compact low-S format', () => {
  const k = sessionKey(),
    msg = settlePayload(SAC, quote)
  const sig = signSession(msg, k.secretKey)
  expect(k.publicKey).toHaveLength(65)
  expect(sig).toHaveLength(64)
  expect(BigInt('0x' + hex(sig.slice(32)))).toBeLessThanOrEqual(p256.Point.Fn.ORDER / 2n)
  expect(p256.verify(sig, sha256(msg), k.publicKey, { prehash: false, lowS: true })).toBe(true)
  expect(verifySession(sig, settlePayload(SAC, { ...quote, amount: amount + 1n }), k.publicKey)).toBe(false)
  sig[1] ^= 1
  expect(verifySession(sig, msg, k.publicKey)).toBe(false)
})
