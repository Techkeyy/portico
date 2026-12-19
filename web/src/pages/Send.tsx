import { useEffect, useState } from "react";
import type { Hex } from "viem";
import { connectEvm, discoverWallets, evmBalances, planBurn, sendBurn, type EvmWallet } from "../lib/base";
import { fmtBase, fmtStellar, parseUnits } from "../lib/amounts";
import { explainError } from "../lib/errors";
import { portico } from "../lib/config";
import { practiceAddress } from "../lib/practice";
import { addressStatus, readQuote, type AddressStatus, type Quote } from "../lib/stellar";
import { navigate } from "../router";

export function Send() {
  const [wallets, setWallets] = useState<EvmWallet[]>([]);
  const [w, setW] = useState<EvmWallet | null>(null);
  const [acct, setAcct] = useState<Hex | null>(null);
  const [bal, setBal] = useState<{ usdc: bigint; eth: bigint } | null>(null);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("5");
  const [st, setSt] = useState<AddressStatus | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => void discoverWallets().then(setWallets), []);
  useEffect(() => {
    setSt(null);
    setQuote(null);
    const t = to.trim();
    if (!t) return;
    addressStatus(t).then(setSt, () => setSt(null));
    if (portico()) {
      try {
        readQuote(t, parseUnits(amt, 6) * 10n).then(setQuote, () => setQuote(null));
      } catch {
        /* amount not valid yet */
      }
    }
  }, [to, amt]);

  const connect = async (x: EvmWallet) => {
    try {
      const a = await connectEvm(x);
      setW(x);
      setAcct(a);
      setBal(await evmBalances(a));
      setMsg("");
    } catch (e) {
      setMsg(explainError(e));
    }
  };

  const pay = async () => {
    if (!w || !acct) return;
    try {
      setMsg("Preparing...");
      const amount6 = parseUnits(amt, 6);
      const plan = await planBurn({ to: to.trim(), amount6, maxCharge7: quote ? quote.charge * 2n : 0n });
      setMsg("Confirm in your wallet...");
      navigate(`/pay/${await sendBurn(w, acct, plan)}`);
    } catch (e) {
      setMsg(explainError(e));
    }
  };

  const practice = async () => {
    const me = practiceAddress();
    setTo(me);
    setMsg("Asking for 1 test USDC to your practice address...");
    const r = await fetch("/api/practice", { method: "POST", body: JSON.stringify({ to: me }) });
    const j = await r.json();
    if (r.ok) navigate(`/pay/${j.burn}`);
    else setMsg(j.error);
  };

  return (
    <section>
      <h1>Send</h1>
      {!acct && wallets.map((x) => <button key={x.uuid} onClick={() => connect(x)}>Connect {x.name}</button>)}
      {!acct && wallets.length === 0 && <p>No Base wallet found in this browser.</p>}
      {acct && <p>Base: {acct} | USDC {bal ? fmtBase(bal.usdc) : "..."}</p>}
      <p>
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Recipient Stellar address" size={60} />
      </p>
      <p>
        <input value={amt} onChange={(e) => setAmt(e.target.value)} size={10} /> USDC
      </p>
      {st && <p>Recipient address: {st}</p>}
      {quote && <p>Setup takes {fmtStellar(quote.charge)} USDC; recipient gets {fmtStellar(quote.receive)}. Can set up: {String(quote.canSetUp)}</p>}
      <button disabled={!acct || !to} onClick={pay}>Pay</button> <button onClick={practice}>Practice: send me 1 test USDC</button>
      <p>{msg}</p>
    </section>
  );
}
