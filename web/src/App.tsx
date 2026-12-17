import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react'
import { Wallet, ArrowUpRight, Copy, RefreshCw, ChevronDown, X } from 'lucide-react'
import { network, state, EXPLORER } from './lib/stellar-rpc'
import { hex } from './lib/crypto'
import { xlm, type Agent, type Vault } from './lib/policy'
import { proof, snapshot, id, fmt, short } from './model'
import { Workbench, Guardian } from './Workbench'
import { Ledger } from './Ledger'

const links = [
  ['overview', 'Overview'],
  ['workbench', 'x402 Console'],
  ['lab', 'PQ Guardian'],
  ['ledger', 'Proof Ledger'],
] as const

function Header({ children }: { children: ReactNode }) {
  const [active, setActive] = useState(location.hash.slice(1) || 'overview')
  const [wallet, setWallet] = useState('')
  const [notice, setNotice] = useState('')
  const [waiting, setWaiting] = useState(false)
  async function connect() {
    setNotice('')
    if (wallet) {
      setWallet('')
      return
    }
    setWaiting(true)
    try {
      const api = await import('@stellar/freighter-api')
      if (!(await api.isConnected()).isConnected)
        throw new Error('Freighter was not detected. All demos work without a wallet.')
      const { address, error } = await api.requestAccess()
      if (error || !address) throw new Error('Freighter did not grant access.')
      setWallet(address)
      setNotice('Connected for address display only. No signing requested.')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Wallet unavailable')
    } finally {
      setWaiting(false)
    }
  }
  useEffect(() => {
    const change = () => setActive(location.hash.slice(1) || 'overview')
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 5500)
    return () => clearTimeout(timeout)
  }, [notice])
  return (
    <header>
      <div className="wrap header-inner">
        <a className="brand" href="#overview">
          <img width="18" height="18" alt="" src="./orbit.svg" />
          OrbitVault
        </a>
        <nav aria-label="Treasury">
          {links.map(([key, label]) => (
            <a key={key} href={'#' + key} aria-current={key === active ? 'location' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        {children}
        <button
          className="btn wallet"
          disabled={waiting}
          onClick={connect}
          title={wallet ? 'Disconnect from this page' : 'Connect Freighter'}
        >
          <Wallet size={16} />
          {waiting ? 'Checking…' : wallet ? <code>{short(wallet, 4)}</code> : 'Connect wallet'}
        </button>
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button className="icon-btn" aria-label="Dismiss" onClick={() => setNotice('')}>
              <X size={16} />
            </button>
          </div>
        )}
      </div>
    </header>
  )
}

function CopyId() {
  const [status, set] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      set('Copied')
    } catch {
      set('Copy blocked')
    }
    setTimeout(() => set(''), 1800)
  }
  return (
    <button className="icon-btn copy" aria-label="Copy contract ID" title="Copy contract ID" onClick={copy}>
      <Copy size={15} />
      {status && <span role="status">{status}</span>}
    </button>
  )
}

const deposited = proof.transactions.reduce(
  (total, tx) => (tx.step === 'deposit' && tx.amount ? total + BigInt(tx.amount) : total),
  0n,
)

function Overview({ vault }: { vault: Vault }) {
  return (
    <dl className="panel metrics">
      <div>
        <dt>Vault Balance</dt>
        <dd className="amount">
          {xlm(vault.balance, 2)} <small>XLM</small>
        </dd>
        <dd className="sub">
          {xlm(deposited, 2)} deposited · SAC<span className="asset-type"> native</span>
        </dd>
      </div>
      <div>
        <dt>x402 Settled</dt>
        <dd className="amount">
          {xlm(vault.total_settled, 2)} <small>XLM</small>
        </dd>
        <dd className="sub">{proof.quotes.length} confirmed receipts</dd>
      </div>
      <div>
        <dt>Agent Roster</dt>
        <dd className="roster">
          <span>
            <b>{vault.active_agents}</b> Active
          </span>
          <span className="slash">/</span>
          <span>
            <b>{vault.frozen_agents}</b> Frozen
          </span>
        </dd>
        <dd className="sub">P-256 scoped keys</dd>
      </div>
      <div>
        <dt>Contract</dt>
        <dd className="contract">
          <a href={proof.contractUrl} title={id} target="_blank" rel="noreferrer">
            {short(id, 7)}
          </a>
          <CopyId />
        </dd>
        <dd className="sub">
          <a href={proof.contractUrl} target="_blank" rel="noreferrer">
            Stellar Expert <ArrowUpRight size={14} />
          </a>
        </dd>
      </div>
    </dl>
  )
}

