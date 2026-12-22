#![no_std]
//! Portico: USDC from CCTP (or from Stellar) lands here, the recipient's account
//! is set up out of the payment, and the money waits for one signature or goes back.

mod message;
mod pricing;
mod types;
#[cfg(test)]
extern crate std;
#[cfg(test)]
mod test;

pub use types::*;

use message::{is_account, is_zero};
use soroban_sdk::{
    contract, contractclient, contractimpl, panic_with_error, token, Address, Bytes, BytesN, Env,
};

const DEFAULT_WINDOW: u32 = 7 * 86400;
const MIN_WINDOW: u32 = 600;
const MAX_WINDOW: u32 = 30 * 86400;
// CCTP "standard" finality, the cheapest way back.
const REFUND_FINALITY: u32 = 2000;
// Ledgers close about every 5 s; assuming 4 keeps storage ahead of the deadline.
const MIN_LEDGER_SECS: u64 = 4;

#[contractclient(name = "TransmitterClient")]
pub trait Transmitter {
    fn receive_message(e: Env, caller: Address, message: Bytes, attestation: Bytes) -> bool;
}

#[contractclient(name = "MessengerClient")]
pub trait Messenger {
    fn deposit_for_burn(
        e: Env,
        caller: Address,
        amount: i128,
        destination_domain: u32,
        mint_recipient: BytesN<32>,
        burn_token: Address,
        destination_caller: BytesN<32>,
        max_fee: i128,
        min_finality_threshold: u32,
    );
    fn get_min_fee_amount(e: Env, burn_token: Address, amount: i128) -> i128;
}

fn addr(e: &Env, k: Key) -> Address {
    e.storage().instance().get(&k).unwrap()
}

fn usdc(e: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(e, &addr(e, Key::Usdc))
}

fn xlm(e: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(e, &addr(e, Key::Xlm))
}

/// XLM that repays whoever submits a landing. Set once at deployment, because
/// storage prices differ between networks.
fn tip(e: &Env) -> i128 {
    e.storage().instance().get(&Key::Tip).unwrap()
}

fn till(e: &Env) -> i128 {
    e.storage().instance().get(&Key::Till).unwrap_or(0)
}

fn set_till(e: &Env, v: i128) {
    e.storage().instance().set(&Key::Till, &v);
}

fn load(e: &Env, id: &BytesN<32>) -> Payment {
    match e.storage().persistent().get(&Key::Payment(id.clone())) {
        Some(p) => p,
        None => panic_with_error!(e, Error::NoPayment),
    }
}

fn save(e: &Env, id: &BytesN<32>, p: &Payment) {
    e.storage().persistent().set(&Key::Payment(id.clone()), p);
}

/// Save a new payment and prepay its storage until a day past the deadline.
/// The submitter pays this rent, so it buys no more than the payment needs.
/// An entry that outlives it is archived, not lost: the next call restores it.
fn save_new(e: &Env, id: &BytesN<32>, p: &Payment) {
    save(e, id, p);
    let secs = p.deadline - e.ledger().timestamp() + 86400;
    let ledgers = (secs / MIN_LEDGER_SECS) as u32;
    let ttl = ledgers.min(e.storage().max_ttl());
    e.storage()
        .persistent()
        .extend_ttl(&Key::Payment(id.clone()), ttl, ttl);
}

fn waiting(e: &Env, id: &BytesN<32>) -> Payment {
    let p = load(e, id);
    if p.status != Status::Waiting {
        panic_with_error!(e, Error::NotWaiting);
    }
    p
}

fn window_secs(w: u32) -> u64 {
    if w == 0 {
        DEFAULT_WINDOW as u64
    } else {
        w.clamp(MIN_WINDOW, MAX_WINDOW) as u64
    }
}

/// True if a transfer succeeded; a failure rolls back and is not an error here.
fn sent(
    r: Result<
        Result<(), soroban_sdk::ConversionError>,
        Result<soroban_sdk::Error, soroban_sdk::InvokeError>,
    >,
) -> bool {
    matches!(r, Ok(Ok(())))
}

