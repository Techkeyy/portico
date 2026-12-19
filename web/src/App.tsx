import { Link, useLocation } from "./router";
import { Home } from "./pages/Home";
import { Send } from "./pages/Send";
import { Pay } from "./pages/Pay";

// Bare, unstyled pages that prove the lib works. The designed UI replaces src/pages.
export default function App() {
  const loc = useLocation();
  return (
    <main>
      <nav>
        <Link to="/">Portico</Link> | <Link to="/app">Send</Link>
      </nav>
      {loc.path === "/" && <Home />}
      {loc.path === "/app" && <Send />}
      {loc.path === "/pay" && loc.hash && <Pay hash={loc.hash} />}
    </main>
  );
}
