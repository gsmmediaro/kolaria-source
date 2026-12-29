import fs from "node:fs";
// @workflow/core is patched (patches/@workflow%2Fcore@4.8.9.patch) to
// statically import "@fantasticfour/world-upstash" because Workers cannot
// resolve a runtime-computed specifier. Bundlers resolve that specifier by
// walking node_modules upward from @workflow/core, so the package must be
// reachable from there. bun patchedDependencies only links declared deps
// inside the patched package dir, so we add this link before the workflows
// worker build.
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const worldDir = path.dirname(
  require.resolve("@fantasticfour/world-upstash/package.json")
);
const coreDir = path.dirname(require.resolve("@workflow/core/package.json"));
const linkDir = path.join(coreDir, "node_modules", "@fantasticfour");
const link = path.join(linkDir, "world-upstash");
if (fs.existsSync(link)) {
  console.log("cf-link-workflow-world: already linked");
} else {
  fs.mkdirSync(linkDir, { recursive: true });
  fs.symlinkSync(worldDir, link, "dir");
  console.log("cf-link-workflow-world: linked", link, "->", worldDir);
}
