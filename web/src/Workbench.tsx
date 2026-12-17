import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Play,
  ShieldCheck,
  KeyRound,
  Terminal,
  CircleCheck,
  CircleAlert,
  RotateCcw,
  ShieldX,
  UserRound,
  Radio,
  ArrowUpRight,
} from 'lucide-react'
import { Address } from '@stellar/stellar-sdk'
import {
  context,
  freezePayload,
  hashText,
  hex,
  sha256,
  sessionKey,
  signSession,
  settlePayload,
  verifySession,
  guardianKey,
  signGuardian,
  verifyGuardian,
  unhex,
} from './lib/crypto'
import {
  PROVIDER,
  settlementArgs,
  parseSimulation,
  simulate,
  bytes,
  view,
  u64,
  request,
} from './lib/stellar-rpc'
import { errors, policyCode, stroops, xlm } from './lib/policy'
import { id, proof, fmt, short, type Data } from './model'

const scenarios = [
  'Valid x402 API micropayment',
  'Attack · Over per-tx cap',
  'Attack · Replay settled receipt',
  'Attack · Unauthorized merchant',
  'Attack · Frozen agent',
]
const sample = proof.quotes[0]
const recorded = proof.transactions.find((tx) => tx.hash === sample.response.transaction)!
const path = sample.path
const presets = (i: number) => ({
  amount: i === 1 ? '6.00' : '1.50',
  nonce: i === 2 ? '1' : '3',
  merchant: i === 3 ? proof.owner : PROVIDER,
})
type Verdict = {
  ok: boolean
  title: string
  note?: string
  signature?: string
  cpu?: number | null
  memory?: number | null
  budget?: number | null
}
type Trace = Verdict & {
  source: 'Recorded receipt' | 'Live receipt' | 'Local simulation' | 'Live RPC'
  ledger?: number
  quote?: string
  detail?: string
}

function quoteLabel(amount: bigint, nonce: bigint) {
  return xlm(amount, 2) + ' XLM · nonce ' + nonce
}

// The initial trace is the signed, recorded exchange, independent of the editable local quote.
function recordedTrace(): Trace {
  const q = {
    agentId: unhex(proof.agents[0].agentId),
    merchant: sample.required.accepts[0].payTo,
    amount: BigInt(sample.amount),
    resourceHash: hashText(path),
    nonce: BigInt(sample.nonce),
    deadline: sample.deadline,
  }
  const msg = settlePayload(id, q)
  const ok =
    hex(sha256(msg)) === sample.receiptId &&
    verifySession(unhex(sample.signature), msg, unhex(proof.agents[0].agent_pk))
  return {
    source: 'Recorded receipt',
    ledger: recorded.ledger,
    quote: quoteLabel(q.amount, q.nonce),
    signature: ok ? sample.signature : undefined,
    ok,
    title: ok ? 'Confirmed · settle_x402' : 'Receipt verification failed',
    cpu: recorded.cpu,
    memory: recorded.memory,
  }
}
const archived = recordedTrace()

function Costs({ result }: { result: Verdict }) {
  return (
    <div className="costs">
      <span>
        CPU instructions <b>{result.cpu == null ? 'N/A' : fmt(result.cpu)}</b>
      </span>
      <span>
        Memory bytes <b>{result.memory == null ? 'N/A' : fmt(result.memory)}</b>
      </span>
      {result.budget != null && (
        <span>
          CPU budget <b>{fmt(result.budget)}</b>
        </span>
      )}
    </div>
  )
}

function Status({ result }: { result: Verdict }) {
  return (
    <span className={result.ok ? 'ok' : 'error'}>
      {result.ok ? <CircleCheck size={14} /> : <CircleAlert size={14} />}
      {result.title}
    </span>
  )
}

function Signature({ value }: { value: string }) {
  return (
    <details>
      <summary>View signature</summary>
      <code tabIndex={0}>{value}</code>
    </details>
  )
}

