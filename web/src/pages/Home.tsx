import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "../router";
import { parseUnits } from "../lib/amounts";
import {
  MESSENGER,
  PORTICO,
  REFLECTOR,
  TRANSMITTER,
  USDC_CONTRACT,
  EXPLORER_STELLAR,
  IS_MAINNET,
  MAX_SEND6,
  SOURCE_WORDS,
  proofChain,
  NETWORK,
  PROOF_STELLAR,
  portico,
} from "../lib/config";
import { PROOFS, STILL_TO_PROVE } from "../proof";
import { ago, loadPrice, loadQuote, simulate, type DemoQuote, type Price } from "../sim";
import { skyWord } from "../sky";
import { Header, REPO } from "../ui/Header";
import { Machine, type MachineProps } from "../ui/Machine";
import { Action, CopyButton, Legend, Reveal, Words, money, reduced, shortAddr } from "../ui/bits";

/* ---------- the working machine in the hero ---------- */

type Mode = "portico" | "plain";
type Frame = { props: Omit<MachineProps, "label" | "sky"> & { sky?: number }; line: string };

const FRAMES: Record<Mode, Frame[]> = {
  portico: [
    { props: { columns: 0, lamp: false, parcel: "far", door: "shut" }, line: "The payment leaves the sender's chain." },
    { props: { columns: 0, lamp: false, parcel: "near", door: "shut" }, line: "Circle confirms it is real." },
    {
      props: { columns: 0, lamp: false, parcel: "step", door: "shut" },
      line: "It lands at Portico. No account exists yet.",
    },
    {
      props: { columns: 1, lamp: true, parcel: "step", door: "shut" },
      line: "Portico opens their account. The lamp lights and the money waits.",
    },
    { props: { columns: 2, lamp: true, parcel: "step", door: "shut" }, line: "They sign once. Their USDC line opens." },
    {
      props: { columns: 3, lamp: true, parcel: "inside", door: "open", sky: 0.1 },
      line: "The money goes in. It is theirs.",
    },
  ],
  plain: [
    { props: { columns: 0, lamp: false, parcel: "far", door: "shut" }, line: "The payment leaves the sender's chain." },
    { props: { columns: 0, lamp: false, parcel: "near", door: "shut" }, line: "Circle confirms it is real." },
    {
      props: { columns: 0, lamp: false, parcel: "step", door: "shut" },
      line: "It arrives at an address that has no account.",
    },
    {
      props: { columns: 0, lamp: false, parcel: "step", door: "shut", refused: true },
      line: "There is nowhere to put it. Stellar refuses it.",
    },
    {
      props: { columns: 0, lamp: false, parcel: "home", door: "shut", refused: true },
      line: "Nothing arrived. Somebody has to fund the address first.",
    },
  ],
};

function useDemo(mode: Mode) {
  const [frame, setFrame] = useState(() => (reduced() ? FRAMES[mode].length - 1 : 0));
  const [run, setRun] = useState(0);
  useEffect(() => {
    const last = FRAMES[mode].length - 1;
    if (reduced()) {
      setFrame(last);
      return;
    }
    setFrame(0);
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      setFrame(i);
      if (i >= last) clearInterval(id);
    }, 1500);
    return () => clearInterval(id);
  }, [mode, run]);
  return { frame, replay: () => setRun((n) => n + 1) };
}

function usePrice() {
  const [price, setPrice] = useState<Price | null>(null);
  useEffect(() => {
    let live = true;
    const go = () => void loadPrice().then((p) => live && setPrice(p));
    // The Stellar SDK is large. Read the price once the page has settled, not before.
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: object) => number })
      .requestIdleCallback;
    const t = idle ? idle(go, { timeout: 2500 }) : window.setTimeout(go, 1200);
    return () => {
      live = false;
      if (!idle) clearTimeout(t);
    };
  }, []);
  return price;
}

const PRESETS = ["1", "5", "25", "100"];

/** The money lands either way. It waits untouched, and goes back when the window closes. */
const NO_SETUP = {
  too_small: "This is too small to cover its own setup. It would wait in full, then go back to the sender.",
  unavailable: "Portico cannot open accounts right now. The money would wait in full until it can, or go back.",
};

