//! Hook data and message checks: bad hooks become refundable, never a panic.
use super::util::*;
use crate::{Error, Origin, Status};
use soroban_sdk::{Address, Bytes, BytesN};

const AMOUNT6: u128 = 10_000_000;
const AMOUNT: i128 = 100_000_000;
const REFUND: [u8; 32] = [0xBB; 32];

fn world() -> H {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    h
}

fn good(h: &mut H) -> (Address, std::vec::Vec<u8>) {
    let a = h.new_g();
    let hk = hook(0, raw(&a), REFUND, 5_000_000, 0);
    (a, hk)
}

/// Lands, then checks the payment has no recipient and refunds at once to `to`.
fn assert_refundable_to(h: &mut H, hk: std::vec::Vec<u8>, to: [u8; 32]) {
    let float = h.p.stats().float_xlm;
    let id = h.land_hook(AMOUNT6, hk);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(
        (p.to.clone(), p.status, p.amount, p.charge),
        (None, Status::Waiting, AMOUNT, 0)
    );
    assert_eq!(p.deadline, h.now());
    assert_eq!(h.p.stats().float_xlm, float);
    assert!(cannot_be_claimed(h, &id));
    h.p.refund(&id);
    let burns = h.messenger.burns();
    let b = burns.get(burns.len() - 1).unwrap();
    assert_eq!(b.mint_recipient.to_array(), to);
    assert_eq!(b.canonical_amount, AMOUNT / 10);
}

/// A payment with no recipient cannot be claimed or delivered.
fn cannot_be_claimed(h: &H, id: &BytesN<32>) -> bool {
    is_err(h.p.try_claim(id), Error::NoRecipient) && is_err(h.p.try_deliver(id), Error::NoRecipient)
}

#[test]
fn good_hook_parses_every_field() {
    let mut h = world();
    let (a, hk) = good(&mut h);
    let id = h.land_hook(AMOUNT6, hk);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(p.to, Some(a));
    assert_eq!(p.max_charge, 5_000_000);
    assert_eq!(p.origin, Origin::Cctp(6, BytesN::from_array(&h.e, &REFUND)));
    assert_eq!(id, BytesN::from_array(&h.e, &[1; 32])); // the nonce
}

#[test]
fn every_malformed_shape_becomes_refundable() {
    let mut h = world();
    let (_, good) = good(&mut h);
    let mut cases: std::vec::Vec<std::vec::Vec<u8>> = std::vec::Vec::new();
    cases.push(std::vec![]); // empty
    cases.push(good[..108].to_vec()); // one short
    let mut long = good.clone();
    long.push(0);
    cases.push(long); // one long
    cases.push(good[..32].to_vec());
    cases.push(std::vec![0; 109]); // all zero: version 0
    let mut v = good.clone();
    v[27] = 2; // version 2
    cases.push(v);
    let mut v = good.clone();
    v[31] = 76; // inner length
    cases.push(v);
    let mut v = good.clone();
    v[31] = 78;
    cases.push(v);
    let mut v = good.clone();
    v[32] = 2; // kind
    cases.push(v);
    let mut v = good.clone();
    v[32] = 255;
    cases.push(v);
    for c in cases {
        // Refund address is ignored for bad hooks; the CCTP sender gets the money.
        assert_refundable_to(&mut h, c, SENDER);
    }
}

#[test]
fn recipient_portico_or_usdc_is_refundable() {
    let mut h = world();
    let hk = hook(1, raw(&h.me), REFUND, 5_000_000, 0);
    assert_refundable_to(&mut h, hk, SENDER);
    let hk = hook(1, raw(&h.usdc), REFUND, 5_000_000, 0);
    assert_refundable_to(&mut h, hk, SENDER);
}

#[test]
fn zero_refund_address_falls_back_to_message_sender() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_hook(AMOUNT6, hook(0, raw(&a), [0; 32], 5_000_000, 0));
    assert_eq!(
        h.p.payment(&id).unwrap().origin,
        Origin::Cctp(6, BytesN::from_array(&h.e, &SENDER))
    );
    h.advance(7 * 86400);
    h.p.refund(&id);
    assert_eq!(
        h.messenger
            .burns()
            .get(0)
            .unwrap()
            .mint_recipient
            .to_array(),
        SENDER
    );
}

