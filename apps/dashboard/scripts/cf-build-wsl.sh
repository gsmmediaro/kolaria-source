#!/usr/bin/env bash
# Clean OpenNext Cloudflare build in the WSL-native clone (no hand patches).
# Uses @opennextjs/cloudflare 1.20.17 workerd resolution for pg/Hyperdrive.
set -euo pipefail
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/bin:/bin:$PATH"
cd "$HOME/kolaria-cf/apps/dashboard"
echo "bun=$(command -v bun)"
bun --version
bun run --filter=@kolaria/geo build
export NEXTJS_ENV=cloudflare
exec bun ./node_modules/@opennextjs/cloudflare/dist/cli/index.js build