function HeroMachine({ boxRef }: { boxRef: React.RefObject<HTMLDivElement | null> }) {
  const [mode, setMode] = useState<Mode>("portico");
  const [amount, setAmount] = useState("5");
  const price = usePrice();
  const { frame, replay } = useDemo(mode);
  const [quote, setQuote] = useState<DemoQuote | null>(null);

  const sent = useMemo(() => {
    try {
      const v = parseUnits(amount || "0", 7);
      return v > 0n && v <= 1_000_000_0000000n ? v : null;
    } catch {
      return null;
    }
  }, [amount]);

  useEffect(() => {
    setQuote(null);
    if (sent === null || !portico()) return;
    const t = setTimeout(() => void loadQuote(sent).then(setQuote), 300);
    return () => clearTimeout(t);
  }, [sent]);

  const sim = sent !== null && price ? simulate(sent, price.price) : null;
  const q: DemoQuote | null =
    quote ??
    (sim
      ? { charge: sim.charge, receive: sim.receive, canSetUp: sim.canSetUp, state: sim.canSetUp ? "ok" : "too_small" }
      : null);
  const f = FRAMES[mode][Math.min(frame, FRAMES[mode].length - 1)];
  const done = frame >= FRAMES[mode].length - 1;
  const noSetup = mode === "portico" && q !== null && !q.canSetUp && sent !== null;

  const props: MachineProps = {
    ...f.props,
    sky: f.props.sky ?? 0.1,
    label: `${mode === "portico" ? "Through Portico" : "Plain transfer"}: ${f.line}`,
    ...(noSetup && done
      ? { columns: 0 as const, lamp: false, parcel: "step" as const, door: "shut" as const, refused: false }
      : {}),
  };
  const showSetup = mode === "portico" && q ? money(q.charge, "up") : mode === "plain" ? "None" : "...";
  const showGot = mode === "plain" ? "0.00" : q ? (q.canSetUp ? money(q.receive) : "0.00") : "...";
  const label = !price
    ? "Simulation, reading the live price"
    : price.source === "reflector"
      ? quote
        ? "Simulation, live quote"
        : "Simulation, live price"
      : "Simulation, reference price";

  return (
    <div className="mpanel" ref={boxRef} id="machine">
      <div className="mpanel-top">
        <div role="radiogroup" aria-label="How the payment is sent" className="seg">
          <button type="button" role="radio" aria-checked={mode === "plain"} onClick={() => setMode("plain")}>
            Plain transfer
          </button>
          <button type="button" role="radio" aria-checked={mode === "portico"} onClick={() => setMode("portico")}>
            Portico
          </button>
        </div>
        <span className="simtag">{label}</span>
      </div>
      <Machine {...props} />
      <p className="mline" aria-live="polite">
        {noSetup && done ? NO_SETUP[q?.state === "unavailable" ? "unavailable" : "too_small"] : f.line}
      </p>
      <Legend columns={props.columns} lamp={props.lamp} />
      <div className="readouts" role="group" aria-label="The numbers for this payment">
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
            {showSetup}
            {mode === "portico" && q && <small> USDC</small>}
          </b>
        </div>
        <div className="got">
          <span className="rl">Received</span>
          <b className="num">
            {showGot}
            <small> USDC</small>
          </b>
        </div>
      </div>
      <div className="amountrow">
        <label htmlFor="amt" className="rl">
          Amount to send
        </label>
        <div className="amtctl">
          <input
            id="amt"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, "").slice(0, 9))}
            aria-invalid={sent === null}
            aria-describedby="amt-hint"
          />
          <span className="unit">USDC</span>
          <div className="presets" role="group" aria-label="Quick amounts">
            {PRESETS.map((p) => (
              <button type="button" key={p} aria-pressed={amount === p} onClick={() => setAmount(p)}>
                {p}
              </button>
            ))}
          </div>
        </div>
        <p id="amt-hint" className="hint">
          {sent === null
            ? "Enter an amount above zero, like 5 or 12.50."
            : quote
              ? "This is the Portico contract\u0027s own quote for a new address."
              : price?.source === "reflector"
                ? `Uses Reflector's XLM price from ${ago(Math.max(0, Date.now() / 1000 - price.time))}, with the same formula as the contract.`
                : price
                  ? "Reflector could not be reached, so this uses a reference price of 0.15 USD per XLM."
                  : "Reading Reflector's XLM price."}
        </p>
        <button type="button" className="btn ghost sm replay" onClick={replay}>
          Play again
        </button>
      </div>
    </div>
  );
}

