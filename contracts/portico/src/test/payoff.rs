//! One test per row of the payoff table in docs/SPEC.md.
use super::util::*;
use crate::{Error, Origin, Status};
use soroban_sdk::{testutils::Address as _, Address};

const CHARGE_NEW: i128 = 2_205_000; // (2 + 0.1) XLM at 0.10 USD, plus 5%
const TIP: i128 = 1_000_000;
const AMOUNT6: u128 = 10_000_000; // 10 USDC as CCTP carries it
const AMOUNT: i128 = 100_000_000; // the same, 7 decimals
const WEEK: u64 = 7 * 86400;

fn world() -> H {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    h
}

/// A recipient that exists, holds `xlm`, and may or may not have a trustline.
fn account(h: &mut H, xlm: i128, trustline: bool) -> Address {
    let a = h.new_g();
    h.create_account(&a, xlm);
    if trustline {
        h.trustline(&a, 0);
    }
    a
}

#[test]
fn row_recipient_can_already_hold_usdc() {
    let mut h = world();
    let a = account(&mut h, 10 * XLM, true);
    let float = h.p.stats().float_xlm;
    let id = h.land_to(&a, AMOUNT6, 0, 0);
    assert_eq!(h.usdc_of(&a), AMOUNT);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(p.status, Status::Delivered);
    assert_eq!(p.charge, 0);
    assert_eq!(h.p.stats().float_xlm, float);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM); // submitter gets nothing
    assert_eq!(h.p.stats().till, 0);
}

#[test]
fn row_contract_recipient() {
    let mut h = world();
    let c = Address::generate(&h.e);
    let id = h.land_to(&c, AMOUNT6, 0, 0);
    assert_eq!(h.usdc_of(&c), AMOUNT);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Delivered);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM);
    // Same through send.
    let from = Address::generate(&h.e);
    h.mint(&from, AMOUNT);
    let c2 = Address::generate(&h.e);
    let id = h.send(&from, &c2, AMOUNT, 0, 0);
    assert_eq!(h.usdc_of(&c2), AMOUNT);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Delivered);
}

#[test]
fn row_new_account_claimed() {
    let mut h = world();
    let a = h.new_g();
    assert!(!h.exists(&a));
    let float = h.p.stats().float_xlm;
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);

    // Landing created the account out of the payment.
    assert!(h.exists(&a));
    assert_eq!(h.xlm_of(&a), 2 * XLM);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM + TIP);
    assert_eq!(h.p.stats().float_xlm, float - 2 * XLM - TIP);
    assert_eq!(h.p.stats().till, CHARGE_NEW);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(p.status, Status::Waiting);
    assert_eq!(p.charge, CHARGE_NEW);
    assert_eq!(p.amount, AMOUNT - CHARGE_NEW);
    assert_eq!(p.deadline, START + WEEK);
    assert_eq!(h.usdc_of(&a), 0);
    h.check_invariant(&[id.clone()]);

    // One signature: the claim.
    assert_eq!(h.claim(&id), AMOUNT - CHARGE_NEW);
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE_NEW);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Delivered);
    h.check_invariant(&[id]);
}

#[test]
fn row_new_account_trustline_opened_elsewhere_then_deliver() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    // Without a trustline deliver cannot pay.
    assert!(h.p.try_deliver(&id).is_err());
    h.trustline(&a, 0);
    assert_eq!(h.p.deliver(&id), AMOUNT - CHARGE_NEW);
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE_NEW);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM + TIP);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Delivered);
}

#[test]
fn row_existing_account_low_xlm_no_trustline() {
    let mut h = world();
    let a = account(&mut h, XLM / 2, false);
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    // Needs 1.5 XLM, so the charge is for 1.6 XLM.
    let charge = 1_680_000;
    assert_eq!(h.xlm_of(&a), 2 * XLM);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM + TIP);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(p.charge, charge);
    assert!(charge < CHARGE_NEW);
    assert_eq!(h.claim(&id), AMOUNT - charge);
    assert_eq!(h.usdc_of(&a), AMOUNT - charge);
}

#[test]
fn row_existing_account_with_two_xlm_no_trustline() {
    let mut h = world();
    let a = account(&mut h, 2 * XLM, false);
    let float = h.p.stats().float_xlm;
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    let p = h.p.payment(&id).unwrap();
    assert_eq!((p.status, p.charge, p.amount), (Status::Waiting, 0, AMOUNT));
    assert_eq!(h.p.stats().float_xlm, float);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM);
    assert_eq!(h.claim(&id), AMOUNT);
    assert_eq!(h.usdc_of(&a), AMOUNT);
    assert_eq!(h.p.stats().till, 0);
}

