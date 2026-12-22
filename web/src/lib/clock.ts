// Time as Stellar sees it. A device clock can be hours wrong, and Stellar refuses a transaction dated in its past.

let offset = 0;

/** Pure: seconds to add to this device's clock. Small differences are normal and ignored. */
export function clockOffset(networkSec: number, deviceSec: number): number {
  const d = networkSec - deviceSec;
  return Math.abs(d) > 30 ? d : 0;
}

/** Tell the clock when the latest ledger closed, in unix seconds. */
export function setNetworkTime(networkSec: number): void {
  if (networkSec > 0) offset = clockOffset(networkSec, Math.floor(Date.now() / 1000));
}

/** Unix seconds, corrected once the network has been asked. */
export const networkNow = (): number => Math.floor(Date.now() / 1000) + offset;