function TracePanel({ result: r, busy }: { result?: Trace; busy: boolean }) {
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (r && r !== archived) root.current?.scrollIntoView({ block: 'nearest' })
  }, [r])
  const heading = (
    <h3>
      <Terminal size={17} />
      Execution &amp; Host Trace
    </h3>
  )
  if (!r)
    return (
      <section className="trace" role="status">
        {heading}
        <p>{busy ? 'Checking the request…' : 'Run the simulation to check this quote and its signature.'}</p>
      </section>
    )
  const isReceipt = r.source === 'Recorded receipt' || r.source === 'Live receipt'
  return (
    <section ref={root} className="trace" aria-label="Execution and host trace" aria-busy={busy}>
      <div className="trace-head">
        {heading}
        {isReceipt && r.ledger ? (
          <a href={recorded.url} target="_blank" rel="noreferrer">
            {r.source} #{fmt(r.ledger)} <ArrowUpRight size={13} />
          </a>
        ) : (
          <span>
            {r.source}
            {r.ledger && ' · #' + fmt(r.ledger)}
          </span>
        )}
      </div>
      <div className={r !== archived ? 'result' : ''} role="status">
        <dl>
          <dt>HTTP 402</dt>
          <dd>{r.quote ? 'PAYMENT-REQUIRED · ' + r.quote : 'N/A'}</dd>
          <dt>P-256 signature</dt>
          <dd>
            {r.signature ? (
              <>
                <span className="ok">
                  <CircleCheck size={14} />
                  Verified
                </span>
                {isReceipt ? 'Registered key' : 'Temporary key'}
              </>
            ) : (
              'Unverified'
            )}
          </dd>
          <dt>{r.source === 'Local simulation' ? 'Local policy' : r.quote ? 'Soroban host' : 'Request'}</dt>
          <dd>
            <Status result={r} />
          </dd>
        </dl>
        {r.note && <p>{r.note}</p>}
        {r.detail && <pre>{r.detail}</pre>}
        <div className="diagnostics">
          <Costs result={r} />
          {r.signature && <Signature key={r.signature} value={r.signature} />}
        </div>
      </div>
    </section>
  )
}

