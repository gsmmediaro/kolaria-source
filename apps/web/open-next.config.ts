import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

// Same proven kolaria OpenNext pattern as apps/dashboard.
// Requires @opennextjs/cloudflare + wrangler as web devDependencies.
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
});
