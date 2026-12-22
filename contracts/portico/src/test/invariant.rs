//! Random sequences of operations; after every step the contract must still hold
//! at least till + every waiting payment.
use super::util::*;
use crate::Status;
use soroban_sdk::{testutils::Address as _, Address, BytesN};
use std::collections::BTreeSet;
use std::vec::Vec;

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn pick<T: Clone>(&mut self, xs: &[T]) -> T {
        xs[self.below(xs.len() as u64) as usize].clone()
    }
}

#[derive(Default, Debug)]
struct Counts {
    send: u32,
    land: u32,
    claim: u32,
    deliver: u32,
    refund: u32,
    activate: u32,
    refill: u32,
    refused: u32,
}

fn recipient(h: &mut H, r: &mut Rng, trusted: &mut BTreeSet<[u8; 32]>) -> Address {
    match r.below(5) {
        0 => h.new_g(), // brand new
        1 => {
            let a = h.new_g();
            h.create_account(&a, XLM / 2); // low XLM
            a
        }
        2 => {
            let a = h.new_g();
            h.create_account(&a, 3 * XLM); // enough XLM, no trustline
            a
        }
        3 => {
            let a = h.new_g();
            h.create_account(&a, 3 * XLM);
            h.trustline(&a, 0);
            trusted.insert(raw(&a));
            a
        }
        _ => Address::generate(&h.e), // contract
    }
}

