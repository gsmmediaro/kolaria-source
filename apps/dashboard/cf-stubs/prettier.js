/** Prettier stub for Cloudflare preview Worker. */
export default {
  format: async (code) => code,
  check: async () => true,
};
export async function format(code) {
  return code;
}
