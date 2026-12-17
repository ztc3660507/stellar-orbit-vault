import { createServer } from 'node:http'
import { once } from 'node:events'
import { hex, unhex, hashText, signSession, settlePayload, verifySession } from '../web/src/lib/crypto.ts'
import { PROVIDER, SAC } from '../web/src/lib/stellar-rpc.ts'

const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64')
const decode = (value) => JSON.parse(Buffer.from(value, 'base64').toString('utf8'))

// A local resource server and agent speak HTTP 402. Only confirmed Testnet settlement unlocks HTTP 200.
export async function exchange({ contractId, path, quote, agent, settle, resource }) {
  const challenge = {
    x402Version: 2,
    resource: { url: path, mimeType: 'application/json', description: 'OrbitVault testnet data' },
    accepts: [
      {
        scheme: 'orbit-exact',
        network: 'stellar:testnet',
        asset: SAC,
        amount: String(quote.amount),
        payTo: PROVIDER,
        maxTimeoutSeconds: 90,
        extra: {
          contractId,
          agentId: hex(quote.agentId),
          receiptNonce: String(quote.nonce),
          deadlineLedger: quote.deadline,
          resourceHash: hex(quote.resourceHash),
        },
      },
    ],
  }
  let locked = false,
    result,
    failure
  const server = createServer(async (req, res) => {
    if (req.method !== 'GET' || req.url !== path) return res.writeHead(404).end()
    const auth = req.headers['payment-signature']
    if (!auth) return res.writeHead(402, { 'PAYMENT-REQUIRED': encode(challenge) }).end()
    if (locked) return res.writeHead(409).end()
    try {
      const { payload } = decode(auth)
      const sig = unhex(payload.signature)
      if (!verifySession(sig, settlePayload(contractId, quote), agent[0])) return res.writeHead(403).end()
      locked = true
      result = await settle(sig)
      const body = await resource()
      res
        .writeHead(200, {
          'PAYMENT-RESPONSE': encode({ success: true, network: 'stellar:testnet', transaction: result.hash }),
          'Content-Type': 'application/json',
        })
        .end(JSON.stringify(body))
    } catch (e) {
      failure = e
      res.writeHead(500).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const url = 'http://127.0.0.1:' + server.address().port + path
    const first = await fetch(url)
    if (first.status !== 402) throw new Error('Missing payment challenge')
    const required = decode(first.headers.get('payment-required'))
    const accepted = required.accepts[0]
    if (
      JSON.stringify(required) !== JSON.stringify(challenge) ||
      accepted.extra.resourceHash !== hex(hashText(path))
    )
      throw new Error('Unexpected merchant quote')
    const signature = hex(signSession(settlePayload(contractId, quote), agent[1]))
    const retry = await fetch(url, {
      headers: {
        'PAYMENT-SIGNATURE': encode({
          x402Version: 2,
          accepted,
          resource: required.resource,
          payload: { signature },
        }),
      },
    })
    if (failure) throw failure
    if (!retry.ok) throw new Error('Provider refused payment')
    const response = decode(retry.headers.get('payment-response'))
    if (!response.success || response.transaction !== result.hash) throw new Error('Missing settlement proof')
    return { required, response, signature, http: [first.status, retry.status], data: await retry.json() }
  } finally {
    server.close()
    server.closeIdleConnections()
  }
}
