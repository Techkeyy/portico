import { describe, expect, it, vi } from "vitest";
import { DAY_OTHERS, DAY_TOTAL, OTHERS_DAY, OTHERS_HOUR, countRecent, fromOwnSite, refuse } from "../api/_limits";
import * as land from "../api/land";
import * as refund from "../api/refund";
import * as practice from "../api/practice";

const req = (ip: string, origin?: string) =>
  new Request("http://x/api/land", {
    method: "POST",
    headers: { "x-forwarded-for": ip, host: "portico.test", ...(origin ? { origin } : {}) },
  });
const OWN = "https://portico.test";
const used = (n: number) => async () => n;

describe("limits on the relayer's fees", () => {
  it("knows its own page from another app", () => {
    expect(fromOwnSite(req("1", OWN))).toBe(true);
    expect(fromOwnSite(req("1", "https://portico.test.evil.example"))).toBe(false);
    expect(fromOwnSite(req("1", "null"))).toBe(false);
    expect(fromOwnSite(req("1"))).toBe(false);
  });
  it("counts only the last 24 hours", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    const at = (created_at: string) => ({ created_at });
    expect(
      countRecent([at("2026-12-30T11:59:00Z"), at("2026-12-29T12:00:01Z"), at("2026-12-29T12:00:00Z")], now),
    ).toBe(2);
  });
  it("stops another app's visitor after an hour's allowance, and nobody else", async () => {
    for (let i = 0; i < OTHERS_HOUR; i++) expect(await refuse(req("10.0.0.1"), "G", used(0))).toBeNull();
    expect(await refuse(req("10.0.0.1"), "G", used(0))).toMatch(/reached the limit/);
    expect(await refuse(req("10.0.0.2"), "G", used(0))).toBeNull();
  });
  it("stops another app's visitor after a day's allowance, however slowly they ask", async () => {
    vi.useFakeTimers({ now: Date.now() });
    try {
      let ok = 0;
      for (let i = 0; i < OTHERS_DAY + 3; i++) {
        if (!(await refuse(req("10.0.0.3"), "G", used(0)))) ok++;
        vi.advanceTimersByTime(20 * 60 * 1000);
      }
      expect(ok).toBe(OTHERS_DAY);
    } finally {
      vi.useRealTimers();
    }
  });
  it("other apps stop before the site does, and the site stops too", async () => {
    expect(await refuse(req("10.0.1.1"), "G", used(DAY_OTHERS - 1))).toBeNull();
    expect(await refuse(req("10.0.1.2"), "G", used(DAY_OTHERS))).toMatch(/limit for today/);
    expect(await refuse(req("10.0.1.3", OWN), "G", used(DAY_OTHERS))).toBeNull();
    expect(await refuse(req("10.0.1.4", OWN), "G", used(DAY_TOTAL))).toMatch(/limit for today/);
  });
  it("when the count cannot be read, only the site goes on", async () => {
    const down = async () => Promise.reject(new Error("down"));
    expect(await refuse(req("10.0.2.1"), "G", down)).toMatch(/cannot check/);
    expect(await refuse(req("10.0.2.2", OWN), "G", down)).toBeNull();
  });
});

describe("which endpoints other sites can call", () => {
  it("land and refund answer a browser's preflight and carry the header on errors too", async () => {
    for (const m of [land, refund]) {
      expect(m.OPTIONS().headers.get("access-control-allow-origin")).toBe("*");
      const r = await m.POST(new Request("http://x", { method: "POST", body: "{}" }));
      expect(r.status).toBe(400);
      expect(r.headers.get("access-control-allow-origin")).toBe("*");
    }
  });
  it("practice, which gives money away, stays closed to them", async () => {
    expect("OPTIONS" in practice).toBe(false);
    const r = await practice.POST(new Request("http://x", { method: "POST", body: "{}" }));
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
});
