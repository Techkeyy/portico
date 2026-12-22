//! Test world: the real Stellar Asset Contract for USDC and native XLM, mocks for
//! Circle and Reflector, and helpers that put accounts and trustlines in the ledger.
use super::mocks::*;
use crate::{Payment, Portico, PorticoClient, Status};
use soroban_sdk::{
    address_payload::AddressPayload,
    testutils::{Address as _, Ledger},
    token, xdr, Address, Bytes, BytesN, Env, TryIntoVal,
};

pub const START: u64 = 1_000_000;
/// 0.10 USD per XLM, 14 decimals
pub const PRICE: i128 = 10_000_000_000_000;
pub const XLM: i128 = 10_000_000;
pub const USDC: i128 = 10_000_000;
pub const TIP: i128 = 1_000_000;
pub const SENDER: [u8; 32] = [0xAA; 32];

pub struct H {
    pub e: Env,
    pub p: PorticoClient<'static>,
    pub me: Address,
    pub usdc: Address,
    pub xlm: Address,
    pub transmitter: MockTransmitterClient<'static>,
    pub messenger: MockMessengerClient<'static>,
    pub oracle: MockOracleClient<'static>,
    pub relayer: Address,
    issuer: xdr::AccountId,
    next: u32,
    nonce: u8,
}

pub fn account_id(a: &Address) -> xdr::AccountId {
    match a.to_payload() {
        Some(AddressPayload::AccountIdPublicKeyEd25519(b)) => xdr::AccountId(
            xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(b.to_array())),
        ),
        _ => panic!("not an account"),
    }
}

pub fn g(e: &Env, seed: u32) -> Address {
    let mut b = [7u8; 32];
    b[..4].copy_from_slice(&seed.to_be_bytes());
    Address::from_payload(
        e,
        AddressPayload::AccountIdPublicKeyEd25519(BytesN::from_array(e, &b)),
    )
}

pub fn raw(a: &Address) -> [u8; 32] {
    match a.to_payload().unwrap() {
        AddressPayload::AccountIdPublicKeyEd25519(b) | AddressPayload::ContractIdHash(b) => {
            b.to_array()
        }
    }
}

impl H {
    pub fn new() -> H {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().with_mut(|l| {
            l.timestamp = START;
            l.sequence_number = 100;
            l.min_persistent_entry_ttl = 1000;
            l.min_temp_entry_ttl = 100;
            l.max_entry_ttl = 6_000_000;
        });
        let admin = Address::generate(&e);
        let sac = e.register_stellar_asset_contract_v2(admin);
        let usdc = sac.address();
        let issuer = account_id(&sac.issuer().address());
        let transmitter_id = e.register(MockTransmitter, (usdc.clone(),));
        token::StellarAssetClient::new(&e, &usdc).set_admin(&transmitter_id);
        let messenger_id = e.register(MockMessenger, ());
        let oracle_id = e.register(MockOracle, ());
        let xlm = native(&e);
        let me = e.register(
            Portico,
            (
                transmitter_id.clone(),
                messenger_id.clone(),
                usdc.clone(),
                xlm.clone(),
                oracle_id.clone(),
                TIP,
            ),
        );
        let h = H {
            p: PorticoClient::new(&e, &me),
            transmitter: MockTransmitterClient::new(&e, &transmitter_id),
            messenger: MockMessengerClient::new(&e, &messenger_id),
            oracle: MockOracleClient::new(&e, &oracle_id),
            relayer: g(&e, u32::MAX),
            me,
            usdc,
            xlm,
            issuer,
            next: 1,
            nonce: 0,
            e,
        };
        h.oracle.set(&PRICE, &START);
        // The relayer is a real, funded account so tips have somewhere to land.
        h.create_account(&h.relayer.clone(), 100 * XLM);
        h.enforce();
        h
    }

    /// Back to real authorization checks: only what a call really signs passes.
    pub fn enforce(&self) {
        self.e.set_auths(&[]);
    }

    pub fn new_g(&mut self) -> Address {
        self.next += 1;
        g(&self.e, self.next)
    }

