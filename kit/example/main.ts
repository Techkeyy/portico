// An app that pays people. Everything about Portico is in the seven calls marked "kit".
import { Keypair } from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, custom, type EIP1193Provider, type Hex } from "viem";
import * as portico from "../src/index.ts";

type Saved = { name: string; hash: string; from: portico.ChainKey; testSecret?: string; refundTx?: string };
type Person = { name: string; to: string; amount: string; testSecret?: string };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...kids: (Node | string)[]) => {
  const e: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
};
const server = new URLSearchParams(location.search).get("server") ?? undefined; // to try another copy of the server
const store = {
  get: <T>(k: string, or: T): T => JSON.parse(localStorage.getItem(`desk:${k}`) ?? "null") ?? or,
  set: (k: string, v: unknown) => localStorage.setItem(`desk:${k}`, JSON.stringify(v)),
};

// ---------- who to pay ----------

/** A made-up recipient whose key stays in this browser, so you can also play the person being paid. Test money only. */
function testPerson(name: string): Person {
  const k = Keypair.random();
  return { name, to: k.publicKey(), amount: "1", testSecret: k.secret() };
}
let people: Person[] = store.get("people", [testPerson("Ada (test)"), testPerson("Ben (test)")]);
store.set("people", people);

function drawPeople() {
  $("people").replaceChildren(
    ...people.map((p, i) => {
      const field = (label: string, key: "name" | "to" | "amount") => {
        const input = el("input", { value: p[key], autocomplete: "off", spellcheck: false });
        input.oninput = () => {
          p[key] = input.value.trim();
          if (key === "to") delete p.testSecret;
          store.set("people", people);
          stale();
        };
        return el("label", {}, label, input);
      };
      const remove = el("button", { type: "button", className: "quiet", textContent: "Remove", ariaLabel: `Remove ${p.name}` });
      remove.onclick = () => {
        people = people.filter((x) => x !== p);
        store.set("people", people);
        stale();
        drawPeople();
      };
      return el("div", { className: "person" }, field("Name", "name"), field("Stellar address", "to"), field("USDC", "amount"), remove);
    }),
  );
}
$("add").onclick = () => {
  people.push({ name: `Person ${people.length + 1}`, to: "", amount: "1" });
  drawPeople();
};
$("chain").append(...Object.values(portico.CHAINS).map((c) => el("option", { value: c.key, textContent: c.name })));

// ---------- pay ----------

let ready: { run: portico.PreparedPayments; from: portico.ChainKey; people: Person[] } | null = null;
const say = (t: string) => ($("say").textContent = t);
const why = (e: unknown) => (e as { shortMessage?: string }).shortMessage ?? (e as Error).message ?? String(e);

/** The price on screen no longer matches the form. */
function stale() {
  ready = null;
  $("price").replaceChildren();
  $("pay").hidden = true;
}
for (const id of ["chain", "window"]) $(id).onchange = stale;

$<HTMLFormElement>("run").onsubmit = async (e) => {
  e.preventDefault();
  stale();
  say("Checking each address...");
  $<HTMLButtonElement>("check").disabled = true;
  try {
    const from = $<HTMLSelectElement>("chain").value as portico.ChainKey;
    const claimWithin = Number($<HTMLSelectElement>("window").value);
    const list = structuredClone(people);
    const run = await portico.preparePayments(from, list.map(({ to, amount }) => ({ to, amount, claimWithin }))); // kit
    ready = { run, from, people: list };
    const setup = { needed: "New account, opened by the payment", not_needed: "No setup to pay for", unavailable: "Setup not possible right now" };
    $("price").replaceChildren(
      el("table", {},
        el("thead", {}, el("tr", {}, ...["Person", "You pay", "Setup", "They get about"].map((t) => el("th", { scope: "col", textContent: t })))),
        el("tbody", {}, ...run.payments.map(({ quote: q }, i) =>
          el("tr", {}, ...[list[i].name, q.amount, `${q.setupCost} · ${setup[q.setup]}`, q.receives].map((t) => el("td", { textContent: t }))))),
      ),
    );
    $("pay").textContent = `Pay ${run.total} USDC`;
    $("pay").hidden = false;
    say("If somebody never claims, their payment comes back to you, minus the setup cost.");
  } catch (x) {
    say(why(x));
  } finally {
    $<HTMLButtonElement>("check").disabled = false;
  }
};

$("pay").onclick = async () => {
  if (!ready) return;
  const { run, from, people: list } = ready;
  const wallet = (window as { ethereum?: EIP1193Provider }).ethereum;
  if (!wallet) return void say("This needs a wallet such as MetaMask, with test USDC and a little test ETH.");
  const button = $<HTMLButtonElement>("pay");
  button.disabled = true;
  let sent = 0;
  try {
    const w = createWalletClient({ transport: custom(wallet) });
    const chain = createPublicClient({ transport: custom(wallet) });
    const [account] = await w.requestAddresses();
    await w.switchChain({ id: run.chainId });
    const send = (c: portico.Call): Promise<Hex> => w.sendTransaction({ account, chain: null, ...c });
    say("1. Approve the exact total in your wallet.");
    const approved = await chain.waitForTransactionReceipt({ hash: await send(run.approve) });
    if (approved.status !== "success") throw new Error("The approval failed.");
    for (const [i, p] of run.payments.entries()) {
      say(`2. Confirm payment ${i + 1} of ${run.payments.length} in your wallet.`);
      const hash = await send(p.call);
      // Save the hash before anything else. It is the only thing needed to find the payment again.
      add({ name: list[i].name, hash, from, testSecret: list[i].testSecret });
      sent++;
    }
    say(`Sent. ${sent} payment${sent === 1 ? " is" : "s are"} on the way.`);
    stale();
  } catch (x) {
    say(`${why(x)} ${sent} of ${run.payments.length} payments were sent. Check the list below before you pay anybody again.`);
    if (sent) stale(); // paying the same run again would pay some people twice
  } finally {
    button.disabled = false;
  }
};

