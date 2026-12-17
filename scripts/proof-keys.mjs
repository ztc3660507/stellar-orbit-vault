import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk'
import { guardianKey, sessionKey, hex, unhex } from '../web/src/lib/crypto.ts'
import { OWNER } from '../web/src/lib/stellar-rpc.ts'

// Pass material over a private stdin pipe to Windows DPAPI. Only ciphertext goes to disk.
function protect(data, decrypt = false) {
  const cmd =
    'Add-Type -AssemblyName System.Security; ' +
    '$inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
    '[Console]::Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::' +
    (decrypt ? 'Unprotect' : 'Protect') +
    '($inputBytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)))'
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    windowsHide: true,
    input: Buffer.from(data).toString('base64'),
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  return Buffer.from(output.toString(), 'base64')
}
export function keys(folder, freshOwner) {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'signers.dpapi')
  if (!existsSync(file)) {
    const key = () => {
      const k = sessionKey()
      return [hex(k.publicKey), hex(k.secretKey)]
    }
    const guardian = guardianKey()
    const payload = JSON.stringify({
      payer: freshOwner ? Keypair.random().secret() : null,
      guardian: [hex(guardian.publicKey), hex(guardian.secretKey)],
      agents: [key(), key()],
    })
    writeFileSync(file, protect(payload), { flag: 'wx' })
  }
  const saved = JSON.parse(protect(readFileSync(file), true).toString())
  const payer = freshOwner ? Keypair.fromSecret(saved.payer) : null
  const owner = payer?.publicKey() ?? OWNER
  return {
    owner,
    guardian: saved.guardian.map(unhex),
    agents: saved.agents.map((pair) => pair.map(unhex)),
    sign(tx) {
      if (payer) {
        tx.sign(payer)
        return tx
      }
      const cli = process.env.STELLAR_CLI ?? 'D:\\Codex\\Tools\\stellar-cli\\stellar.exe'
      const signed = execFileSync(
        cli,
        [
          '--config-dir',
          join(process.cwd(), '.local-keys'),
          '--no-cache',
          '--quiet',
          'tx',
          'sign',
          '--sign-with-key',
          'orbit_owner',
          '--network-passphrase',
          Networks.TESTNET,
        ],
        { input: tx.toXDR(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
      )
        .toString()
        .trim()
      const parsed = TransactionBuilder.fromXDR(signed, Networks.TESTNET)
      if (
        hex(parsed.hash()) !== hex(tx.hash()) ||
        parsed.signatures.length !== 1 ||
        !Keypair.fromPublicKey(OWNER).verify(tx.hash(), parsed.signatures[0].signature.value)
      )
        throw new Error('Unexpected CLI signer')
      return parsed
    },
  }
}
