#!/usr/bin/env node
import { spawnSync } from "node:child_process";
/** Cross-platform Effect source bootstrap (Windows-safe). Mirrors prepare-effect.sh. */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

if (
  process.env.VERCEL === "1" ||
  process.env.CI === "true" ||
  process.env.NODE_ENV === "production"
) {
  process.exit(0);
}

const repoDir = path.join(".repos", "effect");
const repoUrl = "https://github.com/Effect-TS/effect-smol";

if (existsSync(path.join(repoDir, ".git"))) {
  process.exit(0);
}

mkdirSync(".repos", { recursive: true });
const r = spawnSync("git", ["clone", repoUrl, repoDir], { stdio: "inherit" });
if ((r.status ?? 1) !== 0) {
  console.error("prepare-effect: git clone failed");
  process.exit(r.status || 1);
}
