import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react'
import {
  Wallet,
  Check,
  ArrowUpRight,
  Copy,
  LayoutDashboard,
  SquareTerminal,
  ShieldCheck,
  ListTree,
  Radio,
  RefreshCw,
  Layers,
  Bot,
  Snowflake,
  Activity,
  ArrowLeftRight,
  ChevronDown,
  FileJson,
  CircleCheck,
  X,
  ExternalLink,
  Box,
} from 'lucide-react'
import { network, state, EXPLORER } from './lib/stellar-rpc'
import { xlm, type Agent } from './lib/policy'
import { proof, snapshot, id, fmt, short } from './model'
import { Orbit } from './Orbit'
import { Workbench, Lab } from './Workbench'

const links = [
  ['overview', 'Overview', LayoutDashboard],
  ['workbench', 'x402 Workbench', SquareTerminal],
  ['lab', 'PQ Lab', ShieldCheck],
  ['ledger', 'Proof Ledger', ListTree],
] as const
function Header() {
  const [active, setActive] = useState(location.hash.slice(1) || 'overview')
  const [wallet, setWallet] = useState('')
  const [notice, setNotice] = useState('')
  const [waiting, setWaiting] = useState(false)
  async function connect() {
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
          <img width="40" height="40" alt="" src="/orbit.svg" />
          OrbitVault
        </a>
        <nav>
          {links.map(([key, label, Icon]) => (
            <a
              key={key}
              href={'#' + key}
              aria-current={key === active ? 'location' : undefined}
              onClick={() => setActive(key)}
            >
              <Icon size={16} />
              {label}
            </a>
          ))}
        </nav>
        <div className="network">
          <i className="dot" />
          <span>
            <span className="network-name">Stellar </span>Testnet
          </span>
        </div>
        <button
          className="wallet"
          disabled={waiting}
          onClick={connect}
          title={wallet ? 'Disconnect from this page' : 'Connect Freighter'}
        >
          <Wallet size={16} />
          {waiting ? 'Checking…' : wallet ? short(wallet, 4) : 'Connect wallet'}
        </button>
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button aria-label="Dismiss" onClick={() => setNotice('')}>
              <X size={16} />
            </button>
          </div>
        )}
      </div>
    </header>
  )
}

