// Which npm packages end up in the built bundle (and in which chunk), and which of them npm audit flags.
import { build } from "vite";
import { execSync } from "node:child_process";

const seen = new Map(); // package -> Set of "chunk (entry|lazy)"
const plugin = {
  name: "report",
  generateBundle(_o, bundle) {
    for (const c of Object.values(bundle)) {
      if (c.type !== "chunk") continue;
      for (const id of Object.keys(c.modules)) {
        const m = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id.replace(/\\/g, "/").split("node_modules/").slice(-2).join("node_modules/"));
        if (!m) continue;
        (seen.get(m[1]) ?? seen.set(m[1], new Set()).get(m[1])).add(`${c.fileName} (${c.isEntry ? "entry" : "lazy"})`);
      }
    }
  },
};
await build({ logLevel: "silent", plugins: [plugin], build: { outDir: ".bundle-report", emptyOutDir: true, write: true } });

let flagged = [];
try {
  execSync("npm audit --omit=dev --json", { stdio: ["ignore", "pipe", "ignore"] });
} catch (e) {
  flagged = Object.keys(JSON.parse(e.stdout.toString()).vulnerabilities);
}
console.log(`${seen.size} packages in the bundle; ${flagged.length} packages flagged by npm audit (production deps).`);
const hits = flagged.filter((p) => seen.has(p));
console.log("flagged AND in the bundle:", hits.length ? "" : "none");
for (const p of hits) console.log(" ", p, [...seen.get(p)].join(", "));
console.log("flagged and not in the bundle:", flagged.filter((p) => !seen.has(p)).join(", "));
