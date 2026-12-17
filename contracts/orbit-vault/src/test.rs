extern crate std;
use super::*;
use fips204::{
    ml_dsa_44,
    traits::{SerDes, Signer as PqSigner},
};
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use rand_core::OsRng;
use sha2::{Digest, Sha256};
use soroban_sdk::testutils::{Address as _, Ledger};

const X: i128 = 10_000_000;
struct Fixture {
    e: Env,
    owner: Address,
    merchant: Address,
    vault: Address,
    token: Address,
    id: BytesN<32>,
    pq: ml_dsa_44::PrivateKey,
    session: SigningKey,
}

impl Fixture {
    fn new() -> Self {
        let e = Env::default();
        e.ledger().set_sequence_number(100);
        e.mock_all_auths();
        let owner = Address::generate(&e);
        let merchant = Address::generate(&e);
        let token = e
            .register_stellar_asset_contract_v2(owner.clone())
            .address();
        token::StellarAssetClient::new(&e, &token).mint(&owner, &(100 * X));
        let vault = e.register(OrbitVault, (owner.clone(),));
        let (pk, pq) = ml_dsa_44::try_keygen().unwrap();
        let f = Self {
            owner,
            merchant,
            token,
            vault,
            pq,
            session: SigningKey::random(&mut OsRng),
            id: BytesN::from_array(&e, &Sha256::digest(b"agent-alpha").into()),
            e,
        };
        f.c().init(
            &f.owner,
            &f.token,
            &BytesN::from_array(&f.e, &pk.into_bytes()),
        );
        f.c().deposit(&f.owner, &(50 * X));
        f
    }
    fn c(&self) -> OrbitVaultClient<'_> {
        OrbitVaultClient::new(&self.e, &self.vault)
    }
    fn policy(&self) -> AgentPolicy {
        let pk = self.session.verifying_key().to_encoded_point(false);
        AgentPolicy {
            label: String::from_str(&self.e, "agent-alpha"),
            agent_pk: BytesN::from_array(&self.e, pk.as_bytes().try_into().unwrap()),
            max_per_tx: 5 * X,
            max_per_window: 12 * X,
            window_ledgers: 120,
            allowed_merchant: self.merchant.clone(),
            frozen: false,
            window_spent: 0,
            total_settled: 0,
        }
    }
    fn bytes(&self, build: impl FnOnce() -> Bytes) -> std::vec::Vec<u8> {
        self.e.as_contract(&self.vault, build).iter().collect()
    }
    fn sign(&self, build: impl FnOnce() -> Bytes) -> BytesN<2420> {
        BytesN::from_array(
            &self.e,
            &self
                .pq
                .try_sign(&self.bytes(build), b"orbit-vault-v1")
                .unwrap(),
        )
    }
    fn register(&self) {
        let p = self.policy();
        let sig = self.sign(|| payload::register(&self.e, 0, &self.id, &p));
        self.c().register_agent(
            &self.id,
            &p.label,
            &p.agent_pk,
            &p.max_per_tx,
            &p.max_per_window,
            &p.window_ledgers,
            &self.merchant,
            &sig,
        );
    }
    fn freeze(&self) {
        let sig = self.sign(|| payload::freeze(&self.e, 1, &self.id));
        self.e.mock_auths(&[]);
        self.c().freeze_agent(&self.id, &sig);
        assert!(self.e.auths().is_empty());
        self.e.mock_all_auths();
    }
    fn hash(&self) -> BytesN<32> {
        BytesN::from_array(&self.e, &Sha256::digest(b"/v1/market-oracle").into())
    }
    fn payment(&self, to: &Address, amount: i128, nonce: u64, deadline: u32) -> BytesN<64> {
        let b = self.bytes(|| {
            payload::settle(&self.e, &self.id, to, amount, &self.hash(), nonce, deadline)
        });
        let s: Signature = self.session.sign_prehash(&Sha256::digest(b)).unwrap();
        BytesN::from_array(&self.e, &s.normalize_s().unwrap_or(s).to_bytes().into())
    }
    fn pay(
        &self,
        to: &Address,
        amount: i128,
        nonce: u64,
        deadline: u32,
    ) -> Result<BytesN<32>, Error> {
        let sig = self.payment(to, amount, nonce, deadline);
        self.c()
            .try_settle_x402(&self.id, to, &amount, &self.hash(), &nonce, &deadline, &sig)
            .map(|r| r.unwrap())
            .map_err(|e| e.unwrap())
    }
    fn settle(&self, amount: i128, nonce: u64) -> Result<BytesN<32>, Error> {
        self.pay(&self.merchant, amount, nonce, 1000)
    }
}

#[test]
fn lifecycle() {
    let f = Fixture::new();
    let t = token::Client::new(&f.e, &f.token);
    assert_eq!(t.balance(&f.vault), 50 * X);
    f.register();
    assert!(f.c().get_receipt(&f.id, &1).is_none());
    let id = f.pay(&f.merchant, 15 * X / 10, 1, 100).unwrap();
    assert!(f.c().is_receipt_settled(&f.id, &1));
    let r = f.c().get_receipt(&f.id, &1).unwrap();
    assert_eq!(r.receipt_id, id);
    assert_eq!(r.settled_ledger, 100);
    f.settle(25 * X / 10, 2).unwrap();
    assert_eq!(t.balance(&f.merchant), 4 * X);
    assert_eq!(f.c().get_vault_info().balance, 46 * X);
    f.freeze();
    let sig = f.sign(|| payload::withdraw(&f.e, 2, &f.owner, 46 * X));
    f.c().withdraw_unspent(&f.owner, &(46 * X), &sig);
    assert_eq!(t.balance(&f.owner), 96 * X);
    let v = f.c().get_vault_info();
    assert_eq!(
        (
            v.balance,
            v.total_settled,
            v.policy_nonce,
            v.active_agents,
            v.frozen_agents
        ),
        (0, 4 * X, 3, 0, 1)
    );
}

