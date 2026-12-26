import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function findBin(name) {
  const binDir = path.join(root, "node_modules", ".bin");
  const candidates = process.platform === "win32" ? [`${name}.exe`, `${name}.cmd`, name] : [name];
  for (const c of candidates) {
    const full = path.join(binDir, c);
    if (fs.existsSync(full)) return full;
  }
  return name;
}

function step(cmd, args) {
  const res = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

step("node", ["scripts/run-bend.mjs", "prove"]);
step("node", ["scripts/run-bend.mjs", "build"]);
step(findBin("vite"), ["build"]);

const childEnv = { ...process.env };
delete childEnv.ELECTRON_RUN_AS_NODE;
const app = spawn(findBin("electron"), ["."], {
  cwd: root,
  stdio: "inherit",
  env: childEnv,
});
app.on("exit", (code) => process.exit(code ?? 0));