fn run(seed: u64, steps: usize) -> Counts {
    let mut h = H::new();
    h.e.mock_all_auths(); // this test is about money, not signatures
    h.fund_float(8 * XLM); // small, so the float runs dry sometimes
    let sender = Address::generate(&h.e);
    h.mint(&sender, 100_000 * USDC);
    h.e.mock_all_auths();
    let seller = h.new_g();
    h.create_account(&seller, 1_000 * XLM);
    h.trustline(&seller, 0);

    let mut r = Rng(seed);
    let mut ids: Vec<BytesN<32>> = Vec::new();
    let mut trusted: BTreeSet<[u8; 32]> = BTreeSet::new();
    trusted.insert(raw(&seller));
    let mut c = Counts::default();
    let mut lands = 0u32;

    for step in 0..steps {
        match r.below(12) {
            0 | 1 => {
                let to = recipient(&mut h, &mut r, &mut trusted);
                let amount = r.pick(&[1, 100_000, 2_300_000, 5_000_000, 30_000_000, 500_000_000]);
                let max = r.pick(&[0, 1_000_000, 2_300_000, 50_000_000]);
                let window = r.pick(&[0, 1, 600, 86_400]);
                if let Ok(Ok(id)) = h.p.try_send(
                    &sender,
                    &to,
                    &(amount as i128),
                    &(max as i128),
                    &window,
                    &h.relayer,
                ) {
                    ids.push(id);
                    c.send += 1;
                } else {
                    c.refused += 1;
                }
            }
            2 | 3 if lands < 200 => {
                let amount6 = r.pick(&[1u128, 10_000, 230_000, 500_000, 3_000_000, 50_000_000]);
                let to = recipient(&mut h, &mut r, &mut trusted);
                let kind = if crate::message::is_account(&to) {
                    0
                } else {
                    1
                };
                let mut hk = hook(
                    kind,
                    raw(&to),
                    [0; 32],
                    r.pick(&[0u64, 1_000_000, 5_000_000]),
                    r.pick(&[0u32, 600]),
                );
                match r.below(6) {
                    0 => hk.truncate(50), // malformed
                    1 => hk[27] = 9,      // wrong version
                    _ => {}
                }
                lands += 1;
                let id = h.land_hook(amount6, hk);
                ids.push(id);
                c.land += 1;
            }
            4 if !ids.is_empty() => {
                let id = r.pick(&ids);
                if h.p.try_claim(&id).is_ok() {
                    c.claim += 1
                } else {
                    c.refused += 1
                }
            }
            5 if !ids.is_empty() => {
                // sometimes the recipient opens the trustline elsewhere first
                let id = r.pick(&ids);
                let p = h.p.payment(&id).unwrap();
                if let Some(to) = p.to {
                    if crate::message::is_account(&to) && h.exists(&to) && trusted.insert(raw(&to))
                    {
                        h.trustline(&to, 0);
                    }
                }
                if h.p.try_deliver(&id).is_ok() {
                    c.deliver += 1
                } else {
                    c.refused += 1
                }
            }
            6 | 7 if !ids.is_empty() => {
                let id = r.pick(&ids);
                if h.p.try_refund(&id).is_ok() {
                    c.refund += 1
                } else {
                    c.refused += 1
                }
            }
            8 if !ids.is_empty() => {
                // Half the time any payment, half the time one that is still open and not set up,
                // because `activate` refuses all others.
                let open: Vec<BytesN<32>> = ids
                    .iter()
                    .filter(|id| {
                        let p = h.p.payment(id).unwrap();
                        p.status == Status::Waiting && p.charge == 0 && h.now() < p.deadline
                    })
                    .cloned()
                    .collect();
                let pool = if r.below(2) == 0 || open.is_empty() {
                    &ids
                } else {
                    &open
                };
                let id = r.pick(pool);
                if h.p.try_activate(&id, &h.relayer).is_ok() {
                    c.activate += 1
                } else {
                    c.refused += 1
                }
            }
            9 => {
                let secs = r.pick(&[0u64, 60, 700, 3_600, 86_401, 604_800]);
                h.advance(secs);
                // the price feed keeps up, mostly
                match r.below(6) {
                    0 => h.oracle.clear(),
                    1 => h
                        .oracle
                        .set(&r.pick(&[PRICE / 2, PRICE * 3, 1, 0, -5]), &h.now()),
                    2 => h.oracle.set(&PRICE, &(h.now().saturating_sub(2_000))), // stale
                    _ => h
                        .oracle
                        .set(&r.pick(&[PRICE, PRICE * 2, PRICE / 3]), &h.now()),
                }
            }
            10 => {
                let x = r.pick(&[XLM / 100, XLM, 3 * XLM, 21 * XLM]);
                if h.p.try_refill(&seller, &x).is_ok() {
                    c.refill += 1
                } else {
                    c.refused += 1
                }
            }
            11 => {
                let donor = h.new_g();
                h.create_account(&donor, 50 * XLM);
                soroban_sdk::token::TokenClient::new(&h.e, &h.xlm).transfer(
                    &donor,
                    &h.me,
                    &(r.pick(&[XLM, 4 * XLM])),
                );
            }
            _ => {}
        }
        // The invariant, after every single step.
        let stats = h.p.stats();
        let mut owed = stats.till;
        for id in &ids {
            let p = h.p.payment(id).unwrap();
            assert!(p.amount > 0, "seed {seed} step {step}: empty payment");
            if p.status == Status::Waiting {
                owed += p.amount;
            }
        }
        let bal = h.usdc_of(&h.me);
        assert!(
            bal >= owed,
            "seed {seed} step {step}: balance {bal} < till + waiting {owed}"
        );
        assert!(stats.till >= 0 && stats.float_xlm >= 0);
    }
    c
}

#[test]
fn balance_always_covers_till_plus_waiting() {
    let mut total = Counts::default();
    let runs: Vec<_> = [1u64, 42, 987654321, 0xDEADBEEF]
        .into_iter()
        .map(|seed| (seed, std::thread::spawn(move || run(seed, 250))))
        .collect();
    for (seed, t) in runs {
        let c = t.join().unwrap();
        std::println!("seed {seed}: {c:?}");
        total.send += c.send;
        total.land += c.land;
        total.claim += c.claim;
        total.deliver += c.deliver;
        total.refund += c.refund;
        total.activate += c.activate;
        total.refill += c.refill;
    }
    // The run has to actually exercise the money paths, or it proves nothing.
    assert!(total.send > 50 && total.land > 50, "{total:?}");
    assert!(
        total.claim > 0 && total.deliver > 0 && total.refund > 0,
        "{total:?}"
    );
    assert!(total.refill > 0 && total.activate > 0, "{total:?}");
}