#[test]
fn row_set_up_never_claimed_sender_gets_amount_minus_charge_back() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.advance(WEEK);
    h.p.refund(&id);
    let p = h.p.payment(&id).unwrap();
    assert_eq!(p.status, Status::Refunded);
    // The refund went out through the messenger to the sender's address on the origin chain.
    let burns = h.messenger.burns();
    assert_eq!(burns.len(), 1);
    let b = burns.get(0).unwrap();
    assert_eq!(b.canonical_amount, (AMOUNT - CHARGE_NEW) / 10);
    assert_eq!(b.domain, 6);
    assert_eq!(b.mint_recipient.to_array(), SENDER);
    assert_eq!(b.finality, 2000);
    assert_eq!(b.max_fee, 0);
    assert_eq!(b.destination_caller.to_array(), [0u8; 32]);
    // The recipient keeps the XLM and gets no USDC; the till keeps the charge.
    assert_eq!(h.xlm_of(&a), 2 * XLM);
    assert_eq!(h.usdc_of(&a), 0);
    assert_eq!(h.p.stats().till, CHARGE_NEW);
    assert_eq!(h.usdc_of(&h.me), CHARGE_NEW);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM + TIP);
    // A refunded payment cannot be claimed.
    assert!(h.p.try_deliver(&id).is_err());
}

#[test]
fn row_set_up_never_claimed_stellar_sender() {
    let mut h = world();
    let from = Address::generate(&h.e);
    h.mint(&from, AMOUNT);
    let a = h.new_g();
    let id = h.send(&from, &a, AMOUNT, 5_000_000, 0);
    assert_eq!(h.usdc_of(&from), 0);
    h.advance(WEEK);
    h.p.refund(&id);
    assert_eq!(h.usdc_of(&from), AMOUNT - CHARGE_NEW);
    assert_eq!(h.p.stats().till, CHARGE_NEW);
}

/// Not set up for any reason, never claimed: the sender gets everything back.
fn unset_up_refunds_everything(h: &mut H, a: &Address, id: &soroban_sdk::BytesN<32>) {
    let p = h.p.payment(id).unwrap();
    assert_eq!((p.status, p.charge, p.amount), (Status::Waiting, 0, AMOUNT));
    assert!(!h.exists(a));
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM);
    h.advance(WEEK);
    h.p.refund(id);
    let b = h.messenger.burns().get(0).unwrap();
    assert_eq!(b.canonical_amount, AMOUNT / 10);
    assert_eq!(h.p.stats().till, 0);
    assert_eq!(h.usdc_of(&h.me), 0);
    assert_eq!(h.usdc_of(a), 0);
}

#[test]
fn row_not_set_up_stale_price() {
    let mut h = world();
    h.oracle.set(&PRICE, &(START - 1801));
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    unset_up_refunds_everything(&mut h, &a, &id);
}

#[test]
fn row_not_set_up_empty_float() {
    let mut h = H::new(); // no float
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    unset_up_refunds_everything(&mut h, &a, &id);
}

#[test]
fn row_not_set_up_charge_over_max() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, (CHARGE_NEW - 1) as u64, 0);
    unset_up_refunds_everything(&mut h, &a, &id);
}

#[test]
fn row_not_set_up_payment_too_small() {
    let mut h = world();
    let a = h.new_g();
    // 0.2205 USDC is exactly the charge, so nothing would be left for the recipient.
    let id = h.land_to(&a, (CHARGE_NEW / 10) as u128, 5_000_000, 0);
    let p = h.p.payment(&id).unwrap();
    assert_eq!((p.status, p.charge), (Status::Waiting, 0));
    assert!(!h.exists(&a));
    h.advance(WEEK);
    h.p.refund(&id);
    assert_eq!(h.messenger.burns().get(0).unwrap().canonical_amount, CHARGE_NEW / 10);
}

