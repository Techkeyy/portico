import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Hex } from "viem";
import { connectEvm, discoverWallets, evmBalances, planBurn, sendBurn, type EvmWallet } from "../lib/evm";
import { fmtBase, fmtStellar, formatUnits, parseUnits } from "../lib/amounts";
import {
  BASE,
  IS_MAINNET,
  MAX_SEND6,
  MIN_RELAY,
  NETWORK,
  SOURCES,
  SOURCE_WORDS,
  portico,
  sourceByKey,
  type Source,
} from "../lib/config";
import { explainError } from "../lib/errors";
import { forgetPractice, practiceAddress } from "../lib/practice";
import { addressStatus, readQuote, setupState, type AddressStatus, type SetupState } from "../lib/stellar";
import { navigate } from "../router";
import { loadPrice, setupCharge, type Price } from "../sim";
import { Header } from "../ui/Header";
import { Machine, type MachineProps } from "../ui/Machine";
import { Action, CopyButton, Legend, money, shortAddr } from "../ui/bits";

type Door = "practice" | "wallet";

type Status = AddressStatus | "checking" | "error" | "empty";

const STATUS_WORDS: Record<Status, { text: string; tone: "ok" | "info" | "bad" | "wait" }> = {
  empty: { text: "Paste a Stellar address. It starts with G.", tone: "info" },
  checking: { text: "Checking the address on Stellar...", tone: "wait" },
  error: { text: "Could not check this address. Check your connection and try again.", tone: "bad" },
  invalid: { text: "That is not a valid Stellar address. Check for a missing or mistyped letter.", tone: "bad" },
  missing: { text: "Never used. Portico will open this account out of the payment.", tone: "ok" },
  no_usdc: {
    text: "This account exists but cannot hold USDC yet. The recipient opens that with one signature.",
    tone: "ok",
  },
  ready: {
    text: "This account can already hold USDC. The money goes straight to it and nothing is charged.",
    tone: "ok",
  },
  contract: { text: "This is a contract address. The money goes straight to it.", tone: "ok" },
};

function useStatus(address: string): Status {
  const [s, setS] = useState<Status>("empty");
  useEffect(() => {
    const a = address.trim();
    if (!a) return setS("empty");
    if (a.length !== 56) return setS(a.length >= 10 ? "invalid" : "empty");
    setS("checking");
    let live = true;
    addressStatus(a).then(
      (r) => live && setS(r),
      () => live && setS("error"),
    );
    return () => {
      live = false;
    };
  }, [address]);
  return s;
}

/** `cost` is what a setup takes. `charge` is what this payment will be charged: nothing when no setup is needed or possible. */
type Est = { cost: bigint; charge: bigint; receive: bigint; setup: SetupState; live: boolean } | null;

