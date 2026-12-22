//! Things a stranger, a replay or a bad caller must not be able to do.
use super::util::*;
use crate::{Error, Status};
use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, MockAuth, MockAuthInvoke},
    Address, Bytes, IntoVal, Symbol,
};

const AMOUNT6: u128 = 10_000_000;
const AMOUNT: i128 = 100_000_000;
const CHARGE: i128 = 2_205_000;
const WEEK: u64 = 7 * 86400;

fn world() -> H {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    h
}

#[test]
fn auth_is_really_enforced_in_these_tests() {
    let mut h = world();
    let from = Address::generate(&h.e);
    h.mint(&from, AMOUNT);
    let to = h.new_g();
    // send without the sender's signature fails
    assert!(h
        .p
        .try_send(&from, &to, &AMOUNT, &0, &0, &h.relayer)
        .is_err());
    assert_eq!(h.usdc_of(&from), AMOUNT);
}

#[test]
fn claim_by_a_non_recipient_fails() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    // Only the thief signs.
    let thief = Address::generate(&h.e);
    // The claim must still need the recipient.
    h.e.mock_auths(&[MockAuth {
        address: &thief,
        invoke: &MockAuthInvoke {
            contract: &h.me,
            fn_name: "claim",
            args: (id.clone(),).into_val(&h.e),
            sub_invokes: &[],
        },
    }]);
    assert!(h.p.try_claim(&id).is_err());
    h.enforce();
    assert!(h.p.try_claim(&id).is_err());
    let p = h.p.payment(&id).unwrap();
    assert_eq!(p.status, Status::Waiting);
    assert_eq!(h.usdc_of(&thief), 0);
    assert_eq!(h.usdc_of(&a), 0);
}

#[test]
fn claim_needs_only_the_recipients_one_signature() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.e.mock_all_auths();
    assert_eq!(h.p.claim(&id), AMOUNT - CHARGE);
    // Exactly one signer, the recipient, over the claim and the trust call under it.
    let auths = h.e.auths();
    assert_eq!(auths.len(), 1);
    let (who, inv) = &auths[0];
    assert_eq!(who, &a);
    assert_eq!(
        inv.function,
        AuthorizedFunction::Contract((
            h.me.clone(),
            Symbol::new(&h.e, "claim"),
            (id.clone(),).into_val(&h.e)
        ))
    );
    assert_eq!(inv.sub_invocations.len(), 1);
    assert_eq!(
        inv.sub_invocations[0].function,
        AuthorizedFunction::Contract((
            h.usdc.clone(),
            Symbol::new(&h.e, "trust"),
            (a.clone(),).into_val(&h.e)
        ))
    );
    h.enforce();
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE);
}

#[test]
fn claim_deliver_refund_twice() {
    let mut h = world();
    // claim twice
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.claim(&id);
    h.e.mock_all_auths();
    assert_err(h.p.try_claim(&id), Error::NotWaiting);
    h.enforce();
    // deliver after claim, and refund after claim
    assert_err(h.p.try_deliver(&id), Error::NotWaiting);
    h.advance(WEEK);
    h.oracle.set(&PRICE, &h.now()); // keep the price fresh
    assert_err(h.p.try_refund(&id), Error::NotWaiting);
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE);

    // deliver twice
    let b = h.new_g();
    let id = h.land_to(&b, AMOUNT6, 5_000_000, 0);
    h.trustline(&b, 0);
    h.p.deliver(&id);
    assert_err(h.p.try_deliver(&id), Error::NotWaiting);
    assert_eq!(h.usdc_of(&b), AMOUNT - CHARGE);

    // refund twice, then claim and deliver after the refund
    let c = h.new_g();
    let id = h.land_to(&c, AMOUNT6, 5_000_000, 0);
    h.advance(WEEK);
    h.p.refund(&id);
    assert_err(h.p.try_refund(&id), Error::NotWaiting);
    h.e.mock_all_auths();
    assert_err(h.p.try_claim(&id), Error::NotWaiting);
    h.enforce();
    assert_err(h.p.try_deliver(&id), Error::NotWaiting);
    assert_eq!(h.messenger.burns().len(), 1);
}

#[test]
fn refund_one_second_early_fails() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.advance(WEEK - 1);
    assert_err(h.p.try_refund(&id), Error::TooEarly);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Waiting);
    h.advance(1);
    h.p.refund(&id);
    assert_eq!(h.p.payment(&id).unwrap().status, Status::Refunded);
}

