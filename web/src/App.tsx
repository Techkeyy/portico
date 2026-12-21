import { Suspense, lazy } from "react";
import { useLocation } from "./router";
import { Home } from "./pages/Home";

// The landing page is the only eager route. The app and payment pages bring viem and the Stellar SDK, so they load on demand.
const Send = lazy(() => import("./pages/Send").then((m) => ({ default: m.Send })));
const Pay = lazy(() => import("./pages/Pay").then((m) => ({ default: m.Pay })));
const DevStates = import.meta.env.DEV ? lazy(() => import("./pages/DevStates").then((m) => ({ default: m.DevStates }))) : null;

function Loading() {
  return <p className="loading" role="status">Loading...</p>;
}

export default function App() {
  const loc = useLocation();
  if (loc.path === "/") return <Home />;
  return (
    <Suspense fallback={<Loading />}>
      {loc.path === "/app" && <Send />}
      {loc.path === "/pay" && loc.hash && <Pay hash={loc.hash} from={loc.params.get("from")} />}
      {loc.path === "/dev" && DevStates && <DevStates />}
    </Suspense>
  );
}