/// Pay the recipient if they can hold USDC, else try to set the account up.
/// Returns whether anything was done.
fn settle(e: &Env, id: &BytesN<32>, p: &mut Payment, relayer: &Address) -> bool {
    let me = e.current_contract_address();
    let to = p.to.clone().unwrap();
    if sent(usdc(e).try_transfer(&me, &to, &p.amount)) {
        p.status = Status::Delivered;
        Delivered {
            id: id.clone(),
            recipient: to,
            amount: p.amount,
        }
        .publish(e);
        true
    } else {
        set_up(e, id, p, relayer)
    }
}

/// Fund a new or low account out of the payment. Once per payment, G recipients only.
/// Returns whether anything was done.
fn set_up(e: &Env, id: &BytesN<32>, p: &mut Payment, relayer: &Address) -> bool {
    let to = p.to.clone().unwrap();
    if p.charge > 0 || !is_account(&to) {
        return false;
    }
    let me = e.current_contract_address();
    let native = xlm(e);
    let have = if to.exists() { native.balance(&to) } else { 0 };
    let need = pricing::TARGET_XLM - have;
    if need <= 0 {
        return false;
    }
    let tip = tip(e);
    let cost = need + tip;
    let Some(price) = pricing::fresh(e) else {
        return false;
    };
    let Some(charge) = pricing::usdc_for_xlm(cost, price, true) else {
        return false;
    };
    if native.balance(&me) < cost || charge > p.max_charge || charge >= p.amount {
        return false;
    }
    // Sending to a missing account creates it.
    if !sent(native.try_transfer(&me, &to, &need)) {
        return false;
    }
    // If the tip fails it stays in the float.
    let _ = native.try_transfer(&me, relayer, &tip);
    p.amount -= charge;
    p.charge = charge;
    set_till(e, till(e) + charge);
    SetUp {
        id: id.clone(),
        recipient: to,
        need_xlm: need,
        charge,
    }
    .publish(e);
    true
}

/// Pay out a waiting payment; fails if the recipient still cannot hold USDC.
fn pay_out(e: &Env, id: &BytesN<32>) -> i128 {
    let mut p = waiting(e, id);
    let Some(to) = p.to.clone() else {
        panic_with_error!(e, Error::NoRecipient)
    };
    p.status = Status::Delivered;
    save(e, id, &p);
    usdc(e).transfer(&e.current_contract_address(), &to, &p.amount);
    Delivered {
        id: id.clone(),
        recipient: to,
        amount: p.amount,
    }
    .publish(e);
    p.amount
}

#[contract]
pub struct Portico;

#[contractimpl]
impl Portico {
    pub fn __constructor(
        e: Env,
        transmitter: Address,
        messenger: Address,
        usdc: Address,
        xlm: Address,
        oracle: Address,
        tip: i128,
    ) {
        if tip < 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        let s = e.storage().instance();
        s.set(&Key::Transmitter, &transmitter);
        s.set(&Key::Messenger, &messenger);
        s.set(&Key::Usdc, &usdc);
        s.set(&Key::Xlm, &xlm);
        s.set(&Key::Oracle, &oracle);
        s.set(&Key::Tip, &tip);
        s.set(&Key::Counter, &0u64);
        s.set(&Key::Till, &0i128);
        // The deployer prepays the contract itself; anyone can extend it later.
        let max = e.storage().max_ttl();
        s.extend_ttl(max, max);
    }