    pub fn create_account(&self, a: &Address, balance: i128) {
        let id = account_id(a);
        let key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
            account_id: id.clone(),
        });
        let entry = xdr::LedgerEntry {
            last_modified_ledger_seq: 0,
            data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
                account_id: id,
                balance: balance as i64,
                seq_num: xdr::SequenceNumber(0),
                num_sub_entries: 0,
                inflation_dest: None,
                flags: 0,
                home_domain: Default::default(),
                thresholds: xdr::Thresholds([1; 4]),
                signers: xdr::VecM::default(),
                ext: xdr::AccountEntryExt::V0,
            }),
            ext: xdr::LedgerEntryExt::V0,
        };
        self.e
            .host()
            .add_ledger_entry(&std::rc::Rc::new(key), &std::rc::Rc::new(entry), None)
            .unwrap();
    }

    pub fn trustline(&self, a: &Address, balance: i128) {
        let id = account_id(a);
        let asset = xdr::TrustLineAsset::CreditAlphanum4(xdr::AlphaNum4 {
            asset_code: xdr::AssetCode4([b'a', b'a', b'a', 0]),
            issuer: self.issuer.clone(),
        });
        let key = xdr::LedgerKey::Trustline(xdr::LedgerKeyTrustLine {
            account_id: id.clone(),
            asset: asset.clone(),
        });
        let entry = xdr::LedgerEntry {
            last_modified_ledger_seq: 0,
            data: xdr::LedgerEntryData::Trustline(xdr::TrustLineEntry {
                account_id: id,
                asset,
                balance: balance as i64,
                limit: i64::MAX,
                flags: 1,
                ext: xdr::TrustLineEntryExt::V0,
            }),
            ext: xdr::LedgerEntryExt::V0,
        };
        self.e
            .host()
            .add_ledger_entry(&std::rc::Rc::new(key), &std::rc::Rc::new(entry), None)
            .unwrap();
    }

    /// Put XLM in Portico's float, taken from a throwaway funded account.
    pub fn fund_float(&mut self, amount: i128) {
        let donor = self.new_g();
        self.create_account(&donor, amount + 10 * XLM);
        self.e.mock_all_auths();
        token::TokenClient::new(&self.e, &self.xlm).transfer(&donor, &self.me, &amount);
        self.enforce();
    }

    pub fn usdc_of(&self, a: &Address) -> i128 {
        // An account without a trustline holds none.
        token::TokenClient::new(&self.e, &self.usdc)
            .try_balance(a)
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or(0)
    }

    pub fn xlm_of(&self, a: &Address) -> i128 {
        token::TokenClient::new(&self.e, &self.xlm).balance(a)
    }

    pub fn exists(&self, a: &Address) -> bool {
        a.exists()
    }

    pub fn mint(&self, to: &Address, amount: i128) {
        self.e.mock_all_auths();
        self.transmitter.mint(to, &amount);
        self.enforce();
    }

    pub fn advance(&self, secs: u64) {
        self.e.ledger().with_mut(|l| l.timestamp += secs);
    }

    pub fn now(&self) -> u64 {
        self.e.ledger().timestamp()
    }

    /// Everything Portico should be able to pay out.
    pub fn owed(&self, ids: &[BytesN<32>]) -> i128 {
        let mut sum = self.p.stats().till;
        for id in ids {
            let pay: Payment = self.p.payment(id).unwrap();
            if pay.status == Status::Waiting {
                sum += pay.amount;
            }
        }
        sum
    }

    pub fn check_invariant(&self, ids: &[BytesN<32>]) {
        let bal = self.usdc_of(&self.me);
        let owed = self.owed(ids);
        assert!(
            bal >= owed,
            "invariant broken: balance {} < owed {}",
            bal,
            owed
        );
    }

    // ---- operations that need a signature enable auth only for the call ----

    pub fn send(
        &self,
        from: &Address,
        to: &Address,
        amount: i128,
        max_charge: i128,
        window: u32,
    ) -> BytesN<32> {
        self.e.mock_all_auths();
        let id = self
            .p
            .send(from, to, &amount, &max_charge, &window, &self.relayer);
        self.enforce();
        id
    }

    pub fn claim(&self, id: &BytesN<32>) -> i128 {
        self.e.mock_all_auths();
        let r = self.p.claim(id);
        self.enforce();
        r
    }

    pub fn refill(&self, from: &Address, xlm: i128) -> i128 {
        self.e.mock_all_auths();
        let r = self.p.refill(from, &xlm);
        self.enforce();
        r
    }

    /// Land a fresh message paying `to`; the id is the nonce.
    pub fn land_to(
        &mut self,
        to: &Address,
        amount6: u128,
        max_charge: u64,
        window: u32,
    ) -> BytesN<32> {
        let kind = if crate::message::is_account(to) { 0 } else { 1 };
        let hook = hook(kind, raw(to), [0; 32], max_charge, window);
        self.land_hook(amount6, hook)
    }

    pub fn land_hook(&mut self, amount6: u128, hook: std::vec::Vec<u8>) -> BytesN<32> {
        self.nonce += 1;
        let msg = Msg {
            nonce: self.nonce,
            domain: 6,
            sender: SENDER,
            amount6,
            hook,
        };
        let bytes = msg.build(self);
        self.land(&bytes)
    }

    pub fn land(&self, msg: &Bytes) -> BytesN<32> {
        self.p.land(msg, &Bytes::new(&self.e), &self.relayer)
    }
}

