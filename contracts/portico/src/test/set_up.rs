//! Every reason set_up skips, at its boundary, and the quote that predicts it.
use super::util::*;
use crate::{Error, Status};
use soroban_sdk::BytesN;

const CHARGE_NEW: i128 = 2_205_000;
const AMOUNT6: u128 = 10_000_000;
const COST: i128 = 21_000_000; // 2 XLM + 0.1 tip

fn world() -> H {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    h
}

fn is_set_up(h: &H, id: &BytesN<32>) -> bool {
    h.p.payment(id).unwrap().charge > 0
}

#[test]
fn price_age_exactly_1800_works_1801_skips() {
    let mut h = world();
    h.oracle.set(&PRICE, &(START - 1800));
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert!(is_set_up(&h, &id));

    let b = h.new_g();
    h.oracle.set(&PRICE, &(START - 1801));
    let id = h.land_to(&b, AMOUNT6, 5_000_000, 0);
    assert!(!is_set_up(&h, &id));
    assert!(!h.exists(&b));
}

#[test]
fn price_in_the_future_skips_but_now_works() {
    let mut h = world();
    h.oracle.set(&PRICE, &(START + 1));
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert!(!is_set_up(&h, &id));
    h.oracle.set(&PRICE, &START);
    let b = h.new_g();
    let id = h.land_to(&b, AMOUNT6, 5_000_000, 0);
    assert!(is_set_up(&h, &id));
}

#[test]
fn missing_zero_negative_and_broken_prices_skip_without_failing() {
    let mut h = world();
    let check = |h: &mut H| {
        let a = h.new_g();
        let id = h.land_to(&a, AMOUNT6, 5_000_000, 0); // must not revert
        assert_eq!(h.p.payment(&id).unwrap().status, Status::Waiting);
        assert!(!is_set_up(h, &id));
        assert!(!h.exists(&a));
    };
    h.oracle.clear();
    check(&mut h);
    h.oracle.set(&0, &START);
    check(&mut h);
    h.oracle.set(&-1, &START);
    check(&mut h);
    // A price so large the charge overflows counts as no price.
    h.oracle.set(&i128::MAX, &START);
    check(&mut h);
    h.oracle.set(&PRICE, &START);
    h.oracle.set_broken(&true);
    check(&mut h);
}

#[test]
fn float_exactly_enough_works_one_short_skips() {
    // The float has to cover the XLM sent plus the tip.
    let mut h = H::new();
    h.fund_float(COST - 1);
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert!(!is_set_up(&h, &id));

    h.fund_float(1); // donations join the float
    assert_eq!(h.p.stats().float_xlm, COST);
    let b = h.new_g();
    let id = h.land_to(&b, AMOUNT6, 5_000_000, 0);
    assert!(is_set_up(&h, &id));
    assert_eq!(h.p.stats().float_xlm, 0);
}

#[test]
fn charge_equal_to_max_works_one_over_skips() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, CHARGE_NEW as u64, 0);
    assert!(is_set_up(&h, &id));

    let b = h.new_g();
    let id = h.land_to(&b, AMOUNT6, (CHARGE_NEW - 1) as u64, 0);
    assert!(!is_set_up(&h, &id));
    // max_charge 0 means never charge.
    let c = h.new_g();
    let id = h.land_to(&c, AMOUNT6, 0, 0);
    assert!(!is_set_up(&h, &id));
}

#[test]
fn set_up_only_once() {
    let mut h = world();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert!(is_set_up(&h, &id));
    assert_err(h.p.try_activate(&id, &h.relayer), Error::NothingDone);
    assert_eq!(h.p.stats().till, CHARGE_NEW);
}

#[test]
fn account_with_exactly_two_xlm_needs_nothing_one_stroop_less_needs_one_stroop() {
    let mut h = world();
    let a = h.new_g();
    h.create_account(&a, 2 * XLM - 1);
    let q = h.p.quote(&a, &(100 * USDC));
    assert_eq!(q.need_xlm, 1);
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert!(is_set_up(&h, &id));
    assert_eq!(h.xlm_of(&a), 2 * XLM);

    let b = h.new_g();
    h.create_account(&b, 2 * XLM);
    assert_eq!(h.p.quote(&b, &(100 * USDC)).need_xlm, 0);
    let id = h.land_to(&b, AMOUNT6, 5_000_000, 0);
    assert!(!is_set_up(&h, &id));
}

#[test]
fn quote_matches_what_landing_does() {
    let mut h = world();
    let a = h.new_g();
    let q = h.p.quote(&a, &(10 * USDC));
    assert_eq!(q.need_xlm, 2 * XLM);
    assert_eq!(q.charge, CHARGE_NEW);
    assert_eq!(q.receive, 10 * USDC - CHARGE_NEW);
    assert_eq!(q.price, PRICE);
    assert_eq!(q.price_time, START);
    assert!(q.can_set_up);
    let id = h.land_to(&a, AMOUNT6, 5_000_000, 0);
    assert_eq!(h.p.payment(&id).unwrap().amount, q.receive);

    // A payment the charge would swallow, and a stale price, are not set up.
    let b = h.new_g();
    let q = h.p.quote(&b, &CHARGE_NEW);
    assert!(!q.can_set_up);
    assert_eq!(q.receive, CHARGE_NEW);
    h.oracle.set(&PRICE, &(START - 1801));
    let q = h.p.quote(&b, &(100 * USDC));
    assert!(!q.can_set_up);
    assert_eq!((q.charge, q.price, q.price_time), (0, PRICE, START - 1801));
    h.oracle.clear();
    let q = h.p.quote(&b, &(100 * USDC));
    assert_eq!((q.price, q.price_time, q.can_set_up), (0, 0, false));
}

#[test]
fn charge_must_leave_something_for_the_recipient_boundary() {
    let mut h = world();
    // 0.2205 USDC is the charge. One unit more leaves the recipient one unit.
    let a = h.new_g();
    let id = h.land_to(&a, (CHARGE_NEW / 10) as u128, 5_000_000, 0);
    assert!(!is_set_up(&h, &id));
    let b = h.new_g();
    let id = h.land_to(&b, (CHARGE_NEW / 10 + 1) as u128, 5_000_000, 0);
    assert!(is_set_up(&h, &id));
    assert_eq!(h.p.payment(&id).unwrap().amount, 10);
}

#[test]
fn storage_is_prepaid_past_the_deadline_and_no_further() {
    use crate::Key;
    use soroban_sdk::testutils::storage::Persistent as _;
    let mut h = world();
    for (window, secs) in [(600u32, 600u64), (0, 7 * 86400), (30 * 86400, 30 * 86400)] {
        let a = h.new_g();
        let id = h.land_to(&a, 10_000_000, 5_000_000, window);
        let ttl = h.e.as_contract(&h.me, || {
            h.e.storage()
                .persistent()
                .get_ttl(&Key::Payment(id.clone()))
        });
        assert_eq!(ttl as u64, (secs + 86400) / 4);
    }
}

#[test]
fn the_tip_is_visible() {
    assert_eq!(world().p.stats().tip, TIP);
}
