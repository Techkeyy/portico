// Proves api/ runs as native ESM with no bundler: compile api/ and what it imports to plain JS, import every endpoint with node.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const out = resolve(".nodecheck");
rmSync(out, { recursive: true, force: true });
try {
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.node.json"], { stdio: "inherit" });
  writeFileSync(resolve(out, "package.json"), '{"type":"module"}');
  const files = readdirSync(resolve(out, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  for (const f of files) {
    const m = await import(pathToFileURL(resolve(out, "api", f)).href);
    const exported = Object.keys(m).filter((k) => typeof m[k] === "function");
    console.log("imported", `api/${f}`, "exports:", exported.join(", "));
    if (!exported.some((k) => k === "GET" || k === "POST")) throw new Error(`${f} exports no GET or POST`);
  }
  console.log(`OK: ${files.length} endpoints imported with plain node ${process.version}`);
} finally {
  if (existsSync(out)) rmSync(out, { recursive: true, force: true });
}
