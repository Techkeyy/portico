import { useEffect, useRef } from "react";
import { Link } from "../router";
import { C } from "../sky";

export const REPO = "https://github.com/Techkeyy/portico";

export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="mark-svg">
      <polygon points="3,15 37,15 20,4" fill={C.terra} stroke={C.ink} strokeWidth="3" strokeLinejoin="round" />
      <rect x="6" y="17" width="5" height="16" fill={C.marble} stroke={C.ink} strokeWidth="2.5" />
      <rect x="17.500" y="17" width="5" height="16" fill={C.marble} stroke={C.ink} strokeWidth="2.5" />
      <rect x="29" y="17" width="5" height="16" fill={C.marble} stroke={C.ink} strokeWidth="2.5" />
      <rect x="3" y="34" width="34" height="3.500" fill={C.stone} stroke={C.ink} strokeWidth="2.500" />
    </svg>
  );
}

/** Sticky header. The sun crosses its lower edge as the page scrolls, and sets into a moon at the bottom. */
export function Header({ home = false }: { home?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let queued = false;
    const draw = () => {
      queued = false;
      const max = document.documentElement.scrollHeight - innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
      el.style.setProperty("--p", p.toFixed(4));
    };
    const on = () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(draw);
      }
    };
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    draw();
    return () => {
      removeEventListener("scroll", on);
      removeEventListener("resize", on);
    };
  }, []);
  const h = (id: string) => (home ? `#${id}` : `/#${id}`);
  return (
    <header className="top" ref={ref}>
      <div className="wrap bar">
        <a
          className="brand"
          href="/"
          aria-label="Portico home"
          onClick={(e) => {
            if (home) {
              e.preventDefault();
              scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
        >
          <Mark />
          <span>Portico</span>
        </a>
        <nav aria-label="Main" className="nav">
          <a href={h("how")}>How it works</a>
          <a href={h("proof")}>Proof</a>
          <a href={h("questions")}>Questions</a>
          <a href={REPO} target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
        </nav>
        <details className="menu">
          <summary aria-label="Menu">Menu</summary>
          <div className="menu-list">
            <a href={h("how")}>How it works</a>
            <a href={h("proof")}>Proof</a>
            <a href={h("questions")}>Questions</a>
            <a href={REPO} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
          </div>
        </details>
        <Link to="/app" className="btn primary sm" aria-label="Send a payment">
          Send <span className="wide">a payment</span>
        </Link>
      </div>
      <div className="horizon" aria-hidden="true">
        <i className="sun" />
        <i className="moon" />
      </div>
    </header>
  );
}
