//! The float: what a setup spends is what a refill at the same price buys back.
use super::util::*;

const AMOUNT6: u128 = 10_000_000;

fn check(price: i128) {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    h.oracle.set(&price, &START);
    let before = h.p.stats();
    let a = h.new_g();
    let id = h.land_to(&a, AMOUNT6, 50_000_000, 0);
    let charge = h.p.payment(&id).unwrap().charge;
    assert!(charge > 0);
    let spent = 2 * XLM + XLM / 10; // account funding plus the tip
    let mid = h.p.stats();
    assert_eq!(mid.float_xlm, before.float_xlm - spent);
    assert_eq!(mid.till, charge);

    // Somebody sells exactly that much XLM back at the same price.
    let seller = h.new_g();
    h.create_account(&seller, 100 * XLM);
    h.trustline(&seller, 0);
    let got = h.refill(&seller, spent);
    let after = h.p.stats();
    assert_eq!(after.float_xlm, before.float_xlm); // the XLM is back
    assert_eq!(h.usdc_of(&seller), got);
    // The charge rounds up and the refill rounds down: at most one unit is left over.
    assert!(charge - got == after.till && (0..=1).contains(&after.till));
    // And never a unit more is paid out than was charged.
    assert!(got <= charge);
}

#[test]
fn float_breaks_even_at_a_round_price() {
    check(PRICE);
}

#[test]
fn float_breaks_even_within_rounding_at_odd_prices() {
    for p in [12_345_678_901_234i128, 9_999_999_999_999, 100_000_000, 29_999_999_999_999] {
        check(p);
    }
}

#[test]
fn refill_pays_the_marked_up_price_rounded_down() {
    let mut h = H::new();
    h.fund_float(50 * XLM);
    let a = h.new_g();
    h.land_to(&a, AMOUNT6, 5_000_000, 0);
    let seller = h.new_g();
    h.create_account(&seller, 100 * XLM);
    h.trustline(&seller, 0);
    // 1 XLM at 0.10 USD plus 5% is 0.105 USDC.
    assert_eq!(h.refill(&seller, XLM), 1_050_000);
    // 1 stroop is worth 0.105 of a unit, which rounds down to nothing, so it is refused.
    h.e.mock_all_auths();
    assert!(h.p.try_refill(&seller, &1).is_err());
}