#[test]
fn row_not_set_up_then_activated_later() {
    let mut h = world();
    h.oracle.set(&PRICE, &(START - 5000)); // stale at landing
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert!(!h.exists(&a));
    // Nothing to do while the price is stale.
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NothingDone);
    h.oracle.set(&PRICE, &START);
    h.p.activate(&id, &h.relayer);
    assert!(h.exists(&a));
    assert_eq!(h.xlm_of(&a), 2 * XLM);
    assert_eq!(h.xlm_of(&h.relayer), 100 * XLM + TIP);
    assert_eq!(h.claim(&id), AMOUNT - CHARGE_NEW);
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE_NEW);
}

#[test]
fn row_bad_hook_data_refunded_at_once() {
    let mut h = world();
    let id = h.land_hook(AMOUNT6, std::vec![1, 2, 3]);
    let p = h.p.payment(&id).unwrap();
    assert_eq!((p.to.clone(), p.status, p.amount), (None, Status::Waiting, AMOUNT));
    assert_eq!(p.origin, Origin::Cctp(6, soroban_sdk::BytesN::from_array(&h.e, &SENDER)));
    h.p.refund(&id); // no waiting for the deadline
    let b = h.messenger.burns().get(0).unwrap();
    assert_eq!(b.canonical_amount, AMOUNT / 10);
    assert_eq!(b.mint_recipient.to_array(), SENDER);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Refunded);
}

#[test]
fn row_late_claim_before_anyone_refunds() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.advance(WEEK + 3600); // well past the deadline
    assert_eq!(h.claim(&id), AMOUNT - CHARGE_NEW);
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE_NEW);
    // Too late to refund now.
    assert_err(h.p.try_refund(&id), Error::NotWaiting);
    assert!(h.messenger.burns().is_empty());
}

#[test]
fn a_failed_tip_stays_in_the_float_and_never_blocks_the_landing() {
    let mut h = world();
    // The test host lets a transfer create any account, so make the tip fail another way:
    // a relayer whose balance cannot take 0.1 XLM more.
    let ghost = g(&h.e, 4_000_000);
    h.create_account(&ghost, i64::MAX as i128 - 100);
    let a = h.new_g();
    let float = h.p.stats().float_xlm;
    let id = h.p.land(
        &Msg { nonce: 3, domain: 6, sender: SENDER, amount6: AMOUNT6, hook: hook(0, raw(&a), [0; 32], 5_000_000, 0) }
            .build(&h),
        &soroban_sdk::Bytes::new(&h.e),
        &ghost,
    );
    assert_eq!(h.p.payment(&id).unwrap().charge, CHARGE_NEW);
    assert_eq!(h.xlm_of(&a), 2 * XLM);
    assert_eq!(h.xlm_of(&ghost), i64::MAX as i128 - 100);
    assert_eq!(h.p.stats().float_xlm, float - 2 * XLM); // the tip never left
}

#[test]
fn events_for_the_whole_life_of_a_payment() {
    use crate::{Delivered, Landed, Refilled, Refunded, SetUp};
    use soroban_sdk::{testutils::Events, Event};
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    let has = |h: &H, ev: soroban_sdk::xdr::ContractEvent| h.e.events().all().events().contains(&ev);
    let landed = Landed { id: id.clone(), recipient: Some(a.clone()), amount: AMOUNT };
    assert!(has(&h, landed.to_xdr(&h.e, &h.me)));
    let set_up = SetUp { id: id.clone(), recipient: a.clone(), need_xlm: 2 * XLM, charge: CHARGE_NEW };
    assert!(has(&h, set_up.to_xdr(&h.e, &h.me)));

    h.claim(&id);
    let delivered = Delivered { id: id.clone(), recipient: a.clone(), amount: AMOUNT - CHARGE_NEW };
    assert!(has(&h, delivered.to_xdr(&h.e, &h.me)));

    let b = h.new_g();
    let id2 = h.land_to(&b, AMOUNT6, 5_000_000, 0);
    h.advance(WEEK);
    h.p.refund(&id2);
    let refunded = Refunded { id: id2, amount: AMOUNT - CHARGE_NEW };
    assert!(has(&h, refunded.to_xdr(&h.e, &h.me)));

    h.oracle.set(&PRICE, &h.now());
    let seller = h.new_g();
    h.create_account(&seller, 100 * XLM);
    h.trustline(&seller, 0);
    let out = h.refill(&seller, XLM);
    let refilled = Refilled { from: seller, xlm: XLM, usdc: out };
    assert!(has(&h, refilled.to_xdr(&h.e, &h.me)));
}