function Agents({ agents, live }: { agents: Agent[]; live: boolean }) {
  const [open, setOpen] = useState('')
  return (
    <section className="panel agents">
      <div className="panel-title">
        <h2>Agent Policies</h2>
        <span className="meta">
          {agents.every((a) => a.window_ledgers === agents[0].window_ledgers)
            ? fmt(agents[0].window_ledgers) + '-ledger window'
            : 'Rolling spend'}
        </span>
      </div>
      {agents.map((a, i) => {
        const recorded = snapshot.agents[i]
        const expanded = open === a.label
        return (
          <div className="agent" key={a.label}>
            <button
              className="agent-row"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? '' : a.label)}
            >
              <strong>{a.label}</strong>
              <span className={a.frozen ? 'status warn' : 'status ok'}>
                <i className="dot" />
                {a.frozen ? 'Frozen' : 'Active'}
              </span>
              <span className="cap">{xlm(a.max_per_tx)} XLM / tx</span>
              <ChevronDown className="chevron" size={16} />
            </button>
            <div className="usage">
              <span title={'Recorded at ledger #' + fmt(proof.ledger)}>Recorded</span>
              <span className="meter">
                <span
                  style={{
                    width:
                      Math.min(100, (Number(recorded.window_spent) / Number(recorded.max_per_window)) * 100) +
                      '%',
                  }}
                />
              </span>
              <code>
                {xlm(recorded.window_spent)} / {xlm(recorded.max_per_window)} XLM
              </code>
              {live && (
                <span className="current">
                  Live{' '}
                  <code>
                    {xlm(a.window_spent)} / {xlm(a.max_per_window)} XLM
                  </code>
                </span>
              )}
            </div>
            {expanded && (
              <dl className="extra">
                <dt>Rolling window</dt>
                <dd>{fmt(a.window_ledgers)} ledgers</dd>
                <dt>Proof ledger</dt>
                <dd>#{fmt(proof.ledger)}</dd>
                <dt>Total settled</dt>
                <dd>{xlm(a.total_settled, 2)} XLM</dd>
                <dt>Merchant</dt>
                <dd>
                  <a
                    href={EXPLORER + 'account/' + a.allowed_merchant}
                    title={a.allowed_merchant}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {short(a.allowed_merchant)} <ArrowUpRight size={13} />
                  </a>
                </dd>
                <dt>Agent ID</dt>
                <dd title={proof.agents[i].agentId}>{short(proof.agents[i].agentId, 8)}</dd>
                <dt>Session key</dt>
                <dd title={a.agent_pk && hex(a.agent_pk)}>
                  {a.agent_pk ? short(hex(a.agent_pk), 8) : 'N/A'}
                </dd>
              </dl>
            )}
          </div>
        )
      })}
    </section>
  )
}

export default function App() {
  const [net, setNet] = useState({ protocol: proof.protocol, ledger: proof.ledger })
  const [data, setData] = useState(snapshot)
  const [mode, setMode] = useState<'sync' | 'live' | 'snapshot'>('sync')
  const [refreshing, setRefreshing] = useState(false)
  const running = useRef(false)
  const refresh = useCallback(async () => {
    if (running.current) return
    running.current = true
    setRefreshing(true)
    try {
      const [n, s] = await Promise.allSettled([network(), state(id)])
      if (s.status !== 'fulfilled' || n.status !== 'fulfilled') throw new Error()
      setNet(n.value)
      setData(s.value)
      setMode('live')
    } catch {
      setData(snapshot)
      setMode('snapshot')
    } finally {
      running.current = false
      setRefreshing(false)
    }
  }, [])
  useEffect(() => {
    refresh()
    const timer = setInterval(() => {
      if (!document.hidden) refresh()
    }, 20000)
    return () => clearInterval(timer)
  }, [refresh])
  const { vault, agents } = data
  const live = mode === 'live'
  const { ledger, protocol } = live ? net : proof
  return (
    <div id="overview">
      <Header>
        <div className="telemetry">
          <span className={live ? 'status ok' : 'status warn'} title={live ? 'Live RPC' : undefined}>
            <i className="dot" />
            Testnet{!live && (mode === 'sync' ? ' syncing' : ' snapshot')}
          </span>
          <span>
            · Protocol {protocol}
            {protocol === 30 && <span className="release"> (Bell)</span>} · #{fmt(ledger)}
          </span>
          <button onClick={refresh} className="icon-btn" disabled={refreshing} aria-label="Refresh ledger">
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
          </button>
        </div>
      </Header>
      <main className="wrap">
        <h1 className="sr-only">Treasury overview</h1>
        {mode === 'snapshot' && (
          <div className="banner" role="status">
            Verified Snapshot · Live RPC unavailable. Showing confirmed state at ledger{' '}
            <code>#{fmt(proof.ledger)}</code>.
          </div>
        )}
        <Overview vault={vault} />
        <div className="layout">
          <Workbench vault={vault} agents={agents} ledger={ledger} />
          <div className="rail">
            <Agents agents={agents} live={live} />
            <Guardian nonce={vault.policy_nonce} />
          </div>
        </div>
        <Ledger />
        <footer>
          <a href={proof.contractUrl} target="_blank" rel="noreferrer">
            OrbitVault <ArrowUpRight size={14} />
          </a>
          <span>
            Stellar Testnet · {proof.ownerMode} owner · <code>{short(vault.owner, 4)}</code>
          </span>
        </footer>
      </main>
    </div>
  )
}
