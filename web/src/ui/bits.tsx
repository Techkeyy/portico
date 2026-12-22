import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { formatUnits } from "../lib/amounts";
import { COLUMN_NAMES } from "./Machine";

export const reduced = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Adds class "in" once the element is on screen. With reduced motion it is in from the start. */
export function useInView<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(() => reduced() || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

export function Reveal({
  children,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "li";
}) {
  const [ref, seen] = useInView<HTMLElement>();
  const T = Tag as "div";
  return (
    <T ref={ref as never} className={`reveal ${seen ? "in" : ""} ${className}`}>
      {children}
    </T>
  );
}

/** Word by word headline. The full sentence stays readable to screen readers. */
export function Words({
  text,
  em,
  className = "",
  lead = 0,
}: {
  text: string;
  em?: string;
  className?: string;
  lead?: number;
}) {
  const [ref, seen] = useInView<HTMLSpanElement>();
  const parts = (s: string, from: number, cls?: string) =>
    s.split(" ").map((w, i) => (
      <span key={`${from}-${i}`}>
        <span className={`w ${cls ?? ""}`} aria-hidden="true">
          <span className="wi" style={{ ["--k" as string]: from + i + lead }}>
            {w}
          </span>
        </span>{" "}
      </span>
    ));
  const n = text.split(" ").length;
  return (
    <span ref={ref} className={`words ${seen ? "in" : ""} ${className}`}>
      <span className="sr">{text + (em ? " " + em : "")}</span>
      {parts(text, 0)}
      {em && <em>{parts(em, n, "e")}</em>}
    </span>
  );
}

export function useCopy(): [string | null, (text: string, key: string) => void] {
  const [done, setDone] = useState<string | null>(null);
  const copy = (text: string, key: string) => {
    const ok = () => {
      setDone(key);
      setTimeout(() => setDone((d) => (d === key ? null : d)), 1800);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(ok, () => fallbackCopy(text, ok));
    else fallbackCopy(text, ok);
  };
  return [done, copy];
}
function fallbackCopy(text: string, ok: () => void) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.append(ta);
  ta.select();
  try {
    document.execCommand("copy");
    ok();
  } finally {
    ta.remove();
  }
}

export function CopyButton({ text, label, className = "" }: { text: string; label: string; className?: string }) {
  const [done, copy] = useCopy();
  return (
    <button
      type="button"
      className={`copy ${className}`}
      onClick={() => copy(text, label)}
      aria-label={`Copy ${label}`}
    >
      {done === label ? "Copied" : "Copy"}
    </button>
  );
}

/** A button that says why it cannot be pressed, in words, right under it. */
export function Action({
  why,
  variant = "primary",
  children,
  className = "",
  ...rest
}: {
  why?: string | null;
  variant?: "primary" | "ink" | "ghost" | "quiet";
  children: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const id = useRef(`why${Math.random().toString(36).slice(2, 8)}`).current;
  const blocked = Boolean(why);
  return (
    <div className="action">
      <button
        type="button"
        {...rest}
        className={`btn ${variant} ${className}`}
        aria-disabled={blocked || rest.disabled ? true : undefined}
        aria-describedby={blocked ? id : undefined}
        onClick={(e) => {
          if (blocked || rest.disabled) return e.preventDefault();
          rest.onClick?.(e);
        }}
      >
        {children}
      </button>
      {blocked && (
        <p className="why" id={id}>
          {why}
        </p>
      )}
    </div>
  );
}

/** The three columns as words, so the picture never carries meaning alone. */
export function Legend({ columns, lamp }: { columns: number; lamp: boolean }) {
  return (
    <ul className="legend" aria-label="What this address needs">
      {COLUMN_NAMES.map((n, i) => (
        <li key={n} data-up={i < columns}>
          <span className="pip" aria-hidden="true" />
          <b>{n}</b>
          <span className="sr">{i < columns ? " is standing" : " is not there yet"}</span>
        </li>
      ))}
      <li className="lampnote" data-up={lamp}>
        <span className="pip lamp" aria-hidden="true" />
        <b>{lamp ? "Lamp lit: the address exists" : "Lamp off: no address yet"}</b>
      </li>
    </ul>
  );
}

/** Money for people: at most 4 decimals. Setup rounds up and what is received rounds down, so nothing is overstated. */
export function money(v: bigint, mode: "up" | "down" = "down"): string {
  const scale = 1000n;
  const r = mode === "up" ? (v + scale - 1n) / scale : v / scale;
  return formatUnits(r, 4, 2);
}

export const shortAddr = (a: string) => (a.length > 16 ? `${a.slice(0, 8)}...${a.slice(-8)}` : a);