/** The contract's own quote when it is deployed, otherwise the same formula on Reflector's price. */
function useQuote(status: Status, address: string, amount7: bigint | null): Est {
  const [price, setPrice] = useState<Price | null>(null);
  const [est, setEst] = useState<Est>(null);
  useEffect(() => void loadPrice().then(setPrice), []);
  useEffect(() => {
    setEst(null);
    if (amount7 === null || (status !== "missing" && status !== "no_usdc")) return;
    let live = true;
    const t = setTimeout(async () => {
      if (portico()) {
        try {
          const q = await readQuote(address, amount7);
          if (live)
            return setEst({
              cost: q.charge,
              charge: q.canSetUp ? q.charge : 0n,
              receive: q.receive,
              setup: setupState(q, amount7),
              live: true,
            });
        } catch {
          /* fall back to the estimate */
        }
      }
      if (live && price) {
        const cost = setupCharge(price.price);
        const ok = cost < amount7;
        setEst({
          cost,
          charge: ok ? cost : 0n,
          receive: ok ? amount7 - cost : amount7,
          setup: ok ? "ok" : "too_small",
          live: false,
        });
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [status, address, amount7, price]);
  return est;
}

const WINDOWS: [number, string][] = [
  [600, "10 minutes (for testing)"],
  [86400, "1 day"],
  [259200, "3 days"],
  [604800, "7 days (the usual)"],
  [2592000, "30 days"],
];

export function Send() {
  const [door, setDoor] = useState<Door>(IS_MAINNET ? "wallet" : "practice");
  return (
    <>
      <Header />
      <main className="appmain">
        <div className="wrap">
          <h1 className="apph">Send a payment</h1>
          <p className="appsub">
            {IS_MAINNET
              ? "Pay a Stellar address that has never been used. This is real money."
              : "Pay a Stellar address that has never been used. Pick a door."}
          </p>
          {!IS_MAINNET && (
            <div role="tablist" aria-label="How to try it" className="door-tabs two">
              <button
                role="tab"
                type="button"
                id="d-practice"
                aria-selected={door === "practice"}
                aria-controls="d-panel"
                tabIndex={door === "practice" ? 0 : -1}
                onClick={() => setDoor("practice")}
              >
                <b>Try it with test money</b>
                <span>No wallet needed</span>
              </button>
              <button
                role="tab"
                type="button"
                id="d-wallet"
                aria-selected={door === "wallet"}
                aria-controls="d-panel"
                tabIndex={door === "wallet" ? 0 : -1}
                onClick={() => setDoor("wallet")}
              >
                <b>Use my wallet</b>
                <span>USDC on {SOURCE_WORDS}</span>
              </button>
            </div>
          )}
          <div
            id="d-panel"
            role={IS_MAINNET ? undefined : "tabpanel"}
            aria-labelledby={IS_MAINNET ? undefined : `d-${door}`}
          >
            {door === "practice" ? <Practice /> : <WalletDoor />}
          </div>
        </div>
      </main>
    </>
  );
}

/** Up to the next whole cent, 7 decimals. */
const roundUpCents = (v: bigint) => ((v + 99_999n) / 100_000n) * 100_000n;

function quoteLine(est: Est): string {
  if (!est) return "Working out the setup cost...";
  if (est.setup === "ok")
    return `Setup takes ${money(est.charge, "up")} USDC, so they receive ${money(est.receive)} USDC.`;
  return est.setup === "too_small"
    ? `Setup takes ${money(est.cost, "up")} USDC, more than this payment can cover.`
    : "No setup is possible right now.";
}

function Preview({ status, sent, est }: { status: Status; sent: bigint | null; est: Est }) {
  const lit = status === "no_usdc" || status === "ready" || status === "contract";
  const columns = status === "ready" || status === "contract" ? 2 : lit ? 1 : 0;
  const props: MachineProps = {
    columns,
    lamp: lit,
    parcel: "far",
    door: "shut",
    sky: 0.1,
    label: lit ? "The address exists, so the lamp is lit." : "The address does not exist yet, so the lamp is off.",
  };
  return (
    <aside className="side" aria-label="Preview">
      <div className="mcard">
        <Machine {...props} />
      </div>
      <Legend columns={columns} lamp={lit} />
      <div className="readouts">
        <div>
          <span className="rl">Sent</span>
          <b className="num">
            {sent === null ? "..." : money(sent)}
            <small> USDC</small>
          </b>
        </div>
        <div>
          <span className="rl">Setup</span>
          <b className="num">
            {est?.setup === "ok"
              ? money(est.charge, "up")
              : est || status === "ready" || status === "contract"
                ? "None"
                : "..."}
          </b>
        </div>
        <div className="got">
          <span className="rl">Received</span>
          <b className="num">
            {est
              ? est.setup === "ok" || est.setup === "not_needed"
                ? money(est.receive)
                : "0.00"
              : status === "ready" || status === "contract"
                ? sent === null
                  ? "..."
                  : money(sent)
                : "..."}
          </b>
        </div>
      </div>
      <p className="hint">
        {est
          ? est.live
            ? "Quote from the Portico contract."
            : "Estimated from Reflector's price. The contract's own quote replaces this once it is live."
          : "The numbers appear once the address is checked."}
      </p>
    </aside>
  );
}

/* ---------- door 1: test money ---------- */

function Practice() {
  const [addr, setAddr] = useState(() => practiceAddress());
  const status = useStatus(addr);
  const est = useQuote(status, addr, 10_000_000n);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const send = async () => {
    setBusy(true);
    setMsg("Sending 1 test USDC from Base. This takes a moment.");
    try {
      const r = await fetch("/api/practice", { method: "POST", body: JSON.stringify({ to: addr }) });
      const j = (await r.json()) as { burn?: string; error?: string };
      if (r.ok && j.burn) return navigate(`/pay/${j.burn}`);
      setMsg(j.error ?? "That did not work. Try again in a moment.");
    } catch (e) {
      setMsg(explainError(e));
    }
    setBusy(false);
  };
  const fresh = () => {
    forgetPractice();
    setAddr(practiceAddress());
  };
  const why = !portico()
    ? "Portico's contract is not live on testnet yet, so practice payments are switched off in this build."
    : status === "checking"
      ? "Checking your practice address first."
      : status !== "missing"
        ? "Practice payments go to a new address only. Make a new practice address below."
        : null;
  return (
    <div className="appgrid">
      <div className="panel">
        <section className="step open" aria-labelledby="p1">
          <h2 id="p1">
            <span className="sn">1</span>Who gets it
          </h2>
          <p>
            You play both sides. This is a throwaway Stellar address kept only in this browser. It has never been used,
            which is exactly what Portico is for.
          </p>
          <p className="addrline">
            <code>{shortAddr(addr)}</code>
            <CopyButton text={addr} label="practice address" />
          </p>
          <p className={`status ${STATUS_WORDS[status].tone}`} role="status">
            {STATUS_WORDS[status].text}
          </p>
          {status !== "missing" && status !== "checking" && (
            <button type="button" className="btn ghost sm" onClick={fresh}>
              Make a new practice address
            </button>
          )}
        </section>
        <section className="step open" aria-labelledby="p2">
          <h2 id="p2">
            <span className="sn">2</span>How much
          </h2>
          <p>
            Practice payments are always <b>1 test USDC</b>. It is test money with no value.
          </p>
          <p className="muted">
            {est
              ? `The setup takes about ${money(est.charge, "up")} USDC, so ${money(est.receive)} USDC waits for you.`
              : "The setup cost appears once your address is checked."}
          </p>
        </section>
        <section className="step open" aria-labelledby="p3">
          <h2 id="p3">
            <span className="sn">3</span>Send it
          </h2>
          <p>
            We send the test USDC from Base. Then you claim it on the next page with one signature, from the practice
            key in this browser.
          </p>
          <Action onClick={send} why={busy ? "Sending, one moment." : why}>
            {busy ? "Sending..." : "Send 1 test USDC to myself"}
          </Action>
          <p className="live" role="status" aria-live="polite">
            {msg}
          </p>
        </section>
      </div>
      <Preview status={status} sent={10_000_000n} est={est} />
    </div>
  );
}

/* ---------- door 2: my wallet ---------- */

function WalletDoor() {
  const [wallets, setWallets] = useState<EvmWallet[] | null>(null);
  const [w, setW] = useState<EvmWallet | null>(null);
  const [acct, setAcct] = useState<Hex | null>(null);
  const [src, setSrc] = useState<Source>(BASE);
  const [bal, setBal] = useState<{ usdc: bigint; eth: bigint } | null>(null);
  // Balances are for the chain picked last. An answer for an earlier pick is dropped.
  const balFor = useRef<string>("");
  const loadBal = useCallback(async (a: Hex, s: Source) => {
    balFor.current = s.key;
    const b = await evmBalances(a, s).catch(() => null);
    if (balFor.current === s.key) setBal(b);
  }, []);
  const [step, setStep] = useState(1);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("5");
  const [maxSetup, setMaxSetup] = useState("");
  const [touched, setTouched] = useState(false);
  const [win, setWin] = useState(604800);
  const [refundTo, setRefundTo] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const target = to.trim();
  const status = useStatus(target);
  const amount6 = useMemo(() => {
    try {
      const v = parseUnits(amt, 6);
      return v > 0n ? v : null;
    } catch {
      return null;
    }
  }, [amt]);
  const amount7 = amount6 === null ? null : amount6 * 10n;
  const est = useQuote(status, target, amount7);

  useEffect(() => void discoverWallets().then(setWallets), []);
  useEffect(() => {
    if (est && !touched && est.charge > 0n) setMaxSetup(formatUnits(roundUpCents(est.charge * 2n), 7, 2));
  }, [est, touched]);

  const connect = useCallback(
    async (x: EvmWallet) => {
      try {
        setMsg("");
        const a = await connectEvm(x, src);
        setW(x);
        setAcct(a);
        await loadBal(a, src);
      } catch (e) {
        setMsg(explainError(e));
      }
    },
    [src, loadBal],
  );

  // A new chain: show what this wallet holds there. The wallet itself switches when paying.
  const pick = async (s: Source) => {
    setSrc(s);
    setBal(null);
    setMsg("");
    balFor.current = s.key;
    if (acct) await loadBal(acct, s);
  };

  const goes = status === "missing" || status === "no_usdc" || status === "ready" || status === "contract";
  const whyWho = !target
    ? "Paste the recipient's Stellar address first."
    : status === "checking"
      ? "Checking the address."
      : !goes
        ? STATUS_WORDS[status].text
        : null;
  const maxOk = (() => {
    try {
      return parseUnits(maxSetup || "0", 7);
    } catch {
      return null;
    }
  })();
  // An existing account with too little XLM for a USDC line needs a top-up too.
  const needsSetup = status === "missing" || (status === "no_usdc" && est !== null && est.setup !== "not_needed");
  const quoting = (status === "missing" || status === "no_usdc") && est === null;
  const whyHow =
    amount6 === null
      ? "Enter an amount above zero, like 5 or 12.50."
      : MAX_SEND6 !== null && amount6 > MAX_SEND6
        ? `Payments are limited to ${fmtBase(MAX_SEND6)} USDC for now, because the contract has not been audited.`
        : maxOk === null
          ? "Enter the most the setup may take as a number, like 1.00."
          : est?.setup === "too_small"
            ? `This is too small to cover its own setup. Send more than ${money(est.cost, "up")} USDC.`
            : est?.setup === "unavailable"
              ? "Portico cannot open accounts right now, so this payment would only wait. Try again in a few minutes."
              : quoting
                ? "Working out the setup cost."
                : needsSetup && est && maxOk < est.charge
                  ? `The setup takes ${money(est.charge, "up")} USDC, which is more than your limit. Raise the limit.`
                  : refundTo && !/^0x[0-9a-fA-F]{40}$/.test(refundTo.trim())
                    ? "The refund address must be a wallet address starting with 0x."
                    : null;
  const whyPay = !portico()
    ? `Portico's contract is not live on ${NETWORK} yet, so payments are switched off in this build.`
    : !acct
      ? "Connect your wallet first."
      : bal && amount6 !== null && bal.usdc < amount6
        ? `You have ${fmtBase(bal.usdc)} USDC on ${src.name}, which is less than this payment.`
        : busy
          ? "Waiting for your wallet."
          : null;

  const pay = async () => {
    if (!w || !acct || amount6 === null || maxOk === null) return;
    setBusy(true);
    try {
      setMsg("Preparing the payment...");
      const plan = await planBurn(
        { to: target, amount6, maxCharge7: needsSetup ? maxOk : 0n, window: win, refundEvm: refundTo.trim() || null },
        src,
      );
      setMsg("Confirm in your wallet.");
      navigate(`/pay/${await sendBurn(w, acct, plan, src)}?from=${src.key}`);
    } catch (e) {
      setMsg(explainError(e));
      setBusy(false);
    }
  };

  const sum = (n: number, title: string, text: string) => (
    <div className="stepsum">
      <h2>
        <span className="sn done">{n}</span>
        {title}
      </h2>
      <p>{text}</p>
      <button type="button" className="btn quiet" onClick={() => setStep(n)}>
        Change
      </button>
    </div>
  );

  return (
    <div className="appgrid">
      <div className="panel">
        {step === 1 ? (
          <section className="step open" aria-labelledby="w1">
            <h2 id="w1">
              <span className="sn">1</span>Who gets it
            </h2>
            <label htmlFor="to" className="fl">
              Their Stellar address
            </label>
            <input
              id="to"
              className="field mono"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="G..."
              autoComplete="off"
              spellCheck={false}
              aria-describedby="to-s"
            />
            <p id="to-s" className={`status ${STATUS_WORDS[status].tone}`} role="status">
              {STATUS_WORDS[status].text}
            </p>
            <Action onClick={() => setStep(2)} why={whyWho}>
              Continue
            </Action>
          </section>
        ) : (
          sum(1, "Who gets it", shortAddr(target))
        )}

        {step === 2 ? (
          <section className="step open" aria-labelledby="w2">
            <h2 id="w2">
              <span className="sn">2</span>How much
            </h2>
            <label htmlFor="amt2" className="fl">
              Amount (USDC)
            </label>
            <input
              id="amt2"
              className="field"
              inputMode="decimal"
              value={amt}
              onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, "").slice(0, 12))}
              aria-invalid={amount6 === null}
            />
            {needsSetup && (
              <>
                <p className="quoteline">{quoteLine(est)}</p>
                <label htmlFor="max" className="fl">
                  The most the setup may take (USDC)
                </label>
                <input
                  id="max"
                  className="field"
                  inputMode="decimal"
                  value={maxSetup}
                  onChange={(e) => {
                    setTouched(true);
                    setMaxSetup(e.target.value.replace(/[^0-9.]/g, "").slice(0, 12));
                  }}
                />
                <p className="hint">
                  If the price moves and the setup would cost more than this, nothing is charged and the money waits in
                  full.
                </p>
              </>
            )}
            <label htmlFor="win" className="fl">
              How long they have to claim
            </label>
            <select id="win" className="field" value={win} onChange={(e) => setWin(Number(e.target.value))}>
              {WINDOWS.map(([s, l]) => (
                <option key={s} value={s}>
                  {l}
                </option>
              ))}
            </select>
            <label htmlFor="ref" className="fl">
              Where it goes back if they never claim (optional)
            </label>
            <input
              id="ref"
              className="field mono"
              value={refundTo}
              onChange={(e) => setRefundTo(e.target.value)}
              placeholder="0x... , or leave empty for the wallet you pay from"
              autoComplete="off"
              spellCheck={false}
            />
            {amount6 !== null && amount7! < MIN_RELAY && (
              <p className="hint">
                Under {fmtStellar(MIN_RELAY)} USDC our helper will not submit the steps for you. Anyone can still submit
                them.
              </p>
            )}
            <Action onClick={() => setStep(3)} why={whyHow}>
              Continue
            </Action>
          </section>
        ) : step > 2 ? (
          sum(
            2,
            "How much",
            `${amt} USDC${est && needsSetup ? `, they receive ${money(est.receive)}` : ""}, ${WINDOWS.find(([s]) => s === win)?.[1] ?? ""}`,
          )
        ) : (
          <div className="stepsum off">
            <h2>
              <span className="sn">2</span>How much
            </h2>
          </div>
        )}

        {step === 3 ? (
          <section className="step open" aria-labelledby="w3">
            <h2 id="w3">
              <span className="sn">3</span>Pay
            </h2>
            {SOURCES.length > 1 && (
              <>
                <label htmlFor="from" className="fl">
                  Pay from
                </label>
                <select
                  id="from"
                  className="field"
                  value={src.key}
                  onChange={(e) => void pick(sourceByKey(e.target.value) ?? BASE)}
                  disabled={busy}
                >
                  {SOURCES.map((s) => (
                    <option key={s.key} value={s.key}>
                      USDC on {s.name}
                    </option>
                  ))}
                </select>
              </>
            )}
            {!acct ? (
              <>
                <p>Connect the wallet that holds your USDC on {src.name}. It is used to pay and nothing else.</p>
                {wallets === null && <p className="muted">Looking for wallets in this browser...</p>}
                {wallets && wallets.length === 0 && (
                  <p className="status bad">
                    No wallet was found in this browser. Install one, such as MetaMask or Rabby, then reload this page.
                  </p>
                )}
                <div className="wlist">
                  {wallets?.map((x) => (
                    <button key={x.uuid} type="button" className="btn ghost" onClick={() => connect(x)}>
                      {x.icon && <img src={x.icon} alt="" width="24" height="24" />}Connect {x.name}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="status ok">
                Connected: <code>{shortAddr(acct)}</code>
                {bal && (
                  <>
                    {" "}
                    &middot; {fmtBase(bal.usdc)} USDC &middot; {formatUnits(bal.eth, 18, 3).slice(0, 7)} ETH
                  </>
                )}
              </p>
            )}
            {bal && bal.eth === 0n && (
              <p className="hint">
                This wallet has no ETH on {src.name}. Some wallets, such as MetaMask, may cover the fee. Others will ask
                you to add a little ETH.
              </p>
            )}
            <Action onClick={pay} why={whyPay}>{`Pay ${amt || "0"} USDC`}</Action>
            <p className="live" role="status" aria-live="polite">
              {msg}
            </p>
          </section>
        ) : (
          <div className="stepsum off">
            <h2>
              <span className="sn">3</span>Pay
            </h2>
          </div>
        )}
      </div>
      <Preview status={goes ? status : "empty"} sent={amount7} est={est} />
    </div>
  );
}