/* ---------- 01 the problem ---------- */

const DOORS = [
  {
    id: "plain",
    name: "A normal transfer",
    machine: { columns: 0, lamp: false, parcel: "home", door: "shut", refused: true } as const,
    head: "It cannot land.",
    body: "You send 5 USDC to a new Stellar address. Stellar will not let an address hold USDC until it has opened a USDC line, and it cannot open one until it holds some XLM. The payment cannot be completed.",
    rows: [
      ["Who funds the address first", "Somebody has to, before you send"],
      ["What the recipient signs", "Nothing yet, it cannot get that far"],
      ["If nobody comes", "Nothing arrives"],
    ],
  },
  {
    id: "forwarder",
    name: "Circle's own forwarder",
    machine: { columns: 0, lamp: false, parcel: "near", door: "shut", refused: true } as const,
    head: "It still needs a ready address.",
    body: "Circle can do the last step for you, but it pays into the address exactly as you gave it. It does not open the account or the USDC line, so a new address still cannot take the money.",
    rows: [
      ["Who funds the address first", "Somebody has to, before you send"],
      ["What the recipient signs", "Nothing yet, it cannot get that far"],
      ["If nobody comes", "Nothing arrives"],
    ],
  },
  {
    id: "portico",
    name: "Portico",
    machine: { columns: 3, lamp: true, parcel: "inside", door: "open" } as const,
    head: "It lands, waits and arrives.",
    body: "The payment lands in Portico instead. Portico opens the new account out of the payment, holds the USDC, and the recipient signs once to open the USDC line and receive it. The sender sees the setup cost before sending and sets the most it may take.",
    rows: [
      ["Who funds the address first", "Nobody. The payment does"],
      ["What the recipient signs", "One signature"],
      ["If nobody comes", "It goes back to the sender, minus the setup cost"],
    ],
  },
] as const;