pub fn native(e: &Env) -> Address {
    let create = xdr::HostFunction::CreateContract(xdr::CreateContractArgs {
        contract_id_preimage: xdr::ContractIdPreimage::Asset(xdr::Asset::Native),
        executable: xdr::ContractExecutable::StellarAsset,
    });
    let v = e.host().invoke_function(create).unwrap();
    v.try_into_val(e).unwrap()
}

/// 109 bytes of hook data. `kind` 0 = account, 1 = contract.
pub fn hook(
    kind: u8,
    recipient: [u8; 32],
    refund: [u8; 32],
    max_charge: u64,
    window: u32,
) -> std::vec::Vec<u8> {
    let mut h = std::vec![0u8; 24];
    h.extend_from_slice(&1u32.to_be_bytes());
    h.extend_from_slice(&77u32.to_be_bytes());
    h.push(kind);
    h.extend_from_slice(&recipient);
    h.extend_from_slice(&refund);
    h.extend_from_slice(&max_charge.to_be_bytes());
    h.extend_from_slice(&window.to_be_bytes());
    assert_eq!(h.len(), 109);
    h
}

pub struct Msg {
    pub nonce: u8,
    pub domain: u32,
    pub sender: [u8; 32],
    /// USDC in CCTP's 6 decimals
    pub amount6: u128,
    pub hook: std::vec::Vec<u8>,
}

impl Msg {
    pub fn build(&self, h: &H) -> Bytes {
        let mut m = std::vec::Vec::new();
        m.extend_from_slice(&1u32.to_be_bytes()); // version
        m.extend_from_slice(&self.domain.to_be_bytes()); // source domain
        m.extend_from_slice(&7u32.to_be_bytes()); // destination domain
        m.extend_from_slice(&[self.nonce; 32]); // nonce
        m.extend_from_slice(&[9u8; 32]); // sender (remote messenger)
        m.extend_from_slice(&raw(&h.messenger.address)); // recipient
        m.extend_from_slice(&[0u8; 32]); // destination caller
        m.extend_from_slice(&1000u32.to_be_bytes());
        m.extend_from_slice(&1000u32.to_be_bytes());
        assert_eq!(m.len(), 148);
        m.extend_from_slice(&1u32.to_be_bytes()); // burn message version
        m.extend_from_slice(&[8u8; 32]); // burn token
        m.extend_from_slice(&raw(&h.me)); // mint recipient
        let mut amount = [0u8; 32];
        amount[16..].copy_from_slice(&self.amount6.to_be_bytes());
        m.extend_from_slice(&amount);
        m.extend_from_slice(&self.sender); // message sender
        m.extend_from_slice(&[0u8; 32]); // max fee
        m.extend_from_slice(&[0u8; 32]); // fee executed
        m.extend_from_slice(&[0u8; 32]); // expiration
        assert_eq!(m.len(), 148 + 228);
        m.extend_from_slice(&self.hook);
        Bytes::from_slice(&h.e, &m)
    }
}

/// The error a failed call returned, if it was one of ours.
pub fn is_err<T, C>(
    r: Result<Result<T, C>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
    want: crate::Error,
) -> bool {
    matches!(r, Err(Ok(got)) if got == soroban_sdk::Error::from_contract_error(want as u32))
}

pub fn assert_err<T: std::fmt::Debug, C: std::fmt::Debug>(
    r: Result<Result<T, C>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
    want: crate::Error,
) {
    match r {
        Err(Ok(got)) if got == soroban_sdk::Error::from_contract_error(want as u32) => {}
        other => panic!("expected {:?}, got {:?}", want, other),
    }
}