#[test]
#[should_panic(expected = "Crypto")]
fn tampered_guardian() {
    let f = Fixture::new();
    f.register();
    let mut sig = f.sign(|| payload::freeze(&f.e, 1, &f.id));
    sig.set(0, sig.get(0).unwrap() ^ 1);
    f.c().freeze_agent(&f.id, &sig);
}

#[test]
#[should_panic(expected = "Crypto")]
fn replay_policy_nonce() {
    let f = Fixture::new();
    let sig = f.sign(|| payload::withdraw(&f.e, 0, &f.owner, X));
    f.c().withdraw_unspent(&f.owner, &X, &sig);
    f.c().withdraw_unspent(&f.owner, &X, &sig);
}

#[test]
fn per_tx_cap() {
    let f = Fixture::new();
    f.register();
    assert_eq!(f.settle(5 * X + 1, 1), Err(Error::PerTxCapExceeded));
    assert!(!f.c().is_receipt_settled(&f.id, &1));
}

#[test]
fn sliding_window_ages_each_bucket() {
    let f = Fixture::new();
    f.register();
    f.settle(5 * X, 1).unwrap();
    f.e.ledger().set_sequence_number(210);
    f.settle(5 * X, 2).unwrap();
    f.settle(2 * X, 3).unwrap();
    f.e.ledger().set_sequence_number(219);
    assert_eq!(f.settle(X, 4), Err(Error::WindowCapExceeded));
    f.e.ledger().set_sequence_number(220);
    assert_eq!(f.c().get_agent(&f.id).window_spent, 7 * X);
    f.settle(5 * X, 4).unwrap();
    assert_eq!(f.settle(1, 5), Err(Error::WindowCapExceeded));
    f.e.ledger().set_sequence_number(341);
    assert_eq!(f.c().get_agent(&f.id).window_spent, 0);
    f.settle(X, 5).unwrap();
}

#[test]
fn receipt_replay() {
    let f = Fixture::new();
    f.register();
    f.settle(X, 1).unwrap();
    assert_eq!(f.settle(2 * X, 1), Err(Error::ReceiptReplayed));
}

#[test]
fn merchant_allowlist() {
    let f = Fixture::new();
    f.register();
    assert_eq!(f.pay(&f.owner, X, 1, 110), Err(Error::UnauthorizedMerchant));
}

#[test]
fn expired_quote() {
    let f = Fixture::new();
    f.register();
    assert_eq!(f.pay(&f.merchant, X, 1, 99), Err(Error::QuoteExpired));
}

#[test]
fn frozen_even_with_fresh_signature() {
    let f = Fixture::new();
    f.register();
    f.freeze();
    assert_eq!(f.settle(X, 99), Err(Error::AgentFrozen));
}

#[test]
#[should_panic(expected = "Crypto")]
fn tampered_session() {
    let f = Fixture::new();
    f.register();
    let mut sig = f.payment(&f.merchant, X, 1, 110);
    sig.set(3, sig.get(3).unwrap() ^ 1);
    f.c()
        .settle_x402(&f.id, &f.merchant, &X, &f.hash(), &1, &110, &sig);
}

#[test]
fn failed_withdraw_rolls_back_nonce() {
    let f = Fixture::new();
    let sig = f.sign(|| payload::withdraw(&f.e, 0, &f.owner, 51 * X));
    assert_eq!(
        f.c().try_withdraw_unspent(&f.owner, &(51 * X), &sig),
        Err(Ok(Error::InsufficientVaultBalance))
    );
    assert_eq!(f.c().get_vault_info().policy_nonce, 0);
    assert_eq!(
        f.c().try_deposit(&f.owner, &0),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
fn withdraw_wire_vector_matches_typescript() {
    let e = Env::default();
    let contract = Address::from_str(
        &e,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    let to = Address::from_str(
        &e,
        "GDJHX7JY2SX6UJG2GNJ3BEPDKTWUXLITIVOUTK7J5D24IOLK34MNVLTQ",
    );
    e.register_at(&contract, OrbitVault, (to.clone(),));
    let b: std::vec::Vec<u8> = e.as_contract(&contract, || {
        payload::withdraw(&e, 0x0123456789abcdef, &to, -2)
            .iter()
            .collect()
    });
    assert_eq!(
        std::format!("{:x}", Sha256::digest(b)),
        "eb1b3a7e35e92c487bd86a85405ec13b553c252e9e3dcd1279052ee5c3ba820d"
    );
}

#[test]
fn init_is_bound_to_the_constructor_owner() {
    let e = Env::default();
    e.mock_all_auths();
    let intended = Address::generate(&e);
    let other = Address::generate(&e);
    let token = e
        .register_stellar_asset_contract_v2(intended.clone())
        .address();
    let id = e.register(OrbitVault, (intended.clone(),));
    let c = OrbitVaultClient::new(&e, &id);
    let pk = BytesN::from_array(&e, &ml_dsa_44::try_keygen().unwrap().0.into_bytes());
    assert_eq!(
        c.try_init(&other, &token, &pk),
        Err(Ok(Error::InvalidPolicy))
    );
    c.init(&intended, &token, &pk);
    assert_eq!(
        c.try_init(&intended, &token, &pk),
        Err(Ok(Error::AlreadyInitialized))
    );
}
