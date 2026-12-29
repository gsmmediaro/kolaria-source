/** Cloudflare preview stub: no syntax highlighting in the Worker bundle. */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function codeToHtml(code, _opts) {
  return `<pre class="shiki"><code>${escapeHtml(code)}</code></pre>`;
}

export async function createHighlighter() {
  return {
    codeToHtml: (code) =>
      `<pre class="shiki"><code>${escapeHtml(code)}</code></pre>`,
    dispose() {},
  };
}

export const bundledLanguages = {};
export const bundledThemes = {};
export default {
  codeToHtml,
  createHighlighter,
  bundledLanguages,
  bundledThemes,
};