function Problem() {
  const [i, setI] = useState(2);
  const d = DOORS[i];
  return (
    <section className="sec marble" id="problem" aria-labelledby="h-problem">
      <div className="wrap">
        <Reveal>
          <p className="eyebrow">
            <span className="num-badge">I</span>The problem
          </p>
          <h2 id="h-problem">A new address can't hold USDC.</h2>
          <p className="leadp">
            A Stellar address needs a little XLM before it exists, and a USDC line before it can hold USDC. A brand new
            address has neither, and somebody has to fund it first. Here is the same 5 USDC payment through three doors.
          </p>
        </Reveal>
        <div className="doors">
          <div role="tablist" aria-label="Three ways to send the same payment" className="door-tabs">
            {DOORS.map((x, n) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                id={`tab-${x.id}`}
                aria-selected={n === i}
                aria-controls="door-panel"
                tabIndex={n === i ? 0 : -1}
                onClick={() => setI(n)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") setI((i + 1) % 3);
                  if (e.key === "ArrowLeft") setI((i + 2) % 3);
                }}
              >
                <span className="dn">{n + 1}</span>
                {x.name}
              </button>
            ))}
          </div>
          <div id="door-panel" role="tabpanel" aria-labelledby={`tab-${d.id}`} className="door-panel">
            <div className="door-pic">
              <Machine {...d.machine} sky={0.15} label={`${d.name}: ${d.head}`} tone="normal" />
            </div>
            <div className="door-text">
              <h3>{d.head}</h3>
              <p>{d.body}</p>
              <dl className="facts">
                {d.rows.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 02 how it works ---------- */

const STEPS = [
  {
    n: 1,
    t: "Pay from your chain",
    d: `Send USDC from a wallet on ${SOURCE_WORDS}. You give the recipient's Stellar address and the most the setup may take.`,
    icon: "coin",
  },
  {
    n: 2,
    t: "Circle confirms",
    d: "Circle checks that the payment is real and signs it. Portico cannot skip or speed up this step.",
    icon: "seal",
  },
  {
    n: 3,
    t: "Portico opens the account",
    d: "Anyone can submit the landing. Portico sends the new address its first 2 XLM out of the payment and holds the rest.",
    icon: "door",
  },
  {
    n: 4,
    t: "They sign once",
    d: "The recipient opens a link and taps Claim. One signature opens the USDC line and the money arrives.",
    icon: "pen",
  },
] as const;

function StepIcon({ k }: { k: (typeof STEPS)[number]["icon"] }) {
  const p = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 3,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" {...p}>
      {k === "coin" && (
        <>
          <circle cx="24" cy="24" r="17" />
          <path d="M24 14v20M30 19c-1-4-11-4-11 1 0 6 12 3 12 9 0 5-10 5-12 1" />
        </>
      )}
      {k === "seal" && (
        <>
          <circle cx="24" cy="22" r="13" />
          <path d="m17 22 5 5 9-10M17 35l-3 9 10-4 10 4-3-9" />
        </>
      )}
      {k === "door" && (
        <>
          <path d="M6 20 24 7l18 13M10 20v21M24 20v21M38 20v21M5 41h38" />
        </>
      )}
      {k === "pen" && (
        <>
          <path d="m8 40 2-9L33 8l7 7-23 23zM28 13l7 7M8 40h32" />
        </>
      )}
    </svg>
  );
}