#[test]
fn explicit_refund_address_is_used() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_hook(AMOUNT6, hook(0, raw(&a), REFUND, 5_000_000, 0));
    h.advance(7 * 86400);
    h.p.refund(&id);
    assert_eq!(
        h.messenger
            .burns()
            .get(0)
            .unwrap()
            .mint_recipient
            .to_array(),
        REFUND
    );
}

#[test]
fn claim_window_zero_default_clamped() {
    let mut h = world();
    let a = h.new_g();
    let deadline = |h: &mut H, w: u32| {
        // No charge allowed and no trustline, so the payment waits.
        let id = h.land_hook(AMOUNT6, hook(0, raw(&a), REFUND, 0, w));
        h.p.payment(&id).unwrap().deadline - START
    };
    assert_eq!(deadline(&mut h, 0), 7 * 86400);
    assert_eq!(deadline(&mut h, 1), 600);
    assert_eq!(deadline(&mut h, 599), 600);
    assert_eq!(deadline(&mut h, 600), 600);
    assert_eq!(deadline(&mut h, 601), 601);
    assert_eq!(deadline(&mut h, 30 * 86400), 30 * 86400);
    assert_eq!(deadline(&mut h, 30 * 86400 + 1), 30 * 86400);
    assert_eq!(deadline(&mut h, u32::MAX), 30 * 86400);
}

#[test]
fn contract_recipient_kind_one() {
    let mut h = world();
    let c = <Address as soroban_sdk::testutils::Address>::generate(&h.e);
    let id = h.land_hook(AMOUNT6, hook(1, raw(&c), REFUND, 0, 0));
    assert_eq!(h.usdc_of(&c), AMOUNT);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Delivered);
}

fn msg_with(h: &mut H, f: impl Fn(&mut std::vec::Vec<u8>)) -> Bytes {
    let (_, hk) = good(h);
    let m = Msg {
        nonce: 77,
        domain: 6,
        sender: SENDER,
        amount6: AMOUNT6,
        hook: hk,
    }
    .build(h);
    let mut v = std::vec![0u8; m.len() as usize];
    m.copy_into_slice(&mut v);
    f(&mut v);
    Bytes::from_slice(&h.e, &v)
}

#[test]
fn messages_not_for_portico_are_rejected() {
    let mut h = world();
    let float = h.p.stats().float_xlm;
    // wrong messenger as message recipient
    let m = msg_with(&mut h, |v| v[76..108].copy_from_slice(&[5; 32]));
    assert_err(
        h.p.try_land(&m, &Bytes::new(&h.e), &h.relayer),
        Error::BadMessage,
    );
    // wrong mint recipient
    let m = msg_with(&mut h, |v| v[184..216].copy_from_slice(&[5; 32]));
    assert_err(
        h.p.try_land(&m, &Bytes::new(&h.e), &h.relayer),
        Error::BadMessage,
    );
    // too short for a burn message, and one byte short of the hook start
    let m = msg_with(&mut h, |v| v.truncate(147));
    assert_err(
        h.p.try_land(&m, &Bytes::new(&h.e), &h.relayer),
        Error::BadMessage,
    );
    let m = msg_with(&mut h, |v| v.truncate(375));
    assert_err(
        h.p.try_land(&m, &Bytes::new(&h.e), &h.relayer),
        Error::BadMessage,
    );
    // exactly the hook start is fine: empty hook data is bad hook data, not a panic
    let m = msg_with(&mut h, |v| v.truncate(376));
    let id = h.p.land(&m, &Bytes::new(&h.e), &h.relayer);
    assert_eq!(h.p.payment(&id).unwrap().to, None);
    assert_eq!(h.p.stats().float_xlm, float);
}

#[test]
fn a_message_that_mints_nothing_is_rejected() {
    let mut h = world();
    let (_, hk) = good(&mut h);
    let m = Msg {
        nonce: 55,
        domain: 6,
        sender: SENDER,
        amount6: 0,
        hook: hk,
    }
    .build(&h);
    assert_err(
        h.p.try_land(&m, &Bytes::new(&h.e), &h.relayer),
        Error::NothingMinted,
    );
}
