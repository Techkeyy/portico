//! The way back, when Circle asks for a fee or is not working, and what `activate` may not do to the sender.
use super::util::*;
use crate::{Error, Status};

const CHARGE_NEW: i128 = 2_205_000; // (2 + 0.1) XLM at 0.10 USD, plus 5%
const AMOUNT6: u128 = 10_000_000; // 10 USDC as CCTP carries it
const AMOUNT: i128 = 100_000_000; // the same, 7 decimals
const WEEK: u64 = 7 * 86400;

fn world() -> H {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    h
}

#[test]
fn a_minimum_fee_at_circle_is_offered_on_refund() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 0, 0);
    h.messenger.set_min_fee_amount(&1_230);
    h.advance(WEEK);
    h.p.refund(&id);
    let b = h.messenger.burns().get(0).unwrap();
    assert_eq!(b.max_fee, 1_230);
    assert_eq!(b.canonical_amount, AMOUNT / 10);
}

#[test]
fn a_refund_that_circle_refuses_changes_nothing_and_works_later() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 0, 0);
    h.advance(WEEK);
    h.messenger.set_fail(&true);
    assert!(h.p.try_refund(&id).is_err());
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Waiting);
    assert_eq!(h.usdc_of(&h.me), AMOUNT);
    h.messenger.set_fail(&false);
    h.p.refund(&id);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Refunded);
    assert_eq!(h.usdc_of(&h.me), 0);
}

/// After the deadline the money belongs to the sender, so nobody may spend part of it on a setup.
#[test]
fn activate_after_the_deadline_fails_and_the_sender_gets_everything_back() {
    let mut h = H::new(); // no float, so the landing cannot set the account up
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.fund_float(50 * XLM);
    h.advance(WEEK);
    h.oracle.set(&PRICE, &h.now());
    assert_err(h.p.try_activate(&id, &h.relayer), Error::TooLate);
    assert!(!h.exists(&a));
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM); // no tip
    h.p.refund(&id);
    assert_eq!(
        h.messenger.burns().get(0).unwrap().canonical_amount,
        AMOUNT / 10
    );
}

#[test]
fn activate_one_second_before_the_deadline_works() {
    let mut h = H::new();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.fund_float(50 * XLM);
    h.advance(WEEK - 1);
    h.oracle.set(&PRICE, &h.now());
    h.p.activate(&id, &h.relayer);
    assert_eq!(h.p.payment(&id).unwrap().charge, CHARGE_NEW);
}

/// The account opened its own USDC line while the payment waited: pay in full, charge nothing.
#[test]
fn activate_pays_a_recipient_who_can_now_hold_usdc_and_charges_nothing() {
    let mut h = H::new();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.fund_float(50 * XLM);
    h.create_account(&a, XLM + XLM / 2); // under 2 XLM, so a setup would have topped it up
    h.trustline(&a, 0);
    h.p.activate(&id, &h.relayer);
    let p = h.p.payment(&id).unwrap();
    assert_eq!((p.status, p.charge), (Status::Delivered, 0));
    assert_eq!(h.usdc_of(&a), AMOUNT);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM); // no tip
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NotWaiting);
}
