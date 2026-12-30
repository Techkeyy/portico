// From a tracked payment to the picture and the words. Type-only import: the landing page never loads the tracker.
import type { Track } from "../lib/track";
import { sourceByKey } from "../lib/config";
import { skyForRemaining } from "../sky";
import { span } from "../sim";
import type { MachineProps } from "./Machine";
import { money } from "./bits";

export type Words = { head: string; body: string; kind: "go" | "wait" | "stop" | "done" };

const when = (sec: number) =>
  new Date(sec * 1000).toLocaleString("en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** The chain the payment came from, in words. */
export const fromName = (t: Pick<Track, "source">) => sourceByKey(t.source)?.name ?? "the sending chain";
/** The same, to start a sentence. */
const FromName = (t: Pick<Track, "source">) => sourceByKey(t.source)?.name ?? "The sending chain";

/** The contract has the final word: a payment it holds for a recipient is not bad hook data, whatever the message decoder said. */
export const badNote = (t: Track) => t.badHook && t.recipient === null;

export function machineFor(t: Track, now: number): MachineProps {
  const remaining = t.deadline === null ? null : t.deadline - now;
  const base: MachineProps = {
    columns: 0,
    lamp: false,
    parcel: "far",
    door: "shut",
    sky: skyForRemaining(remaining),
    label: "",
    tone: "normal",
  };
  const setUp = t.charge !== null && t.charge > 0n;
  let m: MachineProps;
  switch (t.state) {
    case "sending":
      m = { ...base, sky: 0.1, label: `The parcel is on its way from ${fromName(t)}. No columns stand yet.` };
      break;
    case "circle":
      m = {
        ...base,
        sky: 0.1,
        parcel: "near",
        label: "The parcel waits while Circle confirms it. No columns stand yet.",
      };
      break;
    case "landing":
      m = {
        ...base,
        sky: 0.1,
        parcel: "step",
        label: "The parcel has reached the steps. Portico is opening the account.",
      };
      break;
    case "waiting":
      m = {
        ...base,
        columns: 1,
        lamp: true,
        parcel: "step",
        label: "The parcel rests on the step. The account column stands and the lamp is lit.",
      };
      break;
    case "delivered":
      m = {
        ...base,
        columns: 3,
        lamp: true,
        parcel: "inside",
        door: "open",
        sky: 0.1,
        label: "All three columns stand and the door is open. The money is inside.",
      };
      break;
    case "refundable":
      m = {
        ...base,
        columns: setUp ? 1 : 0,
        lamp: setUp,
        parcel: "step",
        sky: 1,
        label: "Night has come. The parcel still rests on the step and can go back.",
      };
      break;
    case "refunding":
      m = {
        ...base,
        columns: setUp ? 1 : 0,
        lamp: setUp,
        parcel: "near",
        sky: 1,
        label: "The parcel is leaving the step to go back to the sender.",
      };
      break;
    case "refunded":
      m = {
        ...base,
        columns: setUp ? 1 : 0,
        lamp: setUp,
        parcel: "home",
        sky: 1,
        label: "The parcel has gone back to the sender.",
      };
      break;
    case "failed":
      m = { ...base, sky: 0.1, tone: "alert", refused: true, label: "The payment did not go through. No money moved." };
      break;
    default:
      m = {
        ...base,
        sky: 0.1,
        tone: "dim",
        parcel: t.id ? "near" : "far",
        label: "The latest state could not be read. Showing what is known.",
      };
  }
  if (badNote(t))
    m = {
      ...m,
      columns: 0,
      lamp: false,
      label: "The payment note could not be read, so nobody can claim it. It goes back to the sender.",
    };
  return m;
}

export function wordsFor(t: Track, now: number): Words {
  const left = t.deadline === null ? null : t.deadline - now;
  switch (t.state) {
    case "sending":
      return {
        kind: "wait",
        head: `On its way from ${fromName(t)}`,
        body: `The payment was sent. ${FromName(t)} is confirming it. Nothing has reached Stellar yet. If this stays for more than a few minutes, check that the link is right.`,
      };
    case "circle":
      return {
        kind: "wait",
        head: "Circle is confirming it",
        body: "Circle checks the payment before it can arrive on Stellar. This often takes seconds, sometimes a few minutes. You can leave this page open.",
      };
    case "landing":
      return {
        kind: "wait",
        head: "Arriving on Stellar",
        body: "Portico is opening their account and putting the money in a safe place. Nothing is delivered yet.",
      };
    case "waiting":
      if (badNote(t)) break;
      return {
        kind: "go",
        head: "Waiting at the door",
        body:
          left !== null && left > 0
            ? `The money is held safely. The recipient can claim it with one signature for ${span(left)}, until ${when(t.deadline!)}. If they do not, it goes back to the sender.`
            : "The money is held safely. The recipient can claim it with one signature. If they do not, it goes back to the sender.",
      };
    case "delivered":
      return {
        kind: "done",
        head: t.receives === null ? "Delivered" : `${money(t.receives)} USDC delivered`,
        body: "The money is in the recipient's account. Nothing more is needed.",
      };
    case "refundable":
      return {
        kind: "stop",
        head: t.recipient === null ? "This payment can go back now" : "Nobody came in time. It can go back",
        body:
          t.recipient === null
            ? "This payment has no recipient that Portico could read, so it cannot be claimed. Anyone can send it back to the sender."
            : "The claim window is over. Anyone can send the money back to the sender. A late claim still works until that happens. What the setup already spent is not returned.",
      };
    case "refunding":
      // Stellar's public node keeps about a week. After that the refund's transaction cannot be looked up.
      if (!t.refundTx && t.deadline !== null && now - t.deadline > 6 * 86400)
        return {
          kind: "wait",
          head: "Sent back to the sender",
          body: `The money has left Stellar for the sender's address on ${fromName(t)}. This was too long ago for this page to look up the last step, so check that address to see it.`,
        };
      return {
        kind: "wait",
        head: "Going back to the sender",
        body: `Stellar has released the money. ${FromName(t)} is minting it back to the sender's address. It is not home until ${fromName(t)} confirms.`,
      };
    case "refunded":
      return {
        kind: "done",
        head: "Back with the sender",
        body: `The money was sent back and ${fromName(t)} has confirmed it. What the setup already spent was not returned.`,
      };
    case "failed":
      return { kind: "stop", head: "This payment did not go through", body: t.reason ?? "No money moved." };
    default:
      return {
        kind: "wait",
        head: "Cannot reach the network",
        body: t.reason ?? "Could not reach the network just now. Showing the last known details.",
      };
  }
  return {
    kind: "stop",
    head: "The payment note could not be read",
    body: "The note that came with this payment is not valid, so nobody can claim it. It goes back to the sender.",
  };
}
