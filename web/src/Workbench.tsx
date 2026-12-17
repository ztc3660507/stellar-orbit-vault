import { memo, useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Play,
  ShieldCheck,
  KeyRound,
  SquareTerminal,
  CircleCheck,
  CircleAlert,
  Fingerprint,
  RotateCcw,
  Satellite,
  Send,
  ShieldX,
} from 'lucide-react'
import { Address } from '@stellar/stellar-sdk'
import {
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
import { errors, policyCode, stroops } from './lib/policy'
import { id, proof, fmt, short, type Data } from './model'
import { Lattice } from './Orbit'

const Surface = memo(Lattice)
const scenarios = [
  'Valid x402 API Micropayment',
  'Attack: Over Per-Tx Cap',
  'Attack: Replay Settled Receipt',
  'Attack: Unauthorized Merchant',
  'Attack: Frozen Agent',
]
const presets = (i: number) => ({
  amount: i === 1 ? '6.00' : '1.50',
  nonce: i === 2 ? '1' : '3',
  merchant: i === 3 ? proof.owner : PROVIDER,
})
const path = '/v1/market-oracle'
type Verdict = {
  ok: boolean
  title: string
  note: string
  signature?: string
  cpu?: number | null
  memory?: number | null
  budget?: number | null
}
function Result({ result: r }: { result: Verdict }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'nearest' })
  }, [r])
  return (
    <div ref={root} role="status" className={'result ' + (r.ok ? 'pass' : 'fail')}>
      <strong>
        {r.ok ? <CircleCheck size={17} /> : <CircleAlert size={17} />}
        {r.title}
      </strong>
      <p>{r.note}</p>
      {r.cpu !== undefined && (
        <div className="cost">
          <span>
            CPU instructions <b>{r.cpu == null ? 'N/A' : fmt(r.cpu)}</b>
          </span>
          <span>
            Memory bytes <b>{r.memory == null ? 'N/A' : fmt(r.memory)}</b>
          </span>
          {r.budget != null && (
            <span>
              CPU budget <b>{fmt(r.budget)}</b>
            </span>
          )}
        </div>
      )}
      {r.signature && (
        <details>
          <summary>View signature</summary>
          <code>{r.signature}</code>
        </details>
      )}
    </div>
  )
}

