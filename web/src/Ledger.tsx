import { Fragment, useState } from 'react'
import { ArrowUpRight, ChevronDown, CircleCheck, Download } from 'lucide-react'
import { xlm } from './lib/policy'
import { fmt, proof, short } from './model'

const download = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(proof, null, 2))
const transactions = [...proof.transactions].reverse()

export function Ledger() {
  const [expanded, setExpanded] = useState('')
  return (
    <section className="panel ledger" id="ledger">
      <div className="panel-title">
        <h2>Proof Ledger</h2>
        <span className="meta">{transactions.length} transactions</span>
        <a className="btn download" href={download} download="testnet-deployment.json">
          <Download size={15} />
          Download Proof JSON
        </a>
      </div>
      <table aria-label="Confirmed Testnet transactions">
        <thead>
          <tr>
            <th>Operation</th>
            <th className="numeric">Amount</th>
            <th>Ledger #</th>
            <th>Tx hash · Stellar Expert</th>
            <th className="numeric cost">CPU instructions</th>
            <th className="numeric cost">Memory bytes</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((tx) => {
            const [method, resource] = tx.step.split(' / ')
            const approval = proof.approvals.find((a) => a.hash === tx.hash)
            const quote = proof.quotes.find((q) => q.response.transaction === tx.hash)
            const target = resource || proof.agents.find((a) => a.agentId === approval?.agentId)?.label
            const open = expanded === tx.hash
            return (
              <Fragment key={tx.hash}>
                <tr className="ledger-row">
                  <td>
                    <button aria-expanded={open} onClick={() => setExpanded(open ? '' : tx.hash)}>
                      <ChevronDown className="chevron" size={15} />
                      <span>
                        {method}
                        {target && <small>{target}</small>}
                      </span>
                    </button>
                  </td>
                  <td className="numeric">{tx.amount ? xlm(BigInt(tx.amount), 2) + ' XLM' : '—'}</td>
                  <td>#{fmt(tx.ledger)}</td>
                  <td>
                    <a
                      className="hash"
                      href={tx.url}
                      title={'Stellar Expert · ' + tx.hash}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {short(tx.hash, 8)} <ArrowUpRight size={14} />
                    </a>
                  </td>
                  <td className="numeric cost">{fmt(tx.cpu)}</td>
                  <td className="numeric cost">{fmt(tx.memory)}</td>
                  <td>
                    <span className="ok">
                      <CircleCheck size={14} />
                      Success
                    </span>
                  </td>
                </tr>
                {open && (
                  <tr>
                    <td colSpan={7} className="drawer">
                      <div>
                        <time>{new Date(Number(tx.createdAt) * 1000).toUTCString()}</time>
                        <span>{tx.authEntries} Soroban auth entries</span>
                        <span>{fmt(tx.cpu)} CPU instructions</span>
                        <span>{fmt(tx.memory)} memory bytes</span>
                      </div>
                      <pre tabIndex={0} aria-label="Transaction JSON">
                        {JSON.stringify({ transaction: tx, approval, quote }, null, 2)}
                      </pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
