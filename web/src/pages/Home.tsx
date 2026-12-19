import { useState } from "react";
import { addressStatus, type AddressStatus } from "../lib/stellar";
import { explainError } from "../lib/errors";
import { portico } from "../lib/config";

export function Home() {
  const [a, setA] = useState("");
  const [s, setS] = useState<AddressStatus | string | null>(null);
  const check = async () => {
    try {
      setS(await addressStatus(a.trim()));
    } catch (e) {
      setS(explainError(e));
    }
  };
  return (
    <section>
      <h1>Portico</h1>
      <p>USDC from Base to a Stellar address that cannot hold it yet.</p>
      <p>Contract: {portico() ? "deployed" : "not deployed yet"}</p>
      <input value={a} onChange={(e) => setA(e.target.value)} placeholder="Stellar address" size={60} />
      <button onClick={check}>Check address</button>
      {s && <p>Status: {s}</p>}
    </section>
  );
}
