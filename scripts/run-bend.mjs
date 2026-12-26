import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function findBend() {
  const candidates = [];
  if (process.env.BEND_BIN) candidates.push(process.env.BEND_BIN);
  if (process.platform === "win32") {
    candidates.push(path.join(os.homedir(), ".bend", "bin", "bend.cmd"));
    candidates.push(path.join(os.homedir(), ".bend", "bin", "bend.exe"));
  } else {
    candidates.push(path.join(os.homedir(), ".bend", "bin", "bend"));
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "bend";
}

function runBend(args) {
  const bend = findBend();
  const isCmd = process.platform === "win32" && bend.toLowerCase().endsWith(".cmd");
  const res = isCmd
    ? spawnSync("cmd.exe", ["/c", bend, ...args], { cwd: root, stdio: "inherit" })
    : spawnSync(bend, args, { cwd: root, stdio: "inherit" });
  if (res.error) {
    console.error("Failed to invoke bend:", res.error.message);
    process.exit(1);
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const cmd = process.argv[2] ?? "build";
fs.mkdirSync(path.join(root, "src", "generated"), { recursive: true });
fs.mkdirSync(path.join(root, "build"), { recursive: true });

if (cmd === "prove") {
  console.log("[bend] Verifying LAWS.bend via PROOF.bend...");
  runBend(["PROOF.bend"]);
} else if (cmd === "build") {
  console.log("[bend] Compiling bend/voice.bend -> src/generated/voice-bend.mjs...");
  runBend(["bend/voice.bend", "-o", "src/generated/voice-bend.mjs"]);
} else if (cmd === "emit-c") {
  console.log("[bend] Emitting parallel C/GPU source -> build/voice-engine.c...");
  runBend(["bend/cli.bend", "-o", "build/voice-engine.c"]);
} else {
  console.error("Usage: node scripts/run-bend.mjs [prove|build|emit-c]");
  process.exit(1);
}
