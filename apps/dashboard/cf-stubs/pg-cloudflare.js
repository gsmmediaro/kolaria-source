// Optional pg Cloudflare socket; Hyperdrive covers DB on Workers.
export function CloudflareSocket() {
  throw new Error("pg-cloudflare socket unused; use Hyperdrive");
}
export default { CloudflareSocket };
