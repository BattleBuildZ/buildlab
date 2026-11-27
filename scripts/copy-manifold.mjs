// Copies the Manifold geometry engine (a small JS loader and its WASM file) from node_modules into public/manifold, where
// the browser loads it from. Runs after `npm install` and before `dev` and `build`, so the copies are never committed.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "manifold-3d");
const to = join(root, "public", "manifold");
if (!existsSync(join(from, "manifold.wasm"))) {
  console.warn("copy-manifold: manifold-3d is not installed yet, skipping.");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
for (const f of ["manifold.js", "manifold.wasm"]) copyFileSync(join(from, f), join(to, f));
console.log("copy-manifold: copied the geometry engine to public/manifold");
