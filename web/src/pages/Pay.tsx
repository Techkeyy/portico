import { useEffect, useRef, useState } from "react";
import { networkNow } from "../lib/clock";
import { EXPLORER_STELLAR, sourceByKey } from "../lib/config";
import { explainError } from "../lib/errors";
import { practiceAddress, practiceSigner } from "../lib/practice";
import { claim } from "../lib/stellar";
import { emptyTrack, track, type Track } from "../lib/track";
import { connectWallet, listWallets, type WalletInfo } from "../lib/wallet";
import { skyWord } from "../sky";
import { span } from "../sim";
import { Header } from "../ui/Header";
import { Machine } from "../ui/Machine";
import { Action, CopyButton, Legend, money, shortAddr } from "../ui/bits";
import { fromName, machineFor, wordsFor } from "../ui/describe";

type Msg = { kind: "ok" | "bad" | "wait"; text: string; tx?: string } | null;

export type PayViewProps = {
  t: Track;
  now: number;
  /** True when the practice key in this browser is the recipient. */
  mine: boolean;
  msg: Msg;
  busy: boolean;
  wallets: WalletInfo[] | null;
  onPracticeClaim: () => void;
  onOpenWallets: () => void;
  onWalletClaim: (id: string) => void;
  onRefund: () => void;
  /** Shown on a banner, for fixtures only. */
  fixture?: string;
};