export function Workbench({ agents, vault, ledger }: Data) {
  const [scenario, setScenario] = useState(0)
  const [form, setForm] = useState(presets(0))
  const [live, setLive] = useState(false)
  const [result, setResult] = useState<Trace | undefined>(archived)
  const [busy, setBusy] = useState(false)
  const agent = agents[scenario === 4 ? 1 : 0]
  const receipt =
    live && scenario === 0 && form.amount === '1.50' && form.nonce === '1' && form.merchant === PROVIDER
  function choose(i: number, rpc = live) {
    setLive(rpc)
    setScenario(i)
    setResult(i === 0 ? archived : undefined)
    setForm({ ...presets(i), ...(rpc && i === 0 ? { nonce: '1' } : {}) })
  }
  function field(name: keyof typeof form, value: string) {
    setResult(undefined)
    setForm({ ...form, [name]: value })
  }
  async function run() {
    setBusy(true)
    setResult(undefined)
    const source = receipt ? 'Live receipt' : live ? 'Live RPC' : 'Local simulation'
    let signature: string | undefined
    let quote: string | undefined
    try {
      if (!/^\d{1,20}$/.test(form.nonce)) throw new Error('Enter an unsigned 64-bit receipt nonce')
      new Address(form.merchant)
      const q = {
        agentId: hashText(agent.label),
        merchant: form.merchant,
        amount: stroops(form.amount),
        resourceHash: hashText(path),
        nonce: BigInt(form.nonce),
        deadline: ledger + 120,
      }
      quote = quoteLabel(q.amount, q.nonce)
      if (receipt) {
        q.deadline = sample.deadline
        const chain = await view<{
          receipt_id: Uint8Array
          amount: bigint
          settled_ledger: number
          merchant: string
        } | null>(id, 'get_receipt', [bytes(q.agentId), u64(q.nonce)])
        const msg = settlePayload(id, q)
        if (
          !chain ||
          chain.amount !== q.amount ||
          chain.merchant !== q.merchant ||
          hex(chain.receipt_id) !== hex(sha256(msg)) ||
          !verifySession(unhex(sample.signature), msg, unhex(proof.agents[0].agent_pk))
        )
          throw new Error('Receipt verification failed')
        setResult({
          ...archived,
          source,
          ledger: chain.settled_ledger,
          ok: true,
          title: 'Confirmed · get_receipt',
          signature: sample.signature,
          note: 'Live receipt matched. CPU and memory are from the confirmed payment.',
        })
        return
      }
      // Even while the dashboard is on a snapshot, a live probe needs a fresh quote deadline.
      if (live) q.deadline = (await request<{ sequence: number }>('getLatestLedger')).sequence + 120
      const pair = sessionKey(),
        msg = settlePayload(id, q),
        sig = signSession(msg, pair.secretKey)
      pair.secretKey.fill(0)
      if (!verifySession(sig, msg, pair.publicKey)) throw new Error('Signature verification failed')
      signature = hex(sig)
      if (!live) {
        const code = policyCode(
          agent,
          q,
          ledger,
          agent === agents[0] ? proof.quotes.map((v) => BigInt(v.nonce)) : [],
          vault.balance,
        )
        setResult({
          source,
          ledger,
          quote,
          signature,
          ok: !code,
          title: code ? 'Rejected · ' + errors[code] + ' #' + code : 'Accepted · Policy checks passed',
          note: 'Local check only. No Soroban call or transfer.',
        })
      } else {
        const r = parseSimulation(await simulate(id, 'settle_x402', settlementArgs(q, sig)))
        setResult({
          source,
          ledger: r.ledger,
          quote,
          signature,
          ok: r.accepted,
          title: (r.accepted ? '' : 'Rejected · ') + r.status + (r.code ? ' #' + r.code : ''),
          detail: r.detail,
          note: r.status.includes('Crypto')
            ? 'The temporary key is not registered.'
            : 'No transaction submitted.',
          cpu: r.cpu,
          memory: r.memory,
          budget: r.instructionBudget,
        })
      }
    } catch (e) {
      setResult({
        source,
        signature,
        quote,
        ok: false,
        title: 'Could not complete check',
        note: e instanceof Error ? e.message : 'Try again',
      })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel work" id="workbench">
      <div className="panel-title">
        <h2>x402 Settlement &amp; Policy Console</h2>
        <div className="switch" role="group" aria-label="Execution mode">
          {['Local Simulation', 'Live Testnet RPC'].map((s, i) => (
            <button key={s} disabled={busy} aria-pressed={!!i === live} onClick={() => choose(scenario, !!i)}>
              {s}
            </button>
          ))}
        </div>
      </div>
      <fieldset disabled={busy}>
        <div className="request">
          <code>
            <b>GET</b> {path}
          </code>
          <span>
            <UserRound size={14} />
            {agent.label}
          </span>
        </div>
        <div className="inputs">
          <label className="scenario">
            Scenario
            <span className="select">
              <select value={scenario} onChange={(e) => choose(Number(e.target.value))}>
                {scenarios.map((s, i) => (
                  <option value={i} key={s}>
                    {s}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
          <label>
            Amount{' '}
            <span className="input">
              <input
                aria-label="Amount in XLM"
                value={form.amount}
                inputMode="decimal"
                onChange={(e) => field('amount', e.target.value)}
              />
              <span>XLM</span>
            </span>
          </label>
          <label>
            Receipt nonce
            <input inputMode="numeric" value={form.nonce} onChange={(e) => field('nonce', e.target.value)} />
          </label>
          <label className="merchant">
            Merchant address
            <input
              spellCheck={false}
              value={form.merchant}
              onChange={(e) => field('merchant', e.target.value)}
            />
          </label>
        </div>
        {live && (
          <p className="mode-note">
            {receipt
              ? 'Read the confirmed payment and verify its P-256 signature. Edit a field to simulate a new request.'
              : 'Read-only simulation. Policy checks run first. A new browser key cannot authorize a live payment.'}
          </p>
        )}
        <div className="actions">
          <button className="btn primary" onClick={run}>
            {live ? <Radio size={16} /> : <Play size={13} fill="currentColor" />}
            {busy
              ? 'Checking…'
              : receipt
                ? 'Verify live receipt'
                : live
                  ? 'Simulate via RPC'
                  : 'Run simulation'}
          </button>
          <button className="btn reset" onClick={() => choose(0)}>
            <RotateCcw size={15} />
            Reset
          </button>
        </div>
      </fieldset>
      <TracePanel result={result} busy={busy} />
    </section>
  )
}

const approval = proof.approvals.find((a) => a.method === 'freeze_agent')!
export function Guardian({ nonce }: { nonce: bigint }) {
  const [sample, setSample] = useState<{ pk: Uint8Array; sig: Uint8Array; msg: Uint8Array }>()
  const [result, setResult] = useState<Verdict>()
  const [busy, setBusy] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (result) log.current?.scrollIntoView({ block: 'nearest' })
  }, [result])
  const agent = hashText('agent-alpha')
  function verifyFreeze() {
    const tx = proof.transactions.find((t) => t.hash === approval.hash)!
    const msg = freezePayload(id, BigInt(approval.policyNonce), unhex(approval.agentId))
    const ok = verifyGuardian(unhex(approval.signature), msg, unhex(proof.vault.pq_pubkey))
    setSample(undefined)
    setResult({
      ok,
      title: ok ? 'Beta freeze verified' : 'Invalid guardian signature',
      note: 'freeze_agent · #' + fmt(tx.ledger) + ' · ' + tx.authEntries + ' Soroban auth entries',
      cpu: tx.cpu,
      memory: tx.memory,
      signature: approval.signature,
    })
  }
  function generate() {
    const pair = guardianKey(),
      msg = freezePayload(id, nonce, agent)
    const sig = signGuardian(msg, pair.secretKey)
    pair.secretKey.fill(0)
    const ok = verifyGuardian(sig, msg, pair.publicKey)
    setSample({ pk: pair.publicKey, sig, msg })
    setResult({
      ok,
      title: ok ? 'ML-DSA-44 signature verified' : 'Invalid signature',
      note:
        'FREEZE_AGENT · agent-alpha · nonce ' +
        nonce +
        ' · ephemeral guardian ' +
        short(hex(pair.publicKey), 8) +
        '. Local only.',
    })
  }
  function tamper() {
    if (!sample) return
    const changed = sample.sig.slice()
    changed[0] ^= 1
    const ok = verifyGuardian(changed, sample.msg, sample.pk)
    setResult({
      ok,
      title: ok ? 'Unexpected acceptance' : 'Tampered signature rejected',
      note: 'Changed one signature byte. The original sample is intact.',
    })
  }
  async function probe() {
    if (!sample) return
    setBusy(true)
    try {
      const r = parseSimulation(await simulate(id, 'freeze_agent', [bytes(agent), bytes(sample.sig)]))
      setResult({
        ok: r.accepted,
        title: r.status + (r.code ? ' #' + r.code : ''),
        note:
          'Live freeze_agent at #' +
          fmt(r.ledger) +
          '. Only the registered guardian can freeze alpha. No state changed.',
        cpu: r.cpu,
        memory: r.memory,
        budget: r.instructionBudget,
      })
    } catch {
      setResult({ ok: false, title: 'RPC unavailable', note: 'Retry the probe when connected.' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel lab" id="lab">
      <div className="panel-title">
        <h2>Post-Quantum Guardian</h2>
        <span className="meta">ML-DSA-44 · FIPS 204</span>
      </div>
      <dl className="sizes">
        <div>
          <dt title="Public key">PK</dt>
          <dd>{fmt(proof.vault.pq_pubkey.length / 2)} B</dd>
        </div>
        <div>
          <dt title="Signature">SIG</dt>
          <dd>{fmt(approval.signature.length / 2)} B</dd>
        </div>
        <div>
          <dt title="Context">CTX</dt>
          <dd>{new TextDecoder().decode(context)}</dd>
        </div>
      </dl>
      <div className="guardian-actions">
        <button className="btn" onClick={verifyFreeze} disabled={busy}>
          <ShieldCheck size={16} />
          Verify beta’s on-chain freeze
        </button>
        <button className="btn" onClick={generate} disabled={busy}>
          <KeyRound size={16} />
          Generate &amp; test temporary signature
        </button>
        {sample && (
          <>
            <div className="secondary">
              <button className="btn" disabled={busy} onClick={tamper}>
                <ShieldX size={15} />
                Tamper
              </button>
              <button className="btn" disabled={busy} onClick={probe}>
                <Radio size={15} />
                {busy ? 'Checking…' : 'Probe kill-switch'}
              </button>
            </div>
            <details>
              <summary>Public key &amp; signature</summary>
              <code tabIndex={0}>{hex(sample.pk)}</code>
              <code tabIndex={0}>{hex(sample.sig)}</code>
            </details>
          </>
        )}
      </div>
      <div className="log" ref={log} role="status">
        {result ? (
          <div className="result">
            <Status result={result} />
            <p>{result.note}</p>
            {result.cpu !== undefined && <Costs result={result} />}
            {result.signature && <Signature value={result.signature} />}
          </div>
        ) : (
          <>
            <Terminal size={16} />
            Ready to verify · policy nonce {String(nonce)}
          </>
        )}
      </div>
    </section>
  )
}