#[test]
fn landing_the_same_message_twice_fails() {
    let mut h = world();
    let a = h.new_g();
    let hk = hook(0, raw(&a), [0; 32], 5_000_000, 0);
    let m = Msg {
        nonce: 9,
        domain: 6,
        sender: SENDER,
        amount6: AMOUNT6,
        hook: hk,
    }
    .build(&h);
    h.land(&m);
    let before = h.usdc_of(&h.me);
    assert!(h.p.try_land(&m, &Bytes::new(&h.e), &h.relayer).is_err());
    assert_eq!(h.usdc_of(&h.me), before);
    h.check_invariant(&[soroban_sdk::BytesN::from_array(&h.e, &[9; 32])]);
}

#[test]
fn activate_twice_and_on_finished_payments() {
    let mut h = world();
    h.oracle.set(&PRICE, &(START - 5000));
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    h.oracle.set(&PRICE, &START);
    h.p.activate(&id, &h.relayer);
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NothingDone);
    h.claim(&id);
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NotWaiting);
    assert_eq!(h.p.stats().till, CHARGE);
}

#[test]
fn unknown_ids_fail() {
    let h = world();
    let id = soroban_sdk::BytesN::from_array(&h.e, &[42; 32]);
    assert_eq!(h.p.payment(&id), None);
    assert_err(h.p.try_deliver(&id), Error::NoPayment);
    assert_err(h.p.try_refund(&id), Error::NoPayment);
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NoPayment);
    assert_err(h.p.try_claim(&id), Error::NoPayment);
}

#[test]
fn refill_above_till_fails() {
    let mut h = world();
    let a = h.new_g();
    h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert_eq!(h.p.stats().till, CHARGE);
    let seller = h.new_g();
    h.create_account(&seller, 100 * XLM);
    h.trustline(&seller, 0);
    h.e.mock_all_auths();
    // 2.1 XLM at the marked-up price is exactly the till; a stroop more is too much.
    assert_err(
        h.p.try_refill(&seller, &(21_000_000 + 10)),
        Error::TillTooSmall,
    );
    assert_err(h.p.try_refill(&seller, &0), Error::BadAmount);
    assert_err(h.p.try_refill(&seller, &-5), Error::BadAmount);
    // a stale price blocks it too
    h.oracle.set(&PRICE, &(START - 1801));
    assert_err(h.p.try_refill(&seller, &XLM), Error::BadPrice);
    h.oracle.set(&PRICE, &START);
    assert_eq!(h.p.refill(&seller, &21_000_000), CHARGE);
    assert_eq!(h.p.stats().till, 0);
    // The refill needs the seller's signature.
    h.enforce();
    assert!(h.p.try_refill(&seller, &XLM).is_err());
}

#[test]
fn recipient_cannot_be_portico_or_usdc() {
    let h = world();
    let from = Address::generate(&h.e);
    h.mint(&from, 2 * AMOUNT);
    h.e.mock_all_auths();
    assert_err(
        h.p.try_send(&from, &h.me, &AMOUNT, &0, &0, &h.relayer),
        Error::BadRecipient,
    );
    assert_err(
        h.p.try_send(&from, &h.usdc, &AMOUNT, &0, &0, &h.relayer),
        Error::BadRecipient,
    );
    assert_err(
        h.p.try_send(&from, &from, &0, &0, &0, &h.relayer),
        Error::BadAmount,
    );
    assert_err(
        h.p.try_send(&from, &from, &AMOUNT, &-1, &0, &h.relayer),
        Error::BadAmount,
    );
    assert_eq!(h.usdc_of(&from), 2 * AMOUNT);
}

#[test]
fn deliver_only_pays_the_recipient() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    let other = h.new_g();
    h.create_account(&other, 5 * XLM);
    h.trustline(&other, 0);
    h.trustline(&a, 0);
    h.p.deliver(&id);
    assert_eq!(h.usdc_of(&other), 0);
    assert_eq!(h.usdc_of(&a), AMOUNT - CHARGE);
}

#[test]
fn a_stranger_cannot_send_with_someone_elses_usdc() {
    let mut h = world();
    let victim = Address::generate(&h.e);
    h.mint(&victim, AMOUNT);
    let thief = Address::generate(&h.e);
    let to = h.new_g();
    h.e.mock_auths(&[MockAuth {
        address: &thief,
        invoke: &MockAuthInvoke {
            contract: &h.me,
            fn_name: "send",
            args: (
                victim.clone(),
                to.clone(),
                AMOUNT,
                0i128,
                0u32,
                h.relayer.clone(),
            )
                .into_val(&h.e),
            sub_invokes: &[],
        },
    }]);
    assert!(h
        .p
        .try_send(&victim, &to, &AMOUNT, &0, &0, &h.relayer)
        .is_err());
    assert_eq!(h.usdc_of(&victim), AMOUNT);
}
