import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const browser = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => existsSync(p));

const files = [
  "palette-comp-1",
  "palette-comp-2",
  "palette-comp-3",
];

for (const name of files) {
  const svgPath = join(ROOT, ".local-preview", `${name}.svg`);
  const pngPath = join(ROOT, ".local-preview", `${name}.png`);
  await execFileAsync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--window-size=1200,720",
      `--screenshot=${pngPath}`,
      pathToFileURL(svgPath).href,
    ],
    { windowsHide: true, timeout: 15_000 },
  );
  console.log(`Rendered ${pngPath}`);
}
