//! The wire format is fixed-width, with no XDR framing or variable-length fields.
use crate::AgentPolicy;
use soroban_sdk::{Address, Bytes, BytesN, Env};

fn address(out: &mut Bytes, addr: &Address) {
    let mut buf = [0u8; 56];
    addr.to_string().copy_into_slice(&mut buf[..56]);
    out.extend_from_slice(&buf);
}

fn start(env: &Env, domain: &[u8]) -> Bytes {
    let mut out = Bytes::from_slice(env, domain);
    address(&mut out, &env.current_contract_address());
    out
}

pub fn register(env: &Env, nonce: u64, id: &BytesN<32>, p: &AgentPolicy) -> Bytes {
    let mut b = start(env, b"ORBITVAULT:REGISTER_AGENT:v1");
    b.extend_from_slice(&nonce.to_be_bytes());
    b.append(&id.clone().into());
    b.append(&p.agent_pk.clone().into());
    b.extend_from_slice(&p.max_per_tx.to_be_bytes());
    b.extend_from_slice(&p.max_per_window.to_be_bytes());
    b.extend_from_slice(&p.window_ledgers.to_be_bytes());
    address(&mut b, &p.allowed_merchant);
    b
}

pub fn freeze(env: &Env, nonce: u64, id: &BytesN<32>) -> Bytes {
    let mut b = start(env, b"ORBITVAULT:FREEZE_AGENT:v1");
    b.extend_from_slice(&nonce.to_be_bytes());
    b.append(&id.clone().into());
    b
}

pub fn withdraw(env: &Env, nonce: u64, to: &Address, amount: i128) -> Bytes {
    let mut b = start(env, b"ORBITVAULT:WITHDRAW:v1");
    b.extend_from_slice(&nonce.to_be_bytes());
    address(&mut b, to);
    b.extend_from_slice(&amount.to_be_bytes());
    b
}

pub fn settle(
    env: &Env,
    id: &BytesN<32>,
    merchant: &Address,
    amount: i128,
    resource: &BytesN<32>,
    nonce: u64,
    deadline: u32,
) -> Bytes {
    let mut b = start(env, b"ORBITVAULT:SETTLE_X402:v1");
    b.append(&id.clone().into());
    address(&mut b, merchant);
    b.extend_from_slice(&amount.to_be_bytes());
    b.append(&resource.clone().into());
    b.extend_from_slice(&nonce.to_be_bytes());
    b.extend_from_slice(&deadline.to_be_bytes());
    b
}