const when = (sec: number) =>
  new Date(sec * 1000).toLocaleString("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export function PayView(p: PayViewProps) {
  const { t, now } = p;
  const m = machineFor(t, now);
  const w = wordsFor(t, now);
  const left = t.deadline === null ? null : t.deadline - now;
  const [showClaim, setShowClaim] = useState(false);
  const url = typeof location !== "undefined" ? `${location.origin}/pay/${t.hash}` : `/pay/${t.hash}`;
  const claimable = t.state === "waiting" || t.state === "refundable";
  const canClaim = claimable && t.recipient !== null;
  const claimOpen = (t.state === "waiting" && canClaim) || (t.state === "refundable" && canClaim && showClaim);
  const noId = t.id === null ? "Waiting for Circle's confirmation first." : null;

  return (
    <>
      {p.fixture && (
        <p className="fixture-note" role="note">
          Fixture: {p.fixture}. Not a real payment.
        </p>
      )}
      <div className="payhead">
        <div className="pay-main">
          <p className="eyebrow">Payment</p>
          <div aria-live="polite" aria-atomic="true">
            <h1 className={`payh ${w.kind}`}>{w.head}</h1>
            <p className="paybody">{w.body}</p>
          </div>

          <div className="pay-actions">
            {t.state === "refundable" && (
              <Action onClick={p.onRefund} why={p.busy ? "Working, one moment." : noId}>
                Send it back to the sender
              </Action>
            )}
            {t.state === "refunding" && (
              <Action onClick={p.onRefund} why={p.busy ? "Working, one moment." : noId}>
                Finish sending it back
              </Action>
            )}
            {t.state === "refundable" && canClaim && !showClaim && (
              <button type="button" className="btn quiet" onClick={() => setShowClaim(true)}>
                I am the recipient: claim it instead
              </button>
            )}
            {claimOpen && (
              <div className="claimbox">
                <h2>Are you the recipient?</h2>
                <p>
                  Only <code>{t.recipient ? shortAddr(t.recipient) : ""}</code> can claim this. You sign once, and the
                  money is yours.
                </p>
                {p.mine ? (
                  <Action onClick={p.onPracticeClaim} why={p.busy ? "Signing, one moment." : noId}>
                    Claim with the practice key
                  </Action>
                ) : (
                  <Action onClick={p.onOpenWallets} why={p.busy ? "Signing, one moment." : noId} variant="primary">
                    Choose a Stellar wallet to claim
                  </Action>
                )}
                {p.mine && p.wallets === null && (
                  <button type="button" className="btn quiet" onClick={p.onOpenWallets}>
                    Use a Stellar wallet instead
                  </button>
                )}
                {!p.mine && t.charge !== null && t.charge > 0n && (
                  <p className="hint">
                    Your wallet may still remember this account as empty and warn that you cannot pay the fee. Portico
                    has already put XLM in it, so you can continue.
                  </p>
                )}
                {p.wallets && (
                  <ul className="wallets" aria-label="Stellar wallets">
                    {p.wallets.map((x) => (
                      <li key={x.id}>
                        {x.available ? (
                          <button
                            type="button"
                            className="btn ghost sm"
                            disabled={p.busy}
                            onClick={() => p.onWalletClaim(x.id)}
                          >
                            {x.icon && <img src={x.icon} alt="" width="22" height="22" />}Claim with {x.name}
                          </button>
                        ) : (
                          <a className="notinstalled" href={x.url} target="_blank" rel="noopener noreferrer">
                            {x.name}: not installed, get it
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {(t.state === "sending" || t.state === "circle" || t.state === "landing" || t.state === "unknown") &&
              p.msg?.kind !== "bad" && (
                <p className="waitline">
                  <span className="spin" aria-hidden="true" />
                  {t.state === "unknown"
                    ? "Trying again every few seconds."
                    : "This page updates by itself. Nothing for you to do."}
                </p>
              )}
            <div className="live" role="status" aria-live="polite">
              {p.msg && (
                <p className={`status ${p.msg.kind}`}>
                  {p.msg.text}
                  {p.msg.tx && (
                    <>
                      {" "}
                      <a href={`${EXPLORER_STELLAR}/tx/${p.msg.tx}`} target="_blank" rel="noopener noreferrer">
                        See the transaction
                      </a>
                    </>
                  )}
                </p>
              )}
              {t.state === "delivered" && t.recipient && (
                <p className="hint">
                  <a href={`${EXPLORER_STELLAR}/account/${t.recipient}`} target="_blank" rel="noopener noreferrer">
                    See this account's balance on Stellar
                  </a>
                  . Some wallets take a while to show a new account. If yours still says zero, the money is there.
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="pay-pic">
          <div className="mcard">
            <Machine {...m} />
          </div>
          <p className="skyline">
            {t.state === "waiting" && left !== null && left > 0
              ? `The sky is the claim window. It is ${skyWord(m.sky)} and the window closes in ${span(left)}.`
              : t.state === "refundable" || t.state === "refunding" || t.state === "refunded"
                ? "The sky is the claim window. It is night: the window has closed."
                : t.state === "delivered"
                  ? "All three columns stand, so this address can hold USDC from now on."
                  : "The sky is the claim window. It starts in the morning, when the money arrives."}
          </p>
          <Legend columns={m.columns} lamp={m.lamp} />
        </div>
      </div>

      <section className="receipt" aria-labelledby="rc">
        <h2 id="rc">Receipt</h2>
        <div className="readouts">
          <div>
            <span className="rl">Sent</span>
            <b className="num">
              {t.sent === null ? "..." : money(t.sent)}
              <small> USDC</small>
            </b>
          </div>
          <div>
            <span className="rl">Setup</span>
            <b className="num">
              {t.charge === null ? "..." : t.charge === 0n ? "None" : money(t.charge, "up")}
              {t.charge ? <small> USDC</small> : null}
            </b>
          </div>
          <div className="got">
            <span className="rl">
              {t.state === "refundable" || t.state === "refunding" || t.state === "refunded" ? "Goes back" : "Received"}
            </span>
            <b className="num">
              {t.receives === null ? "..." : money(t.receives)}
              <small> USDC</small>
            </b>
          </div>
        </div>
        {t.sent !== null && t.receives !== null && t.charge !== null && t.sent - t.receives - t.charge > 0n && (
          <p className="hint">
            Circle charged {money(t.sent - t.receives - t.charge, "up")} USDC for the fast transfer, which is why the
            numbers are slightly apart.
          </p>
        )}
        <dl className="facts wide">
          <div>
            <dt>To</dt>
            <dd>
              {t.recipient ? (
                <>
                  <code>{shortAddr(t.recipient)}</code> <CopyButton text={t.recipient} label="recipient address" />
                </>
              ) : (
                "No readable recipient"
              )}
            </dd>
          </div>
          {t.deadline !== null && t.state !== "delivered" && (
            <div>
              <dt>Claim window</dt>
              <dd>{left !== null && left > 0 ? `Closes ${when(t.deadline)}` : `Closed ${when(t.deadline)}`}</dd>
            </div>
          )}
          {t.refundTo && (
            <div>
              <dt>Refund address on {fromName(t)}</dt>
              <dd>
                <code>{shortAddr(t.refundTo)}</code>
              </dd>
            </div>
          )}
          <div>
            <dt>Links</dt>
            <dd>
              {t.links.burn && (
                <a href={t.links.burn} target="_blank" rel="noopener noreferrer">
                  Payment on {fromName(t)}
                </a>
              )}
              {(
                [
                  ["Landed on Stellar", t.txs?.landed],
                  ["Paid out", t.txs?.delivered],
                  ["Refund on Stellar", t.refundTx ?? t.txs?.refunded],
                ] as const
              ).map(
                ([name, tx]) =>
                  tx && (
                    <span key={name}>
                      {" "}
                      <a href={`${EXPLORER_STELLAR}/tx/${tx}`} target="_blank" rel="noopener noreferrer">
                        {name}
                      </a>
                    </span>
                  ),
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="share" aria-labelledby="sh">
        <h2 id="sh">Share this page</h2>
        <p>
          Anyone with this link sees the same live state.
          {claimable ? " Send it to the recipient so they can claim." : ""}
        </p>
        <div className="sharerow">
          <input readOnly value={url} aria-label="Link to this payment" onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={url} label="link" className="btn ink sm" />
        </div>
      </section>
    </>
  );
}

export function Pay({ hash, from }: { hash: string; from?: string | null }) {
  const [t, setT] = useState<Track>(() => ({ ...emptyTrack(hash, sourceByKey(from)) }));
  const [now, setNow] = useState(networkNow);
  const [wallets, setWallets] = useState<WalletInfo[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef(t);
  const nextLand = useRef(0);
  const landTries = useRef(0);
  const [landNote, setLandNote] = useState<Msg>(null);
  const poke = useRef<() => void>(() => {});

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const n = await track(hash, last.current, from);
      if (stop) return;
      last.current = n;
      setT(n);
      setNow(networkNow());
      if (n.state === "landing" && Date.now() >= nextLand.current) void submitLanding();
    };
    // One request at a time, retried with a growing pause until the payment shows up on Stellar.
    const submitLanding = async () => {
      nextLand.current = Infinity;
      let final = false;
      try {
        const r = await fetch("/api/land", {
          method: "POST",
          body: JSON.stringify({ burn: hash, from: last.current.source ?? from ?? undefined }),
        });
        if (!r.ok) {
          final = r.status === 422; // it will never be accepted, so say why and stop
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(final ? j.error : undefined);
        }
        if (!stop) setLandNote(null);
      } catch (e) {
        if (!stop)
          setLandNote({
            kind: "bad",
            text:
              (final && (e as Error).message) ||
              "Portico could not submit it just now. The money is safe, and this page will try again by itself.",
          });
      }
      if (!final) nextLand.current = Date.now() + Math.min(15_000 * 2 ** landTries.current++, 120_000);
    };
    poke.current = () => void tick();
    void tick();
    const i = setInterval(tick, 5000);
    const c = setInterval(() => setNow(networkNow()), 20000);
    return () => {
      stop = true;
      clearInterval(i);
      clearInterval(c);
    };
  }, [hash]);

  const doClaim = async (signer: { publicKey: string; sign: (x: string) => Promise<string> }) => {
    if (!t.id) return;
    if (t.recipient && signer.publicKey !== t.recipient) {
      setMsg({
        kind: "bad",
        text: `That wallet is ${shortAddr(signer.publicKey)}, but this payment is for ${shortAddr(t.recipient)}. Connect that address.`,
      });
      return;
    }
    setBusy(true);
    try {
      setMsg({ kind: "wait", text: "Check your wallet and sign once." });
      const r = await claim(t.id, signer);
      setMsg({ kind: "ok", text: "Claimed. The money is in your account.", tx: r.hash });
      poke.current();
    } catch (e) {
      setMsg({ kind: "bad", text: explainError(e) });
    }
    setBusy(false);
  };

  const refund = async () => {
    if (!t.id) return;
    setBusy(true);
    setMsg({ kind: "wait", text: "Sending it back. This can take a minute while Circle confirms." });
    try {
      const r = await fetch("/api/refund", { method: "POST", body: JSON.stringify({ id: t.id }) });
      const j = (await r.json()) as { error?: string; status?: string; note?: string; stellarTx?: string };
      if (!r.ok && r.status !== 202)
        setMsg({ kind: "bad", text: j.error ?? "That did not work. The money is still safe." });
      else
        setMsg({
          kind: j.status === "refunded" ? "ok" : "wait",
          text:
            j.status === "refunded"
              ? `Sent back. ${t.source ? fromName(t) : "The sending chain"} will show it shortly.`
              : `Stellar has sent it back. ${t.source ? fromName(t) : "The sending chain"} is confirming it.`,
          tx: j.stellarTx,
        });
      poke.current();
    } catch (e) {
      setMsg({ kind: "bad", text: explainError(e) });
    }
    setBusy(false);
  };

  const mine = (() => {
    try {
      return t.recipient !== null && t.recipient === practiceAddress();
    } catch {
      return false;
    }
  })();

  return (
    <>
      <Header />
      <main className="paymain">
        <div className="wrap">
          <PayView
            t={t}
            now={now}
            mine={mine}
            msg={msg ?? (t.state === "landing" ? landNote : null)}
            busy={busy}
            wallets={wallets}
            onPracticeClaim={() => void doClaim(practiceSigner())}
            onOpenWallets={() => void listWallets().then(setWallets, () => setWallets([]))}
            onWalletClaim={(id) =>
              void connectWallet(id).then(doClaim, (e) => setMsg({ kind: "bad", text: explainError(e) }))
            }
            onRefund={() => void refund()}
          />
        </div>
      </main>
    </>
  );
}
