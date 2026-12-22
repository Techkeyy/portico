//! Offsets follow Circle's CCTP v2 message and burn message layout.
use crate::types::Error;
use soroban_sdk::{address_payload::AddressPayload, panic_with_error, Address, Bytes, BytesN, Env};

const SOURCE_DOMAIN: u32 = 4;
const NONCE: u32 = 12;
const RECIPIENT: u32 = 76;
const BODY: u32 = 148;
// Burn message fields, relative to the message body.
const MINT_RECIPIENT: u32 = BODY + 36;
const MESSAGE_SENDER: u32 = BODY + 100;
const HOOK: u32 = BODY + 228;

const HOOK_LEN: u32 = 109;
const HOOK_VERSION: u32 = 1;
const HOOK_INNER_LEN: u32 = 77;

pub struct Hook {
    pub to: Address,
    pub refund_to: BytesN<32>,
    pub max_charge: i128,
    pub window: u32,
}

pub struct Landing {
    pub source_domain: u32,
    pub nonce: BytesN<32>,
    pub sender: BytesN<32>,
    /// None when the hook data is malformed
    pub hook: Option<Hook>,
}

fn u32_at(b: &Bytes, at: u32) -> u32 {
    let mut a = [0u8; 4];
    b.slice(at..at + 4).copy_into_slice(&mut a);
    u32::from_be_bytes(a)
}

fn u64_at(b: &Bytes, at: u32) -> u64 {
    let mut a = [0u8; 8];
    b.slice(at..at + 8).copy_into_slice(&mut a);
    u64::from_be_bytes(a)
}

fn b32_at(e: &Env, b: &Bytes, at: u32) -> BytesN<32> {
    let mut a = [0u8; 32];
    b.slice(at..at + 32).copy_into_slice(&mut a);
    BytesN::from_array(e, &a)
}

/// The 32 raw bytes CCTP uses for a Stellar contract.
pub fn contract_bytes(e: &Env, a: &Address) -> BytesN<32> {
    match a.to_payload() {
        Some(AddressPayload::ContractIdHash(h)) => h,
        _ => BytesN::from_array(e, &[0; 32]),
    }
}

pub fn is_account(a: &Address) -> bool {
    matches!(
        a.to_payload(),
        Some(AddressPayload::AccountIdPublicKeyEd25519(_))
    )
}

pub fn is_zero(b: &BytesN<32>) -> bool {
    b.to_array() == [0u8; 32]
}

/// Checks the message is a burn message for this messenger that mints to `me`.
pub fn parse(e: &Env, message: &Bytes, messenger: &Address, me: &Address) -> Landing {
    if message.len() < HOOK
        || b32_at(e, message, RECIPIENT) != contract_bytes(e, messenger)
        || b32_at(e, message, MINT_RECIPIENT) != contract_bytes(e, me)
    {
        panic_with_error!(e, Error::BadMessage);
    }
    Landing {
        source_domain: u32_at(message, SOURCE_DOMAIN),
        nonce: b32_at(e, message, NONCE),
        sender: b32_at(e, message, MESSAGE_SENDER),
        hook: parse_hook(e, &message.slice(HOOK..)),
    }
}

fn parse_hook(e: &Env, h: &Bytes) -> Option<Hook> {
    if h.len() != HOOK_LEN || u32_at(h, 24) != HOOK_VERSION || u32_at(h, 28) != HOOK_INNER_LEN {
        return None;
    }
    let raw = b32_at(e, h, 33);
    let payload = match h.get(32)? {
        0 => AddressPayload::AccountIdPublicKeyEd25519(raw),
        1 => AddressPayload::ContractIdHash(raw),
        _ => return None,
    };
    Some(Hook {
        to: Address::from_payload(e, payload),
        refund_to: b32_at(e, h, 65),
        max_charge: u64_at(h, 97) as i128,
        window: u32_at(h, 105),
    })
}
