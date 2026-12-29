// CF build helper: `export const instant` requires cacheComponents, which is
// disabled under NEXTJS_ENV=cloudflare because workersd never fires the
// setTimeout-based PPR/instant resume (page responses hang forever). Next
// validates the export from source AST, so a webpack loader cannot remove it:
// we strip the lines in place, run the build, then restore every file.
// Each stripped file keeps a sibling `<file>.cfbak` backup; --restore re-applies
// them if a killed build left the tree modified.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const appDir = path.join(appRoot, "src/app");
const INSTANT_RE =
  /^export\s+const\s+instant\s*=\s*(?:true|false)\s*;?[ \t]*$/gm;
const BAK = ".cfbak";

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (/\.(tsx|ts|jsx|js)$/.test(entry.name)) {
      yield full;
    }
  }
}

function restore() {
  const backups = [];
  for (const dir of [appDir]) {
    (function scan(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) {
          scan(full);
        } else if (e.name.endsWith(BAK)) {
          backups.push(full);
        }
      }
    })(dir);
  }
  for (const bak of backups) {
    fs.renameSync(bak, bak.slice(0, -BAK.length));
  }
  if (backups.length > 0) {
    console.log(`cf-strip-instant: restored ${backups.length} file(s)`);
  }
}

if (process.argv[2] === "--restore") {
  restore();
  process.exit(0);
}

// `bun script.mjs -- cmd` may not surface the literal `--` in argv; accept it
// for node compatibility but treat all trailing args as the command.
const cmd = process.argv.slice(2).filter((a) => a !== "--");
if (cmd.length === 0) {
  console.error(
    "usage: cf-strip-instant.mjs [--restore] -- <build command...>"
  );
  process.exit(2);
}

const stripped = [];
for (const file of walk(appDir)) {
  const src = fs.readFileSync(file, "utf8");
  if (!src.includes("instant")) {
    continue;
  }
  const out = src.replace(INSTANT_RE, "");
  if (out === src) {
    continue;
  }
  fs.copyFileSync(file, file + BAK);
  fs.writeFileSync(file, out);
  stripped.push(file);
}
console.log(`cf-strip-instant: stripped ${stripped.length} file(s)`);

try {
  const res = spawnSync(cmd[0], cmd.slice(1), {
    stdio: "inherit",
    shell: false,
  });
  process.exitCode = res.status ?? 1;
} finally {
  restore();
}
