import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from "react";

// A tiny pushState router: /, /app, /pay/:hash, and /dev/states in development builds.
export type Loc = { path: "/" | "/app" | "/pay" | "/dev"; hash: string | null; params: URLSearchParams };

const EVT = "portico:nav";

export function parsePath(pathname: string): Pick<Loc, "path" | "hash"> {
  const raw = pathname.replace(/\/+$/, "") || "/";
  if (raw === "/app") return { path: "/app", hash: null };
  if (raw === "/dev/states") return { path: "/dev", hash: null };
  const m = /^\/pay\/(0x[0-9a-fA-F]{64})$/.exec(raw);
  if (m) return { path: "/pay", hash: m[1].toLowerCase() };
  return { path: "/", hash: null };
}

const read = (): Loc => ({
  ...parsePath(window.location.pathname),
  params: new URLSearchParams(window.location.search),
});

export function navigate(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new Event(EVT));
  window.scrollTo({ top: 0 });
}

export function useLocation(): Loc {
  const [loc, setLoc] = useState<Loc>(read);
  useEffect(() => {
    const on = () => setLoc(read());
    window.addEventListener("popstate", on);
    window.addEventListener(EVT, on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener(EVT, on);
    };
  }, []);
  return loc;
}

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={click} {...rest} />;
}
