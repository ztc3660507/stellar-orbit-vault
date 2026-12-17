import { it, expect } from 'vitest'
import { parseSimulation, PROVIDER, OWNER } from '../web/src/lib/stellar-rpc.ts'
import { policyCode, rollingSpend, stroops, xlm, XLM } from '../web/src/lib/policy.ts'
import { hashText } from '../web/src/lib/crypto.ts'

it('parses failures without inventing unavailable resource costs', () => {
  const result = parseSimulation({ latestLedger: 321, error: 'HostError: Error(Contract, #12)' })
  expect(result).toMatchObject({
    accepted: false,
    status: 'ReceiptReplayed',
    code: 12,
    cpu: null,
    memory: null,
    ledger: 321,
  })
  expect(parseSimulation({ latestLedger: 3, error: 'Error(Crypto, InvalidInput)' }).status).toBe(
    'Crypto, InvalidInput',
  )
  expect(parseSimulation({ latestLedger: 4 }).accepted).toBe(false)
  expect(
    parseSimulation({
      latestLedger: 4,
      results: [{ xdr: 'AAAAAQ==' }],
      cost: { cpuInsns: '1102', memBytes: '2304' },
    }),
  ).toMatchObject({ accepted: true, cpu: 1102, memory: 2304 })
})
it('exact stroops and sliding windows', () => {
  expect(xlm(stroops('1.0000001'))).toBe('1.0000001')
  expect(() => stroops('0.00000001')).toThrow()
  expect(
    rollingSpend(
      [
        { ledger: 10, amount: 1n },
        { ledger: 11, amount: 2n },
        { ledger: 130, amount: 4n },
      ],
      130,
      120,
    ),
  ).toBe(6n)
})
it('policy mirrors contract ordering and inclusive limits', () => {
  const p = {
    label: 'agent-alpha',
    frozen: false,
    max_per_tx: 5n * XLM,
    max_per_window: 12n * XLM,
    window_ledgers: 120,
    allowed_merchant: PROVIDER,
    window_spent: 7n * XLM,
    total_settled: 7n * XLM,
  }
  const q = {
    agentId: hashText(p.label),
    resourceHash: hashText('/x'),
    nonce: 3n,
    deadline: 100,
    amount: 5n * XLM,
    merchant: PROVIDER,
  }
  const test = (quote = {}, agent = {}, balance = 50n * XLM) =>
    policyCode({ ...p, ...agent }, { ...q, ...quote }, 100, [1n, 2n], balance)
  expect(test()).toBe(0)
  expect(test({ amount: 0n })).toBe(3)
  expect(test({ nonce: 1n }, { frozen: true })).toBe(7)
  expect(test({ merchant: OWNER })).toBe(8)
  expect(test({ deadline: 99 })).toBe(9)
  expect(test({ amount: q.amount + 1n })).toBe(10)
  expect(test({}, { window_spent: 7n * XLM + 1n })).toBe(11)
  expect(test({ nonce: 1n })).toBe(12)
  expect(test({}, {}, XLM)).toBe(13)
})
