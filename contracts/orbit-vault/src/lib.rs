#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Bytes, BytesN, Env, String, Vec,
};

mod payload;
#[cfg(test)]
mod test;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidAmount = 3,
    InvalidPolicy = 4,
    AgentAlreadyExists = 5,
    AgentNotFound = 6,
    AgentFrozen = 7,
    UnauthorizedMerchant = 8,
    QuoteExpired = 9,
    PerTxCapExceeded = 10,
    WindowCapExceeded = 11,
    ReceiptReplayed = 12,
    InsufficientVaultBalance = 13,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct VaultInfo {
    pub owner: Address,
    pub token: Address,
    pub pq_pubkey: BytesN<1312>,
    pub policy_nonce: u64,
    pub balance: i128,
    pub total_settled: i128,
    pub active_agents: u32,
    pub frozen_agents: u32,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct AgentPolicy {
    pub label: String,
    pub agent_pk: BytesN<65>,
    pub max_per_tx: i128,
    pub max_per_window: i128,
    pub window_ledgers: u32,
    pub allowed_merchant: Address,
    pub frozen: bool,
    pub window_spent: i128,
    pub total_settled: i128,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct SettledReceipt {
    pub receipt_id: BytesN<32>,
    pub agent_id: BytesN<32>,
    pub merchant: Address,
    pub amount: i128,
    pub resource_hash: BytesN<32>,
    pub receipt_nonce: u64,
    pub deadline_ledger: u32,
    pub settled_ledger: u32,
}

#[contracttype]
enum Key {
    Initializer,
    Info,
    Agent(BytesN<32>),
    Spends(BytesN<32>),
    Receipt(BytesN<32>, u64),
}

#[contractevent]
struct Init {
    #[topic]
    owner: Address,
    token: Address,
}
#[contractevent]
struct Deposit {
    #[topic]
    from: Address,
    amount: i128,
}
#[contractevent]
struct RegisterAgent {
    #[topic]
    agent_id: BytesN<32>,
    merchant: Address,
    max_per_tx: i128,
    max_per_window: i128,
    window_ledgers: u32,
}
#[contractevent(topics = ["settle_x402"])]
struct SettleX402 {
    #[topic]
    agent_id: BytesN<32>,
    #[topic]
    merchant: Address,
    amount: i128,
    receipt_id: BytesN<32>,
    receipt_nonce: u64,
}
#[contractevent]
struct FreezeAgent {
    #[topic]
    agent_id: BytesN<32>,
    policy_nonce: u64,
}
#[contractevent]
struct WithdrawUnspent {
    #[topic]
    to: Address,
    amount: i128,
}

fn info(env: &Env) -> VaultInfo {
    env.storage()
        .instance()
        .get(&Key::Info)
        .unwrap_or_else(|| panic_with_error!(env, Error::NotInitialized))
}

fn save(env: &Env, v: &VaultInfo) {
    env.storage().instance().set(&Key::Info, v);
    env.storage().instance().extend_ttl(100_000, 500_000);
}

fn agent(env: &Env, id: &BytesN<32>) -> AgentPolicy {
    env.storage()
        .persistent()
        .get(&Key::Agent(id.clone()))
        .unwrap_or_else(|| panic_with_error!(env, Error::AgentNotFound))
}

fn guardian(env: &Env, v: &mut VaultInfo, message: &Bytes, signature: &BytesN<2420>) {
    let context = Bytes::from_slice(env, b"orbit-vault-v1");
    env.crypto()
        .ml_dsa_44_verify(&v.pq_pubkey, message, signature, &context);
    v.policy_nonce += 1;
    save(env, v);
}

fn transfer(env: &Env, v: &VaultInfo, to: &Address, amount: i128) -> Result<(), Error> {
    let token = token::Client::new(env, &v.token);
    let vault = env.current_contract_address();
    if to == &vault {
        return Err(Error::InvalidPolicy);
    }
    if token.balance(&vault) < amount {
        return Err(Error::InsufficientVaultBalance);
    }
    token.transfer(&vault, to, &amount);
    Ok(())
}

// One bucket per occupied ledger. Prune by age, never reset a whole fixed window at once.
fn rolling(env: &Env, id: &BytesN<32>, p: &mut AgentPolicy) -> Vec<(u32, i128)> {
    let now = env.ledger().sequence();
    let buckets: Vec<(u32, i128)> = env
        .storage()
        .persistent()
        .get(&Key::Spends(id.clone()))
        .unwrap_or_else(|| Vec::new(env));
    let mut skip = 0;
    for (ledger, amount) in buckets.iter() {
        if now - ledger < p.window_ledgers {
            break;
        }
        p.window_spent -= amount;
        skip += 1;
    }
    buckets.slice(skip..)
}

#[contract]
pub struct OrbitVault;

#[contractimpl]
impl OrbitVault {
    pub fn __constructor(env: Env, initializer: Address) {
        env.storage()
            .instance()
            .set(&Key::Initializer, &initializer);
    }

    pub fn init(
        env: Env,
        owner: Address,
        token: Address,
        pq_pubkey: BytesN<1312>,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&Key::Info) {
            return Err(Error::AlreadyInitialized);
        }
        if env
            .storage()
            .instance()
            .get::<_, Address>(&Key::Initializer)
            != Some(owner.clone())
        {
            return Err(Error::InvalidPolicy);
        }
        owner.require_auth();
        save(
            &env,
            &VaultInfo {
                owner: owner.clone(),
                token: token.clone(),
                pq_pubkey,
                policy_nonce: 0,
                balance: 0,
                total_settled: 0,
                active_agents: 0,
                frozen_agents: 0,
            },
        );
        Init { owner, token }.publish(&env);
        Ok(())
    }

    pub fn deposit(env: Env, from: Address, amount: i128) -> Result<(), Error> {
        let v = info(&env);
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        from.require_auth();
        token::Client::new(&env, &v.token).transfer(
            &from,
            &env.current_contract_address(),
            &amount,
        );
        Deposit { from, amount }.publish(&env);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn register_agent(
        env: Env,
        agent_id: BytesN<32>,
        label: String,
        agent_pk: BytesN<65>,
        max_per_tx: i128,
        max_per_window: i128,
        window_ledgers: u32,
        allowed_merchant: Address,
        pq_sig: BytesN<2420>,
    ) -> Result<(), Error> {
        let mut v = info(&env);
        v.owner.require_auth();
        // Bound the rolling history to fit one persistent ledger entry.
        if max_per_tx <= 0
            || max_per_window < max_per_tx
            || !(1..=512).contains(&window_ledgers)
            || agent_pk.get(0) != Some(4)
            || allowed_merchant == env.current_contract_address()
            || label.is_empty()
            || label.len() > 64
        {
            return Err(Error::InvalidPolicy);
        }
        let key = Key::Agent(agent_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AgentAlreadyExists);
        }
        let p = AgentPolicy {
            label,
            agent_pk,
            max_per_tx,
            max_per_window,
            window_ledgers,
            allowed_merchant: allowed_merchant.clone(),
            frozen: false,
            window_spent: 0,
            total_settled: 0,
        };
        let message = payload::register(&env, v.policy_nonce, &agent_id, &p);
        v.active_agents += 1;
        guardian(&env, &mut v, &message, &pq_sig);
        env.storage().persistent().set(&key, &p);
        env.storage()
            .persistent()
            .extend_ttl(&key, 100_000, 500_000);
        RegisterAgent {
            agent_id,
            merchant: allowed_merchant,
            max_per_tx,
            max_per_window,
            window_ledgers,
        }
        .publish(&env);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn settle_x402(
        env: Env,
        agent_id: BytesN<32>,
        merchant: Address,
        amount: i128,
        resource_hash: BytesN<32>,
        receipt_nonce: u64,
        deadline_ledger: u32,
        agent_sig: BytesN<64>,
    ) -> Result<BytesN<32>, Error> {
        let mut v = info(&env);
        let mut p = agent(&env, &agent_id);
        let now = env.ledger().sequence();
        let key = Key::Receipt(agent_id.clone(), receipt_nonce);
        let store = env.storage().persistent();
        if p.frozen {
            return Err(Error::AgentFrozen);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if merchant != p.allowed_merchant {
            return Err(Error::UnauthorizedMerchant);
        }
        if now > deadline_ledger {
            return Err(Error::QuoteExpired);
        }
        if store.has(&key) {
            return Err(Error::ReceiptReplayed);
        }
        if amount > p.max_per_tx {
            return Err(Error::PerTxCapExceeded);
        }
        let mut buckets = rolling(&env, &agent_id, &mut p);
        if amount > p.max_per_window - p.window_spent {
            return Err(Error::WindowCapExceeded);
        }

        let message = payload::settle(
            &env,
            &agent_id,
            &merchant,
            amount,
            &resource_hash,
            receipt_nonce,
            deadline_ledger,
        );
        let digest = env.crypto().sha256(&message);
        env.crypto()
            .secp256r1_verify(&p.agent_pk, &digest, &agent_sig);
        let receipt_id: BytesN<32> = digest.into();
        transfer(&env, &v, &merchant, amount)?;
        let mut bucket = amount;
        if let Some((ledger, prior)) = buckets.last() {
            if ledger == now {
                buckets.pop_back();
                bucket += prior;
            }
        }
        buckets.push_back((now, bucket));
        p.window_spent += amount;
        p.total_settled += amount;
        v.total_settled += amount;
        save(&env, &v);
        let spends = Key::Spends(agent_id.clone());
        let policy = Key::Agent(agent_id.clone());
        store.set(&spends, &buckets);
        store.set(&policy, &p);
        store.set(
            &key,
            &SettledReceipt {
                receipt_id: receipt_id.clone(),
                agent_id: agent_id.clone(),
                merchant: merchant.clone(),
                amount,
                resource_hash,
                receipt_nonce,
                deadline_ledger,
                settled_ledger: now,
            },
        );
        for k in [&key, &policy, &spends] {
            store.extend_ttl(k, 100_000, 500_000);
        }
        SettleX402 {
            agent_id,
            merchant,
            amount,
            receipt_id: receipt_id.clone(),
            receipt_nonce,
        }
        .publish(&env);
        Ok(receipt_id)
    }

    // Any relayer may deliver this message. The guardian alone authorizes the kill-switch.
    pub fn freeze_agent(env: Env, agent_id: BytesN<32>, pq_sig: BytesN<2420>) -> Result<(), Error> {
        let mut v = info(&env);
        let mut p = agent(&env, &agent_id);
        if p.frozen {
            return Err(Error::AgentFrozen);
        }
        let message = payload::freeze(&env, v.policy_nonce, &agent_id);
        v.active_agents -= 1;
        v.frozen_agents += 1;
        guardian(&env, &mut v, &message, &pq_sig);
        p.frozen = true;
        env.storage()
            .persistent()
            .set(&Key::Agent(agent_id.clone()), &p);
        FreezeAgent {
            agent_id,
            policy_nonce: v.policy_nonce - 1,
        }
        .publish(&env);
        Ok(())
    }

    pub fn withdraw_unspent(
        env: Env,
        to: Address,
        amount: i128,
        pq_sig: BytesN<2420>,
    ) -> Result<(), Error> {
        let mut v = info(&env);
        v.owner.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let message = payload::withdraw(&env, v.policy_nonce, &to, amount);
        guardian(&env, &mut v, &message, &pq_sig);
        transfer(&env, &v, &to, amount)?;
        WithdrawUnspent { to, amount }.publish(&env);
        Ok(())
    }

    pub fn get_vault_info(env: Env) -> VaultInfo {
        let mut v = info(&env);
        v.balance = token::Client::new(&env, &v.token).balance(&env.current_contract_address());
        v
    }

    pub fn get_agent(env: Env, agent_id: BytesN<32>) -> AgentPolicy {
        let mut p = agent(&env, &agent_id);
        rolling(&env, &agent_id, &mut p);
        p
    }

    pub fn is_receipt_settled(env: Env, agent_id: BytesN<32>, receipt_nonce: u64) -> bool {
        env.storage()
            .persistent()
            .has(&Key::Receipt(agent_id, receipt_nonce))
    }

    pub fn get_receipt(
        env: Env,
        agent_id: BytesN<32>,
        receipt_nonce: u64,
    ) -> Option<SettledReceipt> {
        env.storage()
            .persistent()
            .get(&Key::Receipt(agent_id, receipt_nonce))
    }
}
