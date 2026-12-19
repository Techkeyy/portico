import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Runs the Vercel functions in api/ inside `npm run dev`, so the whole product works locally. */
function localApi(): Plugin {
  return {
    name: "local-api",
    apply: "serve",
    configureServer(server) {
      // Server keys live in .env.local without the VITE_ prefix, so the browser never sees them.
      for (const [k, v] of Object.entries(loadEnv(server.config.mode, server.config.root, ""))) process.env[k] ??= v;
      server.middlewares.use(async (req, res, next) => {
        const name = /^\/api\/([a-z]+)(?:\?|$)/.exec(req.url ?? "")?.[1];
        if (!name) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.ts`);
          const handler = mod[req.method ?? "GET"] as ((r: Request) => Promise<Response>) | undefined;
          if (!handler) return void res.writeHead(405).end();
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const headers = new Headers(Object.entries(req.headers).map(([k, v]) => [k, String(v)] as [string, string]));
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const r = await handler(new Request(`http://localhost${req.url}`, { method: req.method, headers, body }));
          res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

export default defineConfig({
  // Tests must not depend on, or see, anything in .env.local.
  envDir: process.env.VITEST ? false : undefined,
  plugins: [react(), ...(process.env.VITEST ? [] : [localApi()])],
  // Tests run as if the contract were deployed at the Circle messenger's id (any valid C address).
  test: { include: ["test/**/*.test.ts"], env: { VITE_PORTICO: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP" } },
} as never);
