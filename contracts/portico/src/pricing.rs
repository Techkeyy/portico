use crate::types::Key;
use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol};

pub const TARGET_XLM: i128 = 2_0000000;
pub const TIP_XLM: i128 = 1000000;
pub const MARKUP_BPS: i128 = 10500;
pub const MAX_PRICE_AGE: u64 = 1800;

const ORACLE_DECIMALS: i128 = 100_000_000_000_000;

#[contracttype]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

/// XLM price in USD with 14 decimals. A failing oracle counts as no price,
/// so price trouble can never block a landing.
pub fn last(e: &Env) -> Option<PriceData> {
    let oracle: Address = e.storage().instance().get(&Key::Oracle).unwrap();
    OracleClient::new(e, &oracle)
        .try_lastprice(&Asset::Other(Symbol::new(e, "XLM")))
        .ok()?
        .ok()?
}

pub fn usable(e: &Env, p: &PriceData) -> bool {
    let now = e.ledger().timestamp();
    p.price > 0 && p.timestamp <= now && now - p.timestamp <= MAX_PRICE_AGE
}

pub fn fresh(e: &Env) -> Option<i128> {
    last(e).filter(|p| usable(e, p)).map(|p| p.price)
}

/// USDC (7 decimals) worth `xlm` (7 decimals) at the marked-up price.
/// None on overflow, which callers treat like a missing price.
pub fn usdc_for_xlm(xlm: i128, price: i128, round_up: bool) -> Option<i128> {
    let num = xlm.checked_mul(price)?.checked_mul(MARKUP_BPS)?;
    let den = 10_000 * ORACLE_DECIMALS;
    if round_up {
        Some(num.checked_add(den - 1)? / den)
    } else {
        Some(num / den)
    }
}