    /// Anyone submits a Circle message; the minted USDC becomes a payment.
    pub fn land(e: Env, message: Bytes, attestation: Bytes, relayer: Address) -> BytesN<32> {
        let me = e.current_contract_address();
        let landing = message::parse(&e, &message, &addr(&e, Key::Messenger), &me);
        let token = usdc(&e);
        let before = token.balance(&me);
        TransmitterClient::new(&e, &addr(&e, Key::Transmitter)).receive_message(
            &me,
            &message,
            &attestation,
        );
        let minted = token.balance(&me) - before;
        if minted <= 0 {
            panic_with_error!(&e, Error::NothingMinted);
        }

        let usdc_addr = addr(&e, Key::Usdc);
        let hook = landing.hook.filter(|h| h.to != me && h.to != usdc_addr);
        let now = e.ledger().timestamp();
        let (to, refund_to, max_charge, deadline) = match hook {
            Some(h) => {
                let refund = if is_zero(&h.refund_to) {
                    landing.sender
                } else {
                    h.refund_to
                };
                (
                    Some(h.to),
                    refund,
                    h.max_charge,
                    now + window_secs(h.window),
                )
            }
            // No usable recipient: refundable at once.
            None => (None, landing.sender, 0, now),
        };
        let id = landing.nonce;
        let mut p = Payment {
            to: to.clone(),
            amount: minted,
            charge: 0,
            max_charge,
            origin: Origin::Cctp(landing.source_domain, refund_to),
            deadline,
            status: Status::Waiting,
        };
        Landed {
            id: id.clone(),
            recipient: to.clone(),
            amount: minted,
        }
        .publish(&e);
        if to.is_some() {
            settle(&e, &id, &mut p, &relayer);
        }
        save_new(&e, &id, &p);
        id
    }

    /// Same as `land` for a sender already on Stellar.
    pub fn send(
        e: Env,
        from: Address,
        to: Address,
        amount: i128,
        max_charge: i128,
        window: u32,
        relayer: Address,
    ) -> BytesN<32> {
        from.require_auth();
        let me = e.current_contract_address();
        if amount <= 0 || max_charge < 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        if to == me || to == addr(&e, Key::Usdc) {
            panic_with_error!(&e, Error::BadRecipient);
        }
        usdc(&e).transfer(&from, &me, &amount);

        let n: u64 = e.storage().instance().get(&Key::Counter).unwrap();
        e.storage().instance().set(&Key::Counter, &(n + 1));
        let mut seed = Bytes::from_slice(&e, b"portico");
        seed.extend_from_array(&n.to_be_bytes());
        let id: BytesN<32> = e.crypto().sha256(&seed).to_bytes();

        let mut p = Payment {
            to: Some(to.clone()),
            amount,
            charge: 0,
            max_charge,
            origin: Origin::Stellar(from),
            deadline: e.ledger().timestamp() + window_secs(window),
            status: Status::Waiting,
        };
        Landed {
            id: id.clone(),
            recipient: Some(to),
            amount,
        }
        .publish(&e);
        settle(&e, &id, &mut p, &relayer);
        save_new(&e, &id, &p);
        id
    }

    /// Try again what the landing could not do: pay the recipient in full if they can
    /// hold USDC by now, else set the account up. Not after the deadline, when the
    /// money belongs to the sender.
    pub fn activate(e: Env, id: BytesN<32>, relayer: Address) {
        let mut p = waiting(&e, &id);
        if e.ledger().timestamp() >= p.deadline {
            panic_with_error!(&e, Error::TooLate);
        }
        if p.to.is_none() || !settle(&e, &id, &mut p, &relayer) {
            panic_with_error!(&e, Error::NothingDone);
        }
        save(&e, &id, &p);
    }

    /// The recipient's single signature: open the trustline and take the USDC.
    pub fn claim(e: Env, id: BytesN<32>) -> i128 {
        let p = waiting(&e, &id);
        let Some(to) = p.to else {
            panic_with_error!(&e, Error::NoRecipient)
        };
        to.require_auth();
        token::StellarAssetClient::new(&e, &addr(&e, Key::Usdc)).trust(&to);
        pay_out(&e, &id)
    }

    /// Anyone, once the recipient can hold USDC. Only ever pays the recipient.
    pub fn deliver(e: Env, id: BytesN<32>) -> i128 {
        pay_out(&e, &id)
    }

