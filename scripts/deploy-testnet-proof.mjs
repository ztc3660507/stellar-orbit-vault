import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import {
  Address,
  Asset,
  Contract,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk'
import {
  hashText,
  hex,
  sha256,
  unhex,
  freezePayload,
  registerPayload,
  settlePayload,
  signGuardian,
  signSession,
} from '../web/src/lib/crypto.ts'
import { XLM } from '../web/src/lib/policy.ts'
import {
  RPC,
  EXPLORER,
  PROVIDER,
  SAC,
  address,
  bytes,
  i128,
  u32,
  u64,
  settlementArgs,
  names,
  simulate,
  parseSimulation,
  request,
  metrics,
  network,
  view,
  state,
} from '../web/src/lib/stellar-rpc.ts'
import { keys } from './proof-keys.mjs'
import { exchange } from './x402.mjs'
import { archiveApprovals } from './verify-proof.mjs'

const demo = process.argv.includes('--testnet-demo')
const cli = process.argv.includes('--cli-owner')
if (demo === cli) throw new Error('Specify exactly one of --testnet-demo or --cli-owner')
const input =
  process.argv.slice(2).find((s) => !s.startsWith('--')) ??
  ['contracts/orbit-vault/target/wasm32v1-none/release/orbit_vault.wasm', 'artifacts/orbit_vault.wasm'].find(
    existsSync,
  )
if (!input) throw new Error('Build the contract first')
const wasm = readFileSync(input)
const wasmHash = hex(sha256(wasm))
const folder = demo ? '.proof/testnet-demo' : '.proof/cli-owner'
const file = join(folder, 'journal.json')
const { owner, guardian, agents, sign } = keys(folder, demo)
const json = (data) => JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? String(v) : v), 2) + '\n'
const journal = existsSync(file)
  ? JSON.parse(readFileSync(file, 'utf8'))
  : {
      owner,
      wasmHash,
      salt: hex(randomBytes(32)),
      transactions: [],
      quotes: [],
      challenges: [],
      probes: [],
    }
if (journal.wasmHash !== wasmHash || journal.owner !== owner)
  throw new Error('The existing journal belongs to a different build or signer')
function save() {
  writeFileSync(file + '.tmp', json(journal))
  renameSync(file + '.tmp', file)
}
save()

async function retry(fn) {
  for (let count = 0; ; count++) {
    try {
      return await fn()
    } catch (e) {
      if (count >= 4) throw e
      await delay(1200)
    }
  }
}
const server = new rpc.Server(RPC, { timeout: 18000 })
const { protocol } = await retry(network)
if (protocol !== 30 || Asset.native().contractId(Networks.TESTNET) !== SAC)
  throw new Error('Expected Bell and the native XLM SAC')
console.log('Protocol', protocol, 'Testnet owner', owner)
try {
  await retry(() => server.getAccount(owner))
} catch (e) {
  if (!demo || !/not found/i.test(e.message)) throw e
  const funded = await fetch('https://friendbot.stellar.org/?addr=' + owner)
  if (!funded.ok) throw new Error('Friendbot funding failed')
  await retry(() => server.getAccount(owner))
}
const find = (step) => journal.transactions.find((t) => t.step === step)

