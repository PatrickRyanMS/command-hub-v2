import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dirs = [
  "config",
  "scripts",
  "services/local-preview",
  "src/hub",
  "src/runner",
  "src/ui",
  "tests",
];

for (const dir of dirs) {
  mkdirSync(join(root, dir), { recursive: true });
}
console.log(`Initialized directories: ${dirs.join(", ")}`);
