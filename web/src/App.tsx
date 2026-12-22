import { Component, Suspense, lazy, type ReactNode } from "react";
import { useLocation } from "./router";
import { Home } from "./pages/Home";

/**
 * Load a page on demand. After a new release, a tab opened earlier asks for code that is gone.
 * Then reload once, to pick up the new release. The flag stops a loop if the network is the problem.
 */
export function freshImport<T>(
  load: () => Promise<T>,
  store: Pick<Storage, "getItem" | "setItem" | "removeItem"> = sessionStorage,
  reload = () => location.reload(),
): Promise<T> {
  return load().then(
    (m) => {
      store.removeItem("portico:reloaded");
      return m;
    },
    (e) => {
      if (store.getItem("portico:reloaded")) throw e;
      store.setItem("portico:reloaded", "1");
      reload();
      return new Promise<T>(() => {}); // the page is going away
    },
  );
}

// The landing page is the only eager route. The app and payment pages bring viem and the Stellar SDK, so they load on demand.
const Send = lazy(() => freshImport(() => import("./pages/Send")).then((m) => ({ default: m.Send })));
const Pay = lazy(() => freshImport(() => import("./pages/Pay")).then((m) => ({ default: m.Pay })));
const DevStates = import.meta.env.DEV
  ? lazy(() => import("./pages/DevStates").then((m) => ({ default: m.DevStates })))
  : null;

function Loading() {
  return (
    <p className="loading" role="status">
      Loading...
    </p>
  );
}

/** Never a blank page: if a page fails to draw, say so and offer a reload. A payment is on chain, not in this page. */
class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="loading" role="alert">
        <p>This page did not load properly. Any payment you made is safe: it is on the chain, not in this page.</p>
        <p>
          <button type="button" className="btn" onClick={() => location.reload()}>
            Reload the page
          </button>
        </p>
      </div>
    );
  }
}

export default function App() {
  const loc = useLocation();
  if (loc.path === "/") return <Home />;
  return (
    <Fallback>
      <Suspense fallback={<Loading />}>
        {loc.path === "/app" && <Send />}
        {loc.path === "/pay" && loc.hash && <Pay hash={loc.hash} from={loc.params.get("from")} />}
        {loc.path === "/dev" && DevStates && <DevStates />}
      </Suspense>
    </Fallback>
  );
}
