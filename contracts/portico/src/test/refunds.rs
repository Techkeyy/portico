//! The way back, when Circle asks for a fee or is not working, and the known limit of `activate`.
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

/// A known limit, written down in docs/SPEC.md: a payment that was never set up can still be set up
/// after its deadline, so a late `activate` costs the sender the charge, never more than their maximum.
#[test]
fn a_late_activate_costs_the_sender_the_charge_and_no_more() {
    let mut h = H::new(); // no float, so the landing cannot set the account up
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, CHARGE_NEW as u64, 0);
    h.advance(WEEK);
    h.fund_float(50 * XLM);
    h.oracle.set(&PRICE, &h.now());
    h.p.activate(&id, &h.relayer);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(
        (p.status, p.charge, p.amount),
        (Status::Waiting, CHARGE_NEW, AMOUNT - CHARGE_NEW)
    );
    // Only once, and the rest still goes back.
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NothingDone);
    h.p.refund(&id);
    assert_eq!(
        h.messenger.burns().get(0).unwrap().canonical_amount,
        (AMOUNT - CHARGE_NEW) / 10
    );
}
