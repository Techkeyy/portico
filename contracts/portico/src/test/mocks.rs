//! Small stand-ins for Circle's contracts and for Reflector.
use crate::pricing::{Asset, PriceData};
use soroban_sdk::{
    address_payload::AddressPayload, contract, contractimpl, contracttype, token, Address, Bytes,
    BytesN, Env, Vec,
};

#[contracttype]
enum TKey {
    Usdc,
    Used(BytesN<32>),
}

/// Mints like Circle's transmitter plus messenger: reads the burn message and mints the
/// amount (6 decimals in the message, 7 on Stellar) to the mint recipient. The nonce can be
/// used once, like the real one.
#[contract]
pub struct MockTransmitter;

#[contractimpl]
impl MockTransmitter {
    pub fn __constructor(e: Env, usdc: Address) {
        e.storage().instance().set(&TKey::Usdc, &usdc);
    }

    pub fn receive_message(e: Env, caller: Address, message: Bytes, _attestation: Bytes) -> bool {
        caller.require_auth();
        let mut n = [0u8; 32];
        message.slice(12..44).copy_into_slice(&mut n);
        let nonce = BytesN::from_array(&e, &n);
        if e.storage().persistent().has(&TKey::Used(nonce.clone())) {
            panic!("nonce used");
        }
        e.storage().persistent().set(&TKey::Used(nonce), &true);
        let mut m = [0u8; 32];
        message.slice(184..216).copy_into_slice(&mut m);
        let to = Address::from_payload(
            &e,
            AddressPayload::ContractIdHash(BytesN::from_array(&e, &m)),
        );
        let mut a = [0u8; 16];
        message.slice(148 + 68 + 16..148 + 100).copy_into_slice(&mut a);
        let amount = u128::from_be_bytes(a) as i128 * 10;
        let usdc: Address = e.storage().instance().get(&TKey::Usdc).unwrap();
        token::StellarAssetClient::new(&e, &usdc).mint(&to, &amount);
        true
    }

    /// Test helper: give any address some USDC (this contract is the token admin).
    pub fn mint(e: Env, to: Address, amount: i128) {
        let usdc: Address = e.storage().instance().get(&TKey::Usdc).unwrap();
        token::StellarAssetClient::new(&e, &usdc).mint(&to, &amount);
    }
}

#[contracttype]
enum MKey {
    Fee,
    Calls,
    Fail,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Burn {
    pub caller: Address,
    pub canonical_amount: i128,
    pub domain: u32,
    pub mint_recipient: BytesN<32>,
    pub destination_caller: BytesN<32>,
    pub max_fee: i128,
    pub finality: u32,
}

/// Burns like Circle's messenger: pulls the USDC with transfer_from (so Portico must have
/// approved it), burns it, and drops anything below 6 decimals.
#[contract]
pub struct MockMessenger;

#[contractimpl]
impl MockMessenger {
    pub fn set_min_fee_amount(e: Env, fee: i128) {
        e.storage().instance().set(&MKey::Fee, &fee);
    }

    pub fn set_fail(e: Env, fail: bool) {
        e.storage().instance().set(&MKey::Fail, &fail);
    }

    pub fn burns(e: Env) -> Vec<Burn> {
        e.storage().instance().get(&MKey::Calls).unwrap_or(Vec::new(&e))
    }

    pub fn get_min_fee_amount(e: Env, _burn_token: Address, _amount: i128) -> i128 {
        e.storage().instance().get(&MKey::Fee).unwrap_or(0)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn deposit_for_burn(
        e: Env,
        caller: Address,
        amount: i128,
        destination_domain: u32,
        mint_recipient: BytesN<32>,
        burn_token: Address,
        destination_caller: BytesN<32>,
        max_fee: i128,
        min_finality_threshold: u32,
    ) {
        caller.require_auth();
        if e.storage().instance().get(&MKey::Fail).unwrap_or(false) {
            panic!("messenger down");
        }
        let local = amount - amount % 10;
        let me = e.current_contract_address();
        let t = token::TokenClient::new(&e, &burn_token);
        t.transfer_from(&me, &caller, &me, &local);
        t.burn(&me, &local);
        let mut calls = Self::burns(e.clone());
        calls.push_back(Burn {
            caller,
            canonical_amount: local / 10,
            domain: destination_domain,
            mint_recipient,
            destination_caller,
            max_fee,
            finality: min_finality_threshold,
        });
        e.storage().instance().set(&MKey::Calls, &calls);
    }
}

#[contracttype]
enum OKey {
    Price,
    Broken,
}

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set(e: Env, price: i128, timestamp: u64) {
        e.storage().instance().set(&OKey::Price, &PriceData { price, timestamp });
    }

    pub fn clear(e: Env) {
        e.storage().instance().remove(&OKey::Price);
    }

    pub fn set_broken(e: Env, broken: bool) {
        e.storage().instance().set(&OKey::Broken, &broken);
    }

    pub fn lastprice(e: Env, _asset: Asset) -> Option<PriceData> {
        if e.storage().instance().get(&OKey::Broken).unwrap_or(false) {
            panic!("oracle down");
        }
        e.storage().instance().get(&OKey::Price)
    }
}