// ---------- follow ----------

let payments: Saved[] = store.get("payments", []);
const cards = new Map<string, HTMLElement>();
const busy = new Set<string>();
const keep = () => store.set("payments", payments);

function add(p: Saved) {
  if (payments.some((x) => x.hash === p.hash)) return;
  payments = [p, ...payments];
  keep();
  start(p);
}

const time = (d: Date | null) => d?.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) ?? "";
function words(s: portico.Status): [string, string] {
  switch (s.state) {
    case "sending": return ["Sending", "Waiting for the chain to confirm it."];
    case "attesting": return ["On its way", "Circle is signing for it. This often takes under a minute."];
    case "arrived": return ["Arriving", "Landing on Stellar."];
    case "waiting": return ["Waiting for them", `${s.amount} USDC is theirs with one signature. If they do not claim it, it can come back to you from ${time(s.refundableAt)}.`];
    case "claimed": return ["Claimed", `They have ${s.amount} USDC.`];
    case "refundable": return ["Never claimed: you can take it back", `${s.amount} USDC can go back to ${s.refundTo}. ${s.canClaim ? "Until you do, they can still claim it." : ""}`];
    case "refunding": return ["On its way back", s.reason ?? `${s.amount} USDC has left Stellar for your chain.`];
    case "refunded": return ["Back with you", `${s.amount} USDC was returned to ${s.refundTo}. The setup cost of ${s.setupCost} USDC was not.`];
    case "failed": return ["Failed", s.reason ?? ""];
    case "unknown": return ["Cannot check right now", s.reason ?? ""];
  }
}

function draw(p: Saved, s: portico.Status, error = "") {
  const [what, note] = words(s);
  const buttons = el("div", { className: "do" });
  const action = (label: string, className: string, f: () => Promise<void>) => {
    const b = el("button", { type: "button", textContent: busy.has(p.hash) ? "Working..." : label, className, disabled: busy.has(p.hash) });
    b.onclick = async () => {
      busy.add(p.hash);
      draw(p, s);
      let failed = "";
      await f().catch((e) => (failed = why(e)));
      busy.delete(p.hash);
      draw(p, await look(p), failed);
    };
    buttons.append(b);
  };
  if (s.canRefund || s.state === "refunding")
    action(s.canRefund ? "Take the money back" : "Finish the refund", "back", async () => {
      const r = await portico.refund(s.id!, { server, refundTx: p.refundTx }); // kit
      if (r.refundTx) p.refundTx = r.refundTx;
      keep();
    });
  if (s.canClaim && p.testSecret)
    action(`Claim it as ${p.name}`, "quiet", async () => void (await portico.claim(s.id!, portico.keySigner(p.testSecret!)))); // kit

  const links = [["Paid", s.links.paid], ["Landed", s.links.landed], ["Claimed", s.links.claimed], ["Refunded", s.links.refunded]] as const;
  const line = el("p", { className: "links" }, ...links.filter(([, u]) => u).map(([t, u]) => el("a", { href: u!, textContent: t, target: "_blank", rel: "noopener" })));
  if (s.canClaim) line.append(el("a", { href: portico.claimLink(p.hash, p.from), textContent: "Claim page to send them", target: "_blank", rel: "noopener" })); // kit
  const card = cards.get(p.hash)!;
  card.className = `payment ${s.state}`;
  card.replaceChildren(
    el("div", {}, el("p", {}, `${p.name}${s.sent ? `, ${s.sent} USDC` : ""}`), el("p", { className: "what", textContent: what }), el("p", { className: "note", textContent: note }), ...(error ? [el("p", { role: "alert", textContent: error })] : []), line),
    buttons,
  );
}

const look = (p: Saved) => portico.status(p.hash, p.from, { refundTx: p.refundTx }); // kit

/** Follow one payment until it is claimed or back. Closing the page loses nothing. */
async function start(p: Saved) {
  const card = el("article", { className: "payment", textContent: "Looking it up..." });
  cards.set(p.hash, card);
  $("payments").prepend(card);
  const land = () =>
    portico.deliver(p.hash, p.from, { server, onChange: (x) => draw(p, x) }).catch(async (e) => {
      const now = await look(p);
      draw(p, now, why(e));
      return now;
    }); // kit
  let s = await land();
  while (!["claimed", "refunded", "failed"].includes(s.state)) {
    const left = (s.refundableAt?.getTime() ?? 0) - Date.now();
    await new Promise((r) => setTimeout(r, left > 0 ? Math.min(left + 5000, 20_000) : 20_000));
    if (busy.has(p.hash)) continue;
    const next = s.id && s.state !== "arrived" ? await look(p) : await land();
    if (busy.has(p.hash)) continue;
    if (next.state !== s.state) draw(p, next);
    s = next;
  }
}

$<HTMLFormElement>("track").onsubmit = async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("hash");
  const hash = input.value.trim().toLowerCase();
  for (const from of Object.keys(portico.CHAINS) as portico.ChainKey[]) {
    const s = await portico.status(hash, from);
    if (s.to === null) continue;
    input.value = "";
    const known = people.find((x) => x.to === s.to);
    return add({ name: known?.name ?? `${s.to.slice(0, 6)}...${s.to.slice(-4)}`, hash, from, testSecret: known?.testSecret });
  }
  say("No Portico payment was found with that hash.");
};

drawPeople();
for (const p of [...payments].reverse()) void start(p);