    /// Send a waiting payment back after its deadline (at once if it has no recipient).
    pub fn refund(e: Env, id: BytesN<32>) {
        let mut p = waiting(&e, &id);
        if p.to.is_some() && e.ledger().timestamp() < p.deadline {
            panic_with_error!(&e, Error::TooEarly);
        }
        p.status = Status::Refunded;
        save(&e, &id, &p);
        let me = e.current_contract_address();
        let token = usdc(&e);
        match p.origin {
            Origin::Stellar(from) => token.transfer(&me, &from, &p.amount),
            Origin::Cctp(domain, refund_to) => {
                let before = token.balance(&me);
                let usdc_addr = addr(&e, Key::Usdc);
                let messenger = addr(&e, Key::Messenger);
                let client = MessengerClient::new(&e, &messenger);
                // The messenger pulls the USDC with transfer_from.
                token.approve(&me, &messenger, &p.amount, &e.ledger().sequence());
                let max_fee = client.get_min_fee_amount(&usdc_addr, &p.amount);
                client.deposit_for_burn(
                    &me,
                    &p.amount,
                    &domain,
                    &refund_to,
                    &usdc_addr,
                    &BytesN::from_array(&e, &[0; 32]),
                    &max_fee,
                    &REFUND_FINALITY,
                );
                // CCTP has 6 decimals; what it could not burn is dust and goes to the till.
                let dust = p.amount - (before - token.balance(&me));
                if dust > 0 {
                    set_till(&e, till(&e) + dust);
                }
            }
        }
        Refunded {
            id,
            amount: p.amount,
        }
        .publish(&e);
    }

    /// Sell XLM to Portico for USDC out of the till, at the same rate setups charge.
    pub fn refill(e: Env, from: Address, xlm_amount: i128) -> i128 {
        from.require_auth();
        if xlm_amount <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        let Some(price) = pricing::fresh(&e) else {
            panic_with_error!(&e, Error::BadPrice)
        };
        let Some(out) = pricing::usdc_for_xlm(xlm_amount, price, false) else {
            panic_with_error!(&e, Error::BadPrice)
        };
        if out <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        let t = till(&e);
        if out > t {
            panic_with_error!(&e, Error::TillTooSmall);
        }
        let me = e.current_contract_address();
        xlm(&e).transfer(&from, &me, &xlm_amount);
        usdc(&e).transfer(&me, &from, &out);
        set_till(&e, t - out);
        Refilled {
            from,
            xlm: xlm_amount,
            usdc: out,
        }
        .publish(&e);
        out
    }

    pub fn payment(e: Env, id: BytesN<32>) -> Option<Payment> {
        e.storage().persistent().get(&Key::Payment(id))
    }

    /// What a landing of `amount` for `to` would do right now.
    pub fn quote(e: Env, to: Address, amount: i128) -> Quote {
        let need = if !is_account(&to) {
            0
        } else {
            let have = if to.exists() { xlm(&e).balance(&to) } else { 0 };
            (pricing::TARGET_XLM - have).max(0)
        };
        let raw = pricing::last(&e);
        let price = raw
            .clone()
            .filter(|p| pricing::usable(&e, p))
            .map(|p| p.price);
        let charge = match price {
            Some(pr) if need > 0 => pricing::usdc_for_xlm(need + tip(&e), pr, true).unwrap_or(0),
            _ => 0,
        };
        let can_set_up = charge > 0
            && charge < amount
            && xlm(&e).balance(&e.current_contract_address()) >= need + tip(&e);
        Quote {
            need_xlm: need,
            charge,
            receive: if can_set_up { amount - charge } else { amount },
            price: raw.clone().map(|p| p.price).unwrap_or(0),
            price_time: raw.map(|p| p.timestamp).unwrap_or(0),
            can_set_up,
        }
    }

    pub fn stats(e: Env) -> Stats {
        Stats {
            float_xlm: xlm(&e).balance(&e.current_contract_address()),
            till: till(&e),
            tip: tip(&e),
        }
    }
}
