// A throwaway Stellar key in localStorage, so a visitor without a wallet can play the recipient.
// It never leaves the browser. Testnet only.
import { Keypair } from "@stellar/stellar-sdk";
import { keypairSigner, type Signer } from "./stellar.js";

const KEY = "portico:practice-key";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function practiceKey(store: Store = localStorage): Keypair {
  const saved = store.getItem(KEY);
  if (saved) {
    try {
      return Keypair.fromSecret(saved);
    } catch {
      /* corrupt value: make a new one */
    }
  }
  const kp = Keypair.random();
  store.setItem(KEY, kp.secret());
  return kp;
}

export const practiceAddress = (store?: Store) => practiceKey(store).publicKey();
export const practiceSigner = (store?: Store): Signer => keypairSigner(practiceKey(store));
export const forgetPractice = (store: Store = localStorage) => store.removeItem(KEY);
