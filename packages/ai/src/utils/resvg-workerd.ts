/** Cloudflare Workers cannot load @resvg/resvg-js native .node addons. */

class ResvgUnsupported {
  constructor(_svg: string, _options?: unknown) {
    throw new Error("@resvg/resvg-js is not available on Cloudflare Workers");
  }

  render(): { asPng: () => Buffer } {
    throw new Error("@resvg/resvg-js is not available on Cloudflare Workers");
  }
}

export const Resvg =
  ResvgUnsupported as unknown as typeof import("@resvg/resvg-js").Resvg;