async function submit(step, op, extras = {}) {
  if (find(step)) return find(step)
  if (journal.pending && journal.pending.step !== step) throw new Error('Reconcile earlier transaction first')
  if (!journal.pending) {
    const tx = new TransactionBuilder(await retry(() => server.getAccount(owner)), {
      fee: '1000',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(op)
      .setTimeout(180)
      .build()
    const raw = await retry(() => request('simulateTransaction', { transaction: tx.toXDR() }))
    if (raw.error || raw.restorePreamble)
      throw new Error(step + ' simulation: ' + (raw.error?.slice(0, 320) ?? 'restore needed'))
    const assembled = rpc.assembleTransaction(tx, raw).build()
    if (BigInt(assembled.fee) > 100n * XLM) throw new Error('Unexpected Testnet fee')
    const signed = sign(assembled)
    const hash = hex(signed.hash())
    const authEntries = raw.results?.[0]?.auth?.length ?? 0
    if (step === 'freeze_agent' && authEntries !== 0) throw new Error('Unexpected freeze authorization')
    journal.pending = {
      step,
      hash,
      url: EXPLORER + 'tx/' + hash,
      authEntries,
      simulation: parseSimulation(raw),
      ...extras,
    }
    save()
    // Do not resend on transport failure. A subsequent run polls this hash first.
    const sent = await request('sendTransaction', { transaction: signed.toXDR() }, 30000)
    if (!['PENDING', 'DUPLICATE'].includes(sent.status) || sent.hash !== hash)
      throw new Error(step + ' submission: ' + sent.status + ' ' + hash)
  }
  const record = journal.pending
  for (let i = 0; i < 65; i++) {
    const result = await retry(() => request('getTransaction', { hash: record.hash }))
    if (result.status === 'NOT_FOUND') {
      await delay(1600)
      continue
    }
    if (result.status !== 'SUCCESS') throw new Error(step + ' failed: ' + record.hash)
    const meta = xdr.TransactionMeta.fromXdr(result.resultMetaXdr, 'base64').value
    const returned = meta.sorobanMeta?.returnValue
    const diagnostics = meta.diagnosticEvents?.map((e) => e.toXdr('base64')) ?? result.diagnosticEventsXdr
    Object.assign(record, { ledger: result.ledger, createdAt: result.createdAt, ...metrics(diagnostics) })
    if (step === 'deploy') record.contractId = scValToNative(returned)
    if (step.startsWith('settle_x402')) record.receiptId = hex(scValToNative(returned))
    journal.transactions.push(record)
    delete journal.pending
    save()
    console.log(step, record.ledger, record.hash)
    return record
  }
  throw new Error('Unconfirmed transaction, check ' + record.url + ' before retrying')
}

await submit('upload_wasm', Operation.uploadContractWasm({ wasm }))
const { contractId } = await submit(
  'deploy',
  Operation.createCustomContract({
    wasmHash: unhex(wasmHash),
    address: new Address(owner),
    salt: unhex(journal.salt),
    constructorArgs: [address(owner)],
  }),
)
console.log('Contract', contractId)
const contract = new Contract(contractId)
const call = (method, ...args) => contract.call(method, ...args)
const balance = () => retry(() => view(SAC, 'balance', [address(PROVIDER)]))
await submit('init', call('init', address(owner), address(SAC), bytes(guardian[0])))
await submit('deposit', call('deposit', address(owner), i128(50n * XLM)), { amount: '500000000' })
const policies = names.map((label, i) => ({
  label,
  agentId: hashText(label),
  agentPk: agents[i][0],
  maxPerTx: (i ? 2n : 5n) * XLM,
  maxPerWindow: (i ? 6n : 12n) * XLM,
  windowLedgers: 120,
  merchant: PROVIDER,
}))
for (const [i, p] of policies.entries()) {
  const sig = signGuardian(registerPayload(contractId, BigInt(i), p), guardian[1])
  await submit(
    'register_agent / ' + p.label,
    call(
      'register_agent',
      bytes(p.agentId),
      nativeToScVal(p.label, { type: 'string' }),
      bytes(p.agentPk),
      i128(p.maxPerTx),
      i128(p.maxPerWindow),
      u32(p.windowLedgers),
      address(PROVIDER),
      bytes(sig),
    ),
  )
}
for (const [i, path] of ['/v1/market-oracle', '/v1/zk-prover-quote'].entries()) {
  if (journal.quotes[i]) continue
  const step = 'settle_x402 / ' + path
  const amount = [15_000_000n, 25_000_000n][i]
  if (
    !journal.challenges[i] ||
    (!find(step) && !journal.pending && journal.challenges[i].deadline <= (await retry(network)).ledger)
  ) {
    journal.challenges[i] = { deadline: (await retry(network)).ledger + 120, before: String(await balance()) }
    save()
  }
  const { deadline, before } = journal.challenges[i]
  const q = {
    agentId: policies[0].agentId,
    merchant: PROVIDER,
    resourceHash: hashText(path),
    nonce: BigInt(i + 1),
    deadline,
    amount,
  }
  const result = await exchange({
    contractId,
    path,
    quote: q,
    agent: agents[0],
    settle: (sig) =>
      submit(step, call('settle_x402', ...settlementArgs(q, sig)), {
        amount: String(amount),
        nonce: String(q.nonce),
      }),
    resource: async () =>
      i
        ? { service: 'demo prover', quoteXlm: '2.50' }
        : { network: 'stellar:testnet', ledger: find(step).ledger },
  })
  const after = await balance()
  if (after - BigInt(before) !== amount) throw new Error('Provider XLM delta mismatch')
  const receipt = await retry(() => view(contractId, 'get_receipt', [bytes(q.agentId), u64(q.nonce)]))
  if (
    hex(receipt.receipt_id) !== hex(sha256(settlePayload(contractId, q))) ||
    receipt.amount !== amount ||
    receipt.merchant !== PROVIDER ||
    receipt.settled_ledger !== find(step).ledger
  )
    throw new Error('Receipt mismatch')
  journal.quotes.push({
    path,
    amount: String(amount),
    nonce: String(q.nonce),
    deadline,
    ledger: receipt.settled_ledger,
    before,
    after: String(after),
    resourceHash: hex(q.resourceHash),
    receiptId: hex(receipt.receipt_id),
    ...result,
  })
  save()
}

const freezeSig = signGuardian(freezePayload(contractId, 2n, policies[1].agentId), guardian[1])
await submit('freeze_agent', call('freeze_agent', bytes(policies[1].agentId), bytes(freezeSig)))
const { ledger } = await retry(network)
for (const [code, i, nonce, amount, merchant] of [
  [10, 0, 101n, 6n * XLM, PROVIDER],
  [12, 0, 1n, XLM, PROVIDER],
  [8, 0, 103n, XLM, owner],
  [7, 1, 104n, XLM, PROVIDER],
]) {
  if (journal.probes.some((p) => p.code === code)) continue
  const q = {
    agentId: policies[i].agentId,
    merchant,
    amount,
    resourceHash: hashText('/v1/market-oracle'),
    nonce,
    deadline: ledger + 120,
  }
  const sig = signSession(settlePayload(contractId, q), agents[i][1])
  const raw = await retry(() => simulate(contractId, 'settle_x402', settlementArgs(q, sig)))
  const result = parseSimulation(raw)
  if (result.code !== code) throw new Error('Expected #' + code + ' received ' + result.detail)
  console.log(result.status, code)
  journal.probes.push({
    ...result,
    agent: names[i],
    nonce,
    amount,
    merchant,
    deadline: q.deadline,
    events: raw.events,
  })
  save()
}
const { vault, agents: chainAgents } = await retry(() => state(contractId))
if (
  vault.owner !== owner ||
  hex(vault.pq_pubkey) !== hex(guardian[0]) ||
  vault.policy_nonce !== 3n ||
  vault.balance !== 46n * XLM ||
  vault.total_settled !== 4n * XLM ||
  vault.active_agents !== 1 ||
  vault.frozen_agents !== 1 ||
  chainAgents.some((a, i) => a.frozen !== (i === 1) || hex(a.agent_pk) !== hex(agents[i][0]))
)
  throw new Error('Vault state mismatch')
const snapshot = { ...vault, pq_pubkey: hex(vault.pq_pubkey) }
const proof = {
  status: 'verified',
  network: 'Testnet',
  protocol,
  ledger: (await retry(network)).ledger,
  recordedAt: new Date().toISOString(),
  contractId,
  contractUrl: EXPLORER + 'contract/' + contractId,
  owner,
  ownerUrl: EXPLORER + 'account/' + owner,
  ownerMode: demo ? 'Friendbot demo' : 'orbit_owner',
  merchant: PROVIDER,
  merchantUrl: EXPLORER + 'account/' + PROVIDER,
  token: SAC,
  tokenUrl: EXPLORER + 'contract/' + SAC,
  wasmHash,
  wasmBytes: wasm.length,
  vault: snapshot,
  agents: chainAgents.map((a, i) => ({ ...a, agent_pk: hex(a.agent_pk), agentId: hex(policies[i].agentId) })),
  transactions: journal.transactions,
  quotes: journal.quotes,
  probes: journal.probes,
}
const output = 'web/src/data/testnet-deployment.json'
proof.approvals = await retry(() => archiveApprovals(proof))
mkdirSync('web/src/data', { recursive: true })
writeFileSync(output, json(proof))
console.log('Verified', proof.contractUrl, output)