export function Workbench({ agents, vault, ledger }: Data) {
  const [scenario, setScenario] = useState(0)
  const [form, setForm] = useState(presets(0))
  const [live, setLive] = useState(false)
  const [result, setResult] = useState<Verdict>()
  const [busy, setBusy] = useState(false)
  const agent = agents[scenario === 4 ? 1 : 0]
  const receipt =
    live && scenario === 0 && form.amount === '1.50' && form.nonce === '1' && form.merchant === PROVIDER
  function choose(i: number, rpc = live) {
    setLive(rpc)
    setScenario(i)
    setResult(undefined)
    setForm({ ...presets(i), ...(rpc && i === 0 ? { nonce: '1' } : {}) })
  }
  function field(name: keyof typeof form, value: string) {
    setResult(undefined)
    setForm({ ...form, [name]: value })
  }
  async function run() {
    setBusy(true)
    setResult(undefined)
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
      if (receipt) {
        const sample = proof.quotes[0]
        q.deadline = sample.deadline
        const recorded = proof.transactions.find((t) => t.hash === sample.response.transaction)!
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
          ok: true,
          title: 'Confirmed · 1.50 XLM received',
          signature: sample.signature,
          note:
            'Live get_receipt matched the signed payment at #' +
            fmt(chain.settled_ledger) +
            '. Costs below are from that transaction.',
          cpu: recorded.cpu,
          memory: recorded.memory,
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
      if (!live) {
        const code = policyCode(
          agent,
          q,
          ledger,
          agent === agents[0] ? proof.quotes.map((v) => BigInt(v.nonce)) : [],
          vault.balance,
        )
        setResult({
          ok: !code,
          title: code ? 'Rejected · ' + errors[code] + ' #' + code : 'Accepted · Policy checks passed',
          note: 'Local policy simulation · P-256 signature verified with a temporary session key. No funds moved.',
          signature: hex(sig),
        })
      } else {
        const r = parseSimulation(await simulate(id, 'settle_x402', settlementArgs(q, sig)))
        setResult({
          ok: r.accepted,
          title: (r.accepted ? '' : 'Rejected · ') + r.status + (r.code ? ' #' + r.code : ''),
          note:
            'Live settle_x402 at #' +
            fmt(r.ledger) +
            '. ' +
            (r.status.includes('Crypto') ? 'The browser key is not registered. ' : '') +
            (r.memory === null ? 'N/A means the RPC omitted measured usage.' : 'No transaction submitted.'),
          cpu: r.cpu,
          memory: r.memory,
          budget: r.instructionBudget,
          signature: hex(sig),
        })
      }
    } catch (e) {
      setResult({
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
        <h2>
          <SquareTerminal />
          x402 Workbench
        </h2>
        <div className="switch">
          {['Local', 'Live RPC'].map((s, i) => (
            <button key={s} disabled={busy} aria-pressed={!!i === live} onClick={() => choose(scenario, !!i)}>
              {s}
            </button>
          ))}
        </div>
      </div>
      <fieldset disabled={busy}>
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
        <div className="request">
          <span>
            <Send size={14} />
            {agent.label}
          </span>
          <span>GET</span>
          <code>{path}</code>
        </div>
        {live && (
          <p className="mode-note">
            {receipt
              ? 'Read the confirmed payment and verify its P-256 signature. Edit a field to simulate a new request.'
              : 'Read-only simulation. Policy checks run first. A new browser key cannot authorize a live payment.'}
          </p>
        )}
        <div className="actions">
          <button className="primary" onClick={run}>
            {live ? <Satellite size={17} /> : <Play size={16} fill="currentColor" />}
            {busy
              ? 'Checking…'
              : receipt
                ? 'Verify live receipt'
                : live
                  ? 'Simulate via RPC'
                  : 'Run simulation'}
          </button>
          <button className="reset" onClick={() => choose(0)}>
            <RotateCcw size={15} />
            Reset
          </button>
        </div>
      </fieldset>
      {result && <Result result={result} />}
    </section>
  )
}

export function Lab({ nonce }: { nonce: bigint }) {
  const [sample, setSample] = useState<{ pk: Uint8Array; sig: Uint8Array; msg: Uint8Array }>()
  const [result, setResult] = useState<Verdict>()
  const [busy, setBusy] = useState(false)
  const agent = hashText('agent-alpha')
  function verifyFreeze() {
    const approval = proof.approvals.find((a) => a.method === 'freeze_agent')!
    const tx = proof.transactions.find((t) => t.hash === approval.hash)!
    const msg = freezePayload(id, BigInt(approval.policyNonce), unhex(approval.agentId))
    const ok = verifyGuardian(unhex(approval.signature), msg, unhex(proof.vault.pq_pubkey))
    setSample(undefined)
    setResult({
      ok,
      title: ok ? 'Beta freeze verified' : 'Invalid guardian signature',
      note:
        'Verified the archived on-chain signature from #' +
        fmt(tx.ledger) +
        ' with the vault guardian key. ' +
        tx.authEntries +
        ' Soroban auth entries.',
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
        title: r.status,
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
        <h2>
          <ShieldCheck />
          PQ Signature Lab
        </h2>
        <span className="standard">FIPS 204</span>
      </div>
      <div className="lab-art">
        <Surface />
        <strong>ML-DSA-44</strong>
        <span>Post-quantum guardian</span>
      </div>
      <div className="sizes">
        <span>
          <KeyRound />
          Public key <b>1,312 B</b>
        </span>
        <span>
          <Fingerprint />
          Signature <b>2,420 B</b>
        </span>
      </div>
      <p className="intro">
        Sign a freeze request with a temporary key or{' '}
        <button className="text-action" onClick={verifyFreeze} disabled={busy}>
          verify beta’s on-chain freeze
        </button>
        .
      </p>
      <button className="gold-btn" onClick={generate} disabled={busy}>
        <KeyRound size={17} />
        {sample ? 'Generate new signature' : 'Generate & verify signature'}
      </button>
      {sample && (
        <>
          <div className="secondary">
            <button disabled={busy} onClick={tamper}>
              <ShieldX size={15} />
              Tamper
            </button>
            <button disabled={busy} onClick={probe}>
              <Satellite size={15} />
              {busy ? 'Checking…' : 'Probe kill-switch'}
            </button>
          </div>
          <details>
            <summary>Public key & signature</summary>
            <code>{hex(sample.pk)}</code>
            <code>{hex(sample.sig)}</code>
          </details>
        </>
      )}
      {result && <Result result={result} />}
    </section>
  )
}