function How() {
  return (
    <section className="sec stone" id="how" aria-labelledby="h-how">
      <div className="wrap">
        <Reveal>
          <p className="eyebrow">
            <span className="num-badge">II</span>How it works
          </p>
          <h2 id="h-how">Four steps, one road.</h2>
        </Reveal>
        <Reveal>
          <ol className="road">
            {STEPS.map((s) => (
              <li key={s.n} style={{ ["--k" as string]: s.n }}>
                <span className="node">
                  <StepIcon k={s.icon} />
                </span>
                <span className="stepno">Step {s.n}</span>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </li>
            ))}
          </ol>
        </Reveal>
        <Reveal>
          <p className="src">
            The setup is paid out of the payment, so the recipient never needs XLM first. It is quoted before you send,
            and you set the most it may take.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 03 if nobody comes ---------- */

const WINDOW_DAYS = 7;

function Night() {
  const [v, setV] = useState(35);
  const t = v / 100;
  const night = t >= 0.95;
  const day = Math.min(WINDOW_DAYS, Math.floor(t * WINDOW_DAYS) + 1);
  const sw = skyWord(t);
  const props: MachineProps = {
    columns: 1,
    lamp: true,
    parcel: night ? "home" : "step",
    door: "shut",
    sky: t,
    label: night
      ? "Night. The parcel has gone back to the sender."
      : `The ${sw}. The parcel waits on the step for the recipient.`,
  };
  return (
    <section className="sec night" id="window" aria-labelledby="h-window">
      <div className="wrap split2">
        <div>
          <Reveal>
            <p className="eyebrow">
              <span className="num-badge">III</span>If nobody comes
            </p>
            <h2 id="h-window">Night falls. It comes back.</h2>
            <p className="leadp">
              The sender chooses how long the recipient has: from 10 minutes to 30 days, and 7 days if they do not
              choose. The sky is that window. Drag it from morning to night.
            </p>
          </Reveal>
          <Reveal>
            <div className="slider">
              <label htmlFor="sky-range" className="rl">
                Time since the payment arrived (example: a 7 day window)
              </label>
              <input
                id="sky-range"
                type="range"
                min={0}
                max={100}
                value={v}
                onChange={(e) => setV(Number(e.target.value))}
                aria-valuetext={night ? "Night, the window is over" : `Day ${day} of ${WINDOW_DAYS}, ${sw}`}
              />
              <div className="ticks" aria-hidden="true">
                <span>Arrives</span>
                <span>Dusk</span>
                <span>Night</span>
              </div>
            </div>
            <div className="sky-say" aria-live="polite">
              <h3>{night ? "The window has closed." : `Day ${day} of ${WINDOW_DAYS}, ${sw}.`}</h3>
              {night ? (
                <p>
                  Anyone can send the parcel back to the sender, and our server checks once a day and does it. A claim
                  made before that still works. What the setup already spent is not returned: that XLM stays with the
                  recipient, so the sender gets the payment back minus the setup charge. If the setup never happened,
                  the sender gets everything back.
                </p>
              ) : (
                <p>
                  The recipient can claim with one signature. Until the deadline nothing can send the money back, not
                  even us.
                </p>
              )}
            </div>
          </Reveal>
        </div>
        <Reveal>
          <div className="mcard dark">
            <Machine {...props} />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 04 who can touch the money ---------- */

function Trust() {
  return (
    <section className="sec marble" id="trust" aria-labelledby="h-trust">
      <div className="wrap">
        <Reveal>
          <p className="eyebrow">
            <span className="num-badge">IV</span>Who can touch the money
          </p>
          <h2 id="h-trust">Two people. No one else.</h2>
          <p className="leadp">
            Waiting money can only go to the recipient, or back to the sender's refund address. There is no admin key,
            no pause button, no upgrade, and no function that withdraws waiting money.
          </p>
        </Reveal>
        <div className="trio">
          <Reveal className="card">
            <h3>The recipient</h3>
            <p>Claims with one signature, any time until somebody sends the money back.</p>
          </Reveal>
          <Reveal className="card">
            <h3>The sender's refund address</h3>
            <p>
              Gets the money back after the deadline. You can name it when you pay, or it defaults to the wallet you
              paid from.
            </p>
          </Reveal>
          <Reveal className="card none">
            <h3>Nobody else</h3>
            <p>Not the people who built Portico. The rules are fixed when the contract is created.</p>
          </Reveal>
        </div>
        <Reveal>
          <h3 className="sub">What you do trust</h3>
          <div className="trio">
            <div className="card plain">
              <h4>Circle's confirmation</h4>
              <p>Portico believes Circle when it says the USDC was burned on the sender's chain.</p>
            </div>
            <div className="card plain">
              <h4>Reflector's price</h4>
              <p>
                The setup charge uses Reflector's XLM price. If the price is old or missing, Portico skips the setup and
                the money waits in full.
              </p>
            </div>
            <div className="card plain">
              <h4>Somebody submitting</h4>
              <p>
                Someone has to send the transactions. Anyone can. We run a relayer that does it by default, and opening
                an account pays it a small tip.
              </p>
            </div>
          </div>
          <p className="src">One more honest limit: a recipient can keep the XLM from the setup and never claim.</p>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- 05 proof ---------- */

function Proof() {
  return (
    <section className="sec stone" id="proof" aria-labelledby="h-proof">
      <div className="wrap">
        <Reveal>
          <p className="eyebrow">
            <span className="num-badge">V</span>Proof
          </p>
          <h2 id="h-proof">Only what happened on the chain.</h2>
          <p className="leadp">
            Each card links to real testnet transactions you can open yourself. These are our own tests, with test
            money.
          </p>
        </Reveal>
        {PROOFS.length === 0 ? (
          <Reveal>
            <div className="empty">
              <b>Nothing recorded yet.</b>
              <p>This list stays empty until real payments exist.</p>
            </div>
          </Reveal>
        ) : (
          <div className="proofs">
            {PROOFS.map((p) => (
              <article className="card proofcard" key={p.title}>
                <h4>{p.title}</h4>
                <p>{p.shows}</p>
                {p.sent && (
                  <dl className="facts">
                    <div>
                      <dt>Sent</dt>
                      <dd>{p.sent} USDC</dd>
                    </div>
                    <div>
                      <dt>Setup</dt>
                      <dd>{p.setup} USDC</dd>
                    </div>
                    <div>
                      <dt>{p.returned ? "Came back" : "Received"}</dt>
                      <dd>{p.returned ?? p.received} USDC</dd>
                    </div>
                  </dl>
                )}
                {p.facts && (
                  <ul className="pf">
                    {p.facts.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                )}
                <p className="links">
                  {p.burnTx && (
                    <a
                      href={`${proofChain(p.chain).explorer}/tx/${p.burnTx}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Payment on {proofChain(p.chain).name}
                    </a>
                  )}
                  {p.stellarTx && (
                    <a href={`${PROOF_STELLAR}/tx/${p.stellarTx}`} target="_blank" rel="noopener noreferrer">
                      Landing on Stellar
                    </a>
                  )}
                  {p.claimTx && (
                    <a href={`${PROOF_STELLAR}/tx/${p.claimTx}`} target="_blank" rel="noopener noreferrer">
                      Claim on Stellar
                    </a>
                  )}
                  {p.refundTx && (
                    <a href={`${PROOF_STELLAR}/tx/${p.refundTx}`} target="_blank" rel="noopener noreferrer">
                      Refund on Stellar
                    </a>
                  )}
                  {p.mintTx && (
                    <a
                      href={`${proofChain(p.chain).explorer}/tx/${p.mintTx}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Back on {proofChain(p.chain).name}
                    </a>
                  )}
                </p>
              </article>
            ))}
          </div>
        )}
        <Reveal>
          <h3 className="sub">Still to prove</h3>
          <ul className="todo">
            {STILL_TO_PROVE.map((s) => (
              <li key={s}>
                <span className="box" aria-hidden="true" />
                {s}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- questions, terminal, footer ---------- */

const QA: [string, string][] = [
  [
    "Does the recipient need XLM first?",
    "No. That is the point. Portico sends the new address its first XLM out of the payment, so the recipient only has to sign once.",
  ],
  [
    "What does the setup cost?",
    "A small part of the payment, quoted before you send. It covers 2 XLM for the new account, priced at Reflector's XLM rate plus 5%, and a 0.2 XLM tip for whoever submits the landing. You also set the most it may take. If the setup would cost more than that, or more than the payment is worth, Portico does not do it and the money waits in full.",
  ],
  [
    "What if the recipient already has a Stellar account?",
    "If it can already hold USDC, the money goes straight through and nothing is charged. If it exists but has no USDC line, Portico tops it up only as far as needed.",
  ],
  [
    "Is this real money?",
    IS_MAINNET
      ? `Yes. This build runs on mainnet. The contract has not been audited, so payments are limited to ${Number(MAX_SEND6) / 1e6} USDC. Send only what you can afford to lose.`
      : "No. This is a testnet build. Test USDC has no value, and nothing here touches mainnet.",
  ],
  [
    "Who can stop or change Portico?",
    "Nobody. The contract has no admin, no pause, no upgrade path and no withdraw function for waiting money. The setup charge goes into a pool that refills the XLM Portico hands out.",
  ],
  [
    "What if the price is stale?",
    "Portico skips the setup. The money waits unchanged, and if nobody claims it, it goes back in full.",
  ],
  [
    "Technical details: what is a USDC line?",
    "On Stellar an address must open a trustline to an asset before it can hold it. Portico's claim step opens it and delivers the money in the same transaction, which is why the recipient signs only once.",
  ],
];

function Questions() {
  return (
    <section className="sec marble" id="questions" aria-labelledby="h-q">
      <div className="wrap narrow">
        <Reveal>
          <h2 id="h-q">Questions</h2>
        </Reveal>
        <Reveal>
          <div className="qa">
            {QA.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const CMDS = [
  ["Get the code", "git clone https://github.com/Techkeyy/portico\ncd portico/web\nnpm install"],
  ["Run the site", "npm run dev"],
  ["Check it", "npm test\nnpm run build"],
] as const;

function Run() {
  return (
    <section className="sec night run" id="run" aria-labelledby="h-run">
      <div className="wrap narrow">
        <Reveal>
          <p className="eyebrow">
            <span className="num-badge">VI</span>Run it yourself
          </p>
          <h2 id="h-run">Don't take our word for it.</h2>
          <p className="leadp">
            The whole site and the contract are in the repository. Run the tests on your own machine.
          </p>
        </Reveal>
        {CMDS.map(([t, c]) => (
          <Reveal key={t}>
            <div className="term">
              <div className="term-bar">
                <span>{t}</span>
                <CopyButton text={c} label={t} />
              </div>
              <pre>
                <code>{c}</code>
              </pre>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Addr({ label, id }: { label: string; id: string }) {
  return (
    <li>
      <span className="al">{label}</span>
      <code title={id}>{shortAddr(id)}</code>
      <CopyButton text={id} label={`${label} address`} />
      <a
        href={`${EXPLORER_STELLAR}/contract/${id}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${label} on the explorer`}
      >
        Explorer
      </a>
    </li>
  );
}

function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-grid">
        <div>
          <p className="brand foot-brand">Portico</p>
          <p>
            Send USDC from {SOURCE_WORDS} to a Stellar address that has never been used.{" "}
            {IS_MAINNET ? "Mainnet. Real money, not audited." : "Testnet only. No real money."}
          </p>
          <p className="links">
            <a href={REPO} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>{" "}
            <a href={EXPLORER_STELLAR} target="_blank" rel="noopener noreferrer">
              Stellar Expert
            </a>{" "}
            <a href="https://developers.circle.com/cctp" target="_blank" rel="noopener noreferrer">
              Circle CCTP
            </a>
          </p>
        </div>
        <div>
          <h3>Contracts, Stellar {NETWORK}</h3>
          <ul className="addrs">
            {portico() ? (
              <Addr label="Portico" id={PORTICO} />
            ) : (
              <li>
                <span className="al">Portico</span>
                <span className="soon">Not deployed yet</span>
              </li>
            )}
            <Addr label="Circle transmitter" id={TRANSMITTER} />
            <Addr label="Circle messenger" id={MESSENGER} />
            <Addr label="USDC" id={USDC_CONTRACT} />
            <Addr label="Reflector price feed" id={REFLECTOR} />
          </ul>
        </div>
      </div>
    </footer>
  );
}

/* ---------- the page ---------- */

export function Home() {
  const box = useRef<HTMLDivElement | null>(null);
  const watch = useCallback(() => {
    box.current?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
    box.current?.querySelector<HTMLButtonElement>(".replay")?.click();
  }, []);
  return (
    <>
      <a className="skip" href="#problem">
        Skip to the content
      </a>
      <Header home />
      <main>
        <section className="hero" id="top">
          <div className="wrap hero-grid">
            <div className="hero-copy">
              <p className="tag">
                <span>Stellar {NETWORK}</span>
              </p>
              <h1>
                <Words text="They've never used Stellar." em="Pay them anyway." />
              </h1>
              <p className="lede">
                Pay someone's Stellar address in USDC, even if they've never used it. If they never claim, the money
                comes back to you, minus the small setup cost. Send from {SOURCE_WORDS}.
              </p>
              <div className="cta">
                <Link to="/app" className="btn ink">
                  Send a payment
                </Link>
                <button type="button" className="btn ghost" onClick={watch}>
                  Watch it work
                </button>
              </div>
            </div>
            <HeroMachine boxRef={box} />
          </div>
        </section>
        <div className="frieze" aria-hidden="true">
          <div className="frieze-track">
            {[0, 1].map((n) => (
              <ul key={n}>
                <li>A new address can't hold USDC</li>
                <li>Portico opens it out of the payment</li>
                <li>One signature to claim</li>
                <li>Unclaimed money goes back to the sender</li>
                <li>No admin, no pause, no upgrade</li>
                <li>Circle moves the USDC</li>
                <li>Reflector sets the price</li>
              </ul>
            ))}
          </div>
        </div>
        <Problem />
        <How />
        <Night />
        <Trust />
        <Proof />
        <Questions />
        <Run />
      </main>
      <Footer />
    </>
  );
}