function CopyId({ value }: { value: string }) {
  const [status, set] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      set('Copied')
    } catch {
      set('Copy blocked')
    }
    setTimeout(() => set(''), 1800)
  }
  return (
    <button className="icon-btn" aria-label="Copy contract ID" onClick={copy}>
      {status ? (
        <>
          <Check size={15} />
          <small>{status}</small>
        </>
      ) : (
        <Copy size={15} />
      )}
    </button>
  )
}
function Stellar() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      aria-hidden
    >
      <path d="M5 16A11 11 0 0 1 23 7.5M27 16A11 11 0 0 1 9 24.5M1 19 31 4M1 28 31 13" />
    </svg>
  )
}
function Robot({ frozen }: { frozen: boolean }) {
  return (
    <span className={'robot ' + (frozen ? 'amber' : 'cyan')}>
      <Bot size={21} />
    </span>
  )
}
function Agents({ agents }: { agents: Agent[] }) {
  const [open, setOpen] = useState('')
  return (
    <section className="panel agents">
      <div className="panel-title">
        <h2>
          <Bot />
          Agent policies
        </h2>
        <span className="muted small mono">P-256</span>
      </div>
      {agents.map((a, i) => (
        <div className={'agent ' + (a.frozen ? 'amber' : 'cyan')} key={a.label}>
          <button
            className="agent-row"
            aria-expanded={open === a.label}
            onClick={() => setOpen(open === a.label ? '' : a.label)}
          >
            <Robot frozen={a.frozen} />
            <strong>{a.label}</strong>
            <span className="status">
              {a.frozen ? <Snowflake size={13} /> : <i className="dot" />}
              {a.frozen ? 'Frozen' : 'Active'}
            </span>
            <ChevronDown size={16} />
          </button>
          <div className="limits">
            <span>
              Per tx <b>{xlm(a.max_per_tx)} XLM</b>
            </span>
            <span>
              Window{' '}
              <b>
                {xlm(a.window_spent)} / {xlm(a.max_per_window)} XLM
              </b>
            </span>
          </div>
          <div className="meter">
            <div style={{ width: Math.min(100, Number((100n * a.window_spent) / a.max_per_window)) + '%' }} />
          </div>
          {open === a.label && (
            <dl className="extra">
              <dt>Rolling window</dt>
              <dd>{a.window_ledgers} ledgers</dd>
              <dt>Merchant</dt>
              <dd>
                <a href={EXPLORER + 'account/' + a.allowed_merchant} target="_blank" rel="noreferrer">
                  {short(a.allowed_merchant)} ↗
                </a>
              </dd>
              <dt>Agent ID</dt>
              <dd title={proof.agents[i].agentId}>{short(proof.agents[i].agentId, 8)}</dd>
              <dt>Session key</dt>
              <dd title={proof.agents[i].agent_pk}>{short(proof.agents[i].agent_pk, 8)}</dd>
            </dl>
          )}
        </div>
      ))}
    </section>
  )
}
function Metric({ children, title, value }: { children: ReactNode; title: string; value: ReactNode }) {
  return (
    <div>
      <span>
        {children}
        {title}
      </span>
      <strong>{value}</strong>
    </div>
  )
}
function Ledger() {
  const [expanded, setExpanded] = useState('')
  const download = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(proof, null, 2))
  return (
    <section className="panel ledger" id="ledger">
      <div className="panel-title">
        <h2>
          <ListTree />
          On-chain proof ledger
        </h2>
        <a className="download" href={download} download="testnet-deployment.json">
          <FileJson size={15} />
          Proof JSON
        </a>
      </div>
      <div className="ledger-row labels">
        <span>Operation</span>
        <span>Ledger</span>
        <span>Transaction hash</span>
        <span>CPU instructions</span>
        <span>Memory bytes</span>
        <span>Result</span>
      </div>
      {[...proof.transactions].reverse().map((tx) => {
        const [step, target] = tx.step.split(' / ')
        const amount = 'amount' in tx && tx.amount ? xlm(BigInt(tx.amount)) + ' XLM' : ''
        const open = expanded === tx.hash
        return (
          <div key={tx.hash} className="entry">
            <div className="ledger-row">
              <button aria-expanded={open} onClick={() => setExpanded(open ? '' : tx.hash)}>
                <ChevronDown size={14} />
                {step}
                {amount && <small>{amount}</small>}
              </button>
              <span>#{fmt(tx.ledger)}</span>
              <a className="hash" href={tx.url} target="_blank" rel="noreferrer" title={tx.hash}>
                {short(tx.hash, 8)}
                <ArrowUpRight size={15} />
              </a>
              <span>{fmt(tx.cpu)}</span>
              <span>{fmt(tx.memory)}</span>
              <span className="ok">
                <CircleCheck size={14} />
                Success
              </span>
            </div>
            {open && (
              <div className="trace">
                <b>{target || step}</b> · {new Date(Number(tx.createdAt) * 1000).toUTCString()}
                <p>
                  {tx.authEntries} Soroban auth entries · {fmt(tx.cpu)} CPU instructions · {fmt(tx.memory)}{' '}
                  memory bytes
                </p>
                <a href={tx.url} target="_blank" rel="noreferrer">
                  {tx.hash}
                </a>
                {'receiptId' in tx && <p>Receipt {tx.receiptId}</p>}
              </div>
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
      if (n.status === 'fulfilled') setNet(n.value)
      if (s.status !== 'fulfilled' || n.status !== 'fulfilled') throw new Error()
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
  const ledger = mode === 'live' ? net.ledger : proof.ledger
  return (
    <div id="overview">
      <Header />
      <main className="wrap">
        <div className="heading">
          <h1>Treasury overview</h1>
          <div className="telemetry">
            <span className={mode === 'live' ? 'ok' : ''}>
              <Radio size={16} />
              {mode === 'live' ? 'Live RPC' : mode === 'sync' ? 'Syncing' : 'Snapshot'}
            </span>
            <span>
              <Layers size={15} />
              Ledger <b>#{fmt(ledger)}</b>
            </span>
            <span className="protocol">
              Protocol {mode === 'live' ? net.protocol : proof.protocol}{' '}
              {(mode === 'live' ? net.protocol : proof.protocol) === 30 && '· Bell'}
            </span>
            <button onClick={refresh} className="icon-btn" disabled={refreshing} aria-label="Refresh ledger">
              <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
            </button>
          </div>
        </div>
        {mode === 'snapshot' && (
          <div className="banner" role="status">
            Verified Snapshot · Live RPC unavailable. Showing confirmed state at ledger #{fmt(proof.ledger)}.
          </div>
        )}
        <div className="layout">
          <section className="panel hero">
            <Orbit />
            <div className="balance-label">
              <Stellar />
              Vault balance
            </div>
            <div className="balance">
              {xlm(vault.balance, 2)} <span>XLM</span>
            </div>
            <div className="contract">
              <Box size={15} />{' '}
              <a href={proof.contractUrl} title={id} target="_blank" rel="noreferrer">
                {short(id, 7)}
              </a>
              <CopyId value={id} />
              <a
                aria-label="Open contract on Stellar Expert"
                href={proof.contractUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} />
              </a>
            </div>
            <div className="metrics">
              <Metric
                title="x402 settled"
                value={
                  <>
                    {xlm(vault.total_settled, 2)} <small>XLM</small>
                  </>
                }
              >
                <ArrowLeftRight />
              </Metric>
              <Metric title="Active agents" value={vault.active_agents}>
                <Activity />
              </Metric>
              <Metric title="Frozen agents" value={vault.frozen_agents}>
                <Snowflake />
              </Metric>
            </div>
          </section>
          <Agents agents={agents} />
          <Workbench vault={vault} agents={agents} ledger={ledger} />
          <Lab nonce={vault.policy_nonce} />
        </div>
        <Ledger />
        <footer>
          <a href={proof.contractUrl} target="_blank" rel="noreferrer">
            OrbitVault <ArrowUpRight size={14} />
          </a>
          <span>
            Stellar Testnet · {proof.ownerMode} owner · {short(vault.owner, 4)}
          </span>
        </footer>
      </main>
    </div>
  )
}
