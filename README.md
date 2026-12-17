# OrbitVault

**Stellar Hacks · Full Orbit · 2026 Year-in-Review Mixtape**

A treasury for agents that pay per API request. The owner and a post-quantum guardian set limits together. The agent signs individual payments with a scoped P-256 session key. The guardian can freeze an agent alone.

[Live Testnet App](https://ztc3660507.github.io/stellar-orbit-vault/) · [Open the Testnet contract](https://stellar.expert/explorer/testnet/contract/CASTDISMGRN2SKUAAE7Y6DGQ6MD65QDKZMKZN6XRN353YXQ4AFCPXN5Z) · [Green Soroban CI](https://github.com/ztc3660507/stellar-orbit-vault/actions/runs/49965674750) · [Public proof](web/src/data/testnet-deployment.json) · [Deployed WASM](artifacts/orbit_vault.wasm)

## Judge quickstart

Use Node 24 and npm from the repository root. The dashboard and all local tests run without signing credentials.

```sh
npm ci
npm test
npm run build
npm run dev
```

Open the local URL printed by Vite. No wallet is needed. The page polls the [Stellar Testnet RPC](https://soroban-testnet.stellar.org) for protocol, ledger, SAC balance and both policies. If reads fail, **Verified Snapshot** shows the recorded ledger and balances.

For a single-file preview, run `npm run portable` and open `web/dist/OrbitVault.html` in Chrome. Fonts, scripts, the logo and public proof are embedded. Live RPC reads still need an internet connection.

1. Open **x402 Console**. The initial trace shows the first recorded receipt. Choose **Run simulation** to check a new quote. Change the amount, nonce or merchant to exercise the policy. The browser signs with a temporary session key, verifies the signature and runs the local policy calculation.
2. Switch to **Live Testnet RPC**. Verify the original 1.5 XLM receipt against its on-chain digest. Select an attack and simulate it. The contract checks policy before signature verification, so these probes need no registered secret. Custom policy-compliant payments reach signature verification and fail with a temporary key.
3. In **PQ Guardian**, verify beta’s actual freeze, generate a new guardian signature, flip a byte and probe the kill-switch. A temporary guardian produces a valid local signature but the vault rejects it with `Crypto, InvalidInput`. Every browser RPC call is read-only. Freighter can display a connected address.
4. Expand a **Proof Ledger** row for details. Download the JSON for the complete receipts, signatures, public keys and rejection traces. CPU instructions and memory bytes come from confirmed transaction diagnostics. When a simulation omits actual usage, the UI shows N/A and labels any instruction budget separately.

## Live proof

Protocol 30 (Bell), Testnet. The vault received **50 XLM**. The provider balance went from **10,000** to **10,001.5** to **10,004 XLM**. The vault retained **46 XLM**. All amounts below are Testnet units. The 120-ledger spend meter ages to zero while cumulative settlement remains 4 XLM.

| Identity | Public address |
| --- | --- |
| Vault | `CASTDISMGRN2SKUAAE7Y6DGQ6MD65QDKZMKZN6XRN353YXQ4AFCPXN5Z` |
| Friendbot-funded demo owner | `GBVT5EKETX5XPDLXGMNPTI43A343X3M4S2W7AVX46K6GXHLJSWLJHFGC` |
| Provider, orbit_provider | `GDJHX7JY2SX6UJG2GNJ3BEPDKTWUXLITIVOUTK7J5D24IOLK34MNVLTQ` |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |

This deployment used a separate demo owner to leave the existing CLI identities untouched. The named `orbit_owner` address is `GC3QPEUXLOIGW7MBCRT5A3DMKN2ADITWMRRLA77CLDH7TGO7RMC4GMMK`. It did not sign the recorded deployment.

| Operation | Ledger | Stellar Expert |
| --- | ---: | --- |
| `upload_wasm` | 6290547 | [17136d56…225b2399](https://stellar.expert/explorer/testnet/tx/17136d567d5d1ea0e540f2b375f24175d47c0d060457922c3d60194a225b2399) |
| `deploy` | 6290548 | [64ccc16e…2219f537](https://stellar.expert/explorer/testnet/tx/64ccc16e4e633f7c0ecf16732007d1be51a54252f88c90fc9d007e492219f537) |
| `init` | 6290549 | [6e547064…04382762](https://stellar.expert/explorer/testnet/tx/6e547064cbdbd43d3d1658a31aad398fed12ad1687f6ea799147a18c04382762) |
| `deposit` | 6290551 | [c7f45862…44ae847b](https://stellar.expert/explorer/testnet/tx/c7f4586261aa07f559c23a58322548462d3bc049e0a0a7678db5928844ae847b) |
| `register_agent / agent-alpha` | 6290552 | [db77c75f…01db5d6f](https://stellar.expert/explorer/testnet/tx/db77c75f09ff4fa39cb08ee50698eb8a9e97b37ea2844b607e124f2401db5d6f) |
| `register_agent / agent-beta` | 6290553 | [e86d7bc8…c4d0f3f0](https://stellar.expert/explorer/testnet/tx/e86d7bc837f6600020cfef0237cb0bbd937a67be9dbb746ebf497327c4d0f3f0) |
| `settle_x402 /v1/market-oracle` | 6290555 | [13e33b79…b90732e7](https://stellar.expert/explorer/testnet/tx/13e33b79800b2a15a19cd6ab81be51fb543a4ba4aa9c181673e8b956b90732e7) |
| `settle_x402 /v1/zk-prover-quote` | 6290557 | [e84b1738…ce663983](https://stellar.expert/explorer/testnet/tx/e84b17382d0667880eea3b41b6f545e8935df5ea0c2d3a984aaa8215ce663983) |
| `freeze_agent` | 6290558 | [a9b525de…fd420200](https://stellar.expert/explorer/testnet/tx/a9b525de08d3fe575c0533191ad508a393f5f762fe4b388abf81678efd420200) |

| Session | Per request | Rolling 120 ledgers | Status |
| --- | ---: | ---: | --- |
| agent-alpha | 5 XLM | 12 XLM | Active |
| agent-beta | 2 XLM | 6 XLM | Frozen |

Live `simulateTransaction` rejections were **PerTxCapExceeded #10**, **ReceiptReplayed #12**, **UnauthorizedMerchant #8** and **AgentFrozen #7**. These are simulations, so they have ledger numbers and traces without transaction hashes.

## How a payment works

```mermaid
sequenceDiagram
    participant A as Agent (P-256)
    participant P as API provider
    participant V as OrbitVault
    participant X as Native XLM SAC
    participant G as ML-DSA guardian
    A->>P: GET /v1/market-oracle
    P-->>A: HTTP 402 + PAYMENT-REQUIRED
    A->>P: GET + PAYMENT-SIGNATURE
    P->>V: settle_x402 via relayer
    V->>V: Check policy, nonce, deadline and P-256
    V->>X: transfer(vault, merchant, stroops)
    V-->>P: Receipt ID and ledger event
    P-->>A: HTTP 200 + PAYMENT-RESPONSE + data
    G->>V: Signed freeze_agent via any relayer
```

[The resource server and agent](scripts/x402.mjs) use the [x402 v2 HTTP exchange](https://github.com/x402-foundation/x402/blob/main/specs/x402-specification-v2.md) with a custom `orbit-exact` scheme on `stellar:testnet`. The two sample APIs run on loopback. The deterministic agent validates the challenge and automatically retries after signing the exact amount, merchant, SHA-256 of the resource path, nonce and deadline. The provider waits for Soroban confirmation before returning the sample data. Payments use the [SEP-0041 token interface](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0041.md) on the native XLM SAC. The custom scheme needs a compatible provider. No external facilitator or model service is required.

## Contract and signature boundaries

[Contract source](contracts/orbit-vault/src/lib.rs) · [Rust wire format](contracts/orbit-vault/src/payload.rs) · [TypeScript wire format](web/src/lib/crypto.ts)

* The constructor fixes the initializer at deployment. `init` requires that owner's authorization. Depositors authorize their own transfers. The live balance is read from the SAC.
* `register_agent` and `withdraw_unspent` require owner auth and a [CAP-0087](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md) ML-DSA-44 signature. `freeze_agent` needs only the guardian. The recorded freeze had zero Soroban auth entries. The demo owner paid network fees. A relayer can submit the same kind of request without the owner key.
* The host verifies the full message with context `orbit-vault-v1`, a 1,312-byte public key and a 2,420-byte signature. Successful guardian actions advance a shared u64 policy nonce. The policy label is display metadata outside the guardian payload. Agent identity uses 32 raw SHA-256 bytes.
* `settle_x402` checks a 65-byte uncompressed P-256 key and a low-S compact 64-byte signature over **one** SHA-256 digest. The digest also identifies the receipt. These are passkey-compatible curve primitives with software session keys. The demo does not enroll a WebAuthn authenticator or check WebAuthn client data.
* Each payload starts with ASCII `ORBITVAULT:<ACTION>:v1` and the contract's 56-byte ASCII StrKey. Other addresses are also 56 ASCII bytes. Nonces are u64, amounts are signed i128 stroops and ledger counts are u32, all big-endian. One XLM is 10,000,000 stroops. No length prefixes or XDR wrappers enter the signed bytes.
* The window includes only ledgers with age strictly below `window_ledgers`. One bucket per occupied ledger bounds storage. Policies allow 1–512 ledgers. The quote remains valid through its deadline. Receipts persist by `(agent_id, receipt_nonce)`. Frozen agents cannot be re-registered. Contract state and SAC transfers commit atomically.
* The emergency switch still needs an intact guardian and an up-to-date nonce. Compromise of the classical key alone cannot configure agents, withdraw, or disable a valid freeze. Existing active sessions can still spend up to their caps until frozen. This hackathon contract has no independent security audit. Use Testnet only.

## Build and verify

Use Rust stable, the `wasm32v1-none` target and [Stellar CLI 30.1.0](https://github.com/stellar/stellar-cli/releases/tag/v30.1.0). On the original Windows machine, first run `. .\scripts\windows-rust.ps1` from the project root to put the isolated toolchain on this shell's PATH.

```sh
rustup target add wasm32v1-none
cd contracts/orbit-vault
cargo test --locked
stellar contract build --locked --optimize
cd ../..
npm test
npm run build
npm run verify:proof
npm run qa
```

* `cargo test` uses the SDK test host, a registered test SAC, FIPS 204 and P-256 signers. `npm test` includes canonical vectors, a Rust/TypeScript withdrawal digest, archived on-chain signature checks, RPC parsing and policy tests.
* `npm run verify:proof` is a read-only RPC audit of all nine transaction hashes and ledgers, both receipts and all guardian approvals. RPC history retention and Testnet resets can affect it. Offline verification still works against the committed JSON and WASM.
* `npm run qa` starts a temporary production preview, checks 1440×900 and 390×844 with Playwright, tests live probes, wallet absence and the snapshot path, and closes Chrome and the preview. Set `CHROME_PATH` if Chrome is outside the detected Windows paths. Screenshots and the JSON report are written to `.qa/`.
* The deployed artifact is 15,074 bytes. SHA-256 is `4ff0f6bbfc275184c84b80682fc867ad549dfbeca8a09a4e7066a864a9c7b89e`. The original build used Rust 1.100.1, SDK 30.0.0 and CLI 30.1.0. Toolchain changes can affect the binary. [The GitHub workflow](.github/workflows/build-soroban.yml) runs on main pushes and manual dispatch and uploads `orbit-vault-wasm`.
* Netlify uses [netlify.toml](netlify.toml) with the `web` base and `dist` publish directory. The public site only needs the web build. No server secrets belong in Netlify.

## Reproduce a Testnet deployment

The following commands submit real **Testnet** transactions and replace the public proof on success. Pick one signer mode. The Windows helper protects new signing material with current-user DPAPI under ignored `.proof/`. Keep that local state private and retain it for recovery. No signing material is needed to run the dashboard.

```powershell
# Separate Friendbot-funded signer
npm run proof -- --testnet-demo

# Only with explicit access to the local orbit_owner CLI identity
npm run proof -- --cli-owner artifacts/orbit_vault.wasm
```

The script checks the network and native token. It prefers the compiled release WASM, then `artifacts/orbit_vault.wasm`. CLI mode invokes `stellar tx sign` with the repository's `.local-keys` config and verifies the returned public signature. It never exports the Stellar secret. The provider is only a recipient.

The per-mode journal records a pending hash before sending. After a transport interruption, rerun the same command to check that hash. Do not submit a replacement until the original outcome is known. A completed journal reuses its confirmed steps. Keep separate workspaces for independent vaults. The demo stores guardian and session keys under one Windows user for reproducibility. A production design should isolate the guardian offline and plan for storage renewal and key recovery.
