import { useEffect, useRef, useState } from "react";
import { fmtStellar } from "../lib/amounts";
import { explainError } from "../lib/errors";
import { practiceAddress, practiceSigner } from "../lib/practice";
import { addressStatus, claim, deliver, stellarTx, type Signer } from "../lib/stellar";
import { emptyTrack, track, type Track } from "../lib/track";
import { connectWallet, listWallets, type WalletInfo } from "../lib/wallet";

export function Pay({ hash }: { hash: string }) {
  const [t, setT] = useState<Track>(emptyTrack(hash));
  const [wallets, setWallets] = useState<WalletInfo[]>([]);
  const [msg, setMsg] = useState("");
  const last = useRef(t);
  const landed = useRef(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const n = await track(hash, last.current);
      if (stop) return;
      last.current = n;
      setT(n);
      if (n.state === "landing" && !landed.current) {
        landed.current = true;
        fetch("/api/land", { method: "POST", body: JSON.stringify({ burn: hash }) }).catch(() => (landed.current = false));
      }
    };
    void tick();
    const i = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(i);
    };
  }, [hash]);
  // Wallet modules load only when the recipient opens the picker.
  const openPicker = () => void listWallets().then(setWallets, () => setWallets([]));

  const run = async (fn: "claim" | "deliver", signer: Signer) => {
    if (!t.id) return;
    try {
      setMsg("Signing...");
      const r = await (fn === "claim" ? claim : deliver)(t.id, signer);
      setMsg(`Done: ${stellarTx(r.hash)}`);
    } catch (e) {
      setMsg(explainError(e));
    }
  };
  const viaWallet = async (id: string) => run("claim", await connectWallet(id));
  const mine = t.recipient === practiceAddress();

  return (
    <section>
      <h1>Payment</h1>
      <p>State: <b>{t.state}</b> {t.reason}</p>
      <p>To: {t.recipient ?? "?"} | Sent: {t.sent !== null ? fmtStellar(t.sent) : "?"} | Receives: {t.receives !== null ? fmtStellar(t.receives) : "?"}</p>
      {t.deadline && <p>Claim by: {new Date(t.deadline * 1000).toISOString()}</p>}
      <p><a href={t.links.base}>Base transaction</a></p>
      {(t.state === "waiting" || t.state === "refunding") && (
        <div>
          {wallets.length === 0 && <button onClick={openPicker}>Choose a Stellar wallet</button>}
          {wallets.filter((w) => w.available).map((w) => <button key={w.id} onClick={() => viaWallet(w.id)}>Claim with {w.name}</button>)}
          {mine && <button onClick={() => run("claim", practiceSigner())}>Claim with practice key</button>}
          <button onClick={async () => t.recipient && (await addressStatus(t.recipient)) === "ready" ? run("deliver", practiceSigner()) : setMsg("The recipient cannot hold USDC yet.")}>Deliver (line already open)</button>
        </div>
      )}
      <p>{msg}</p>
    </section>
  );
}
