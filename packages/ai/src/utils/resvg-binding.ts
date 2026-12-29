/**
 * Resvg binding that keeps @resvg/resvg-js out of the static module graph.
 * Turbopack/OpenNext cannot place native .node addons into Worker ESM; a
 * static `import "@resvg/resvg-js"` fails CF builds. Node/Railway still load
 * the real package at runtime via createRequire + a non-literal module id.
 */

import { createRequire } from "node:module";

type ResvgModule = typeof import("@resvg/resvg-js");
type ResvgCtor = ResvgModule["Resvg"];
type ResvgInstance = InstanceType<ResvgCtor>;

const nodeRequire = createRequire(import.meta.url);

function loadResvgCtor(): ResvgCtor {
  if (process.env.NEXTJS_ENV === "cloudflare") {
    throw new Error("@resvg/resvg-js is not available on Cloudflare Workers");
  }
  // Split the id so bundlers do not statically resolve the native package.
  const id = ["@resvg", "resvg-js"].join("/");
  return (nodeRequire(id) as ResvgModule).Resvg;
}

export class Resvg {
  #inner: ResvgInstance;

  constructor(svg: string, options?: ConstructorParameters<ResvgCtor>[1]) {
    const Ctor = loadResvgCtor();
    this.#inner = new Ctor(svg, options);
  }

  render(): ReturnType<ResvgInstance["render"]> {
    return this.#inner.render();
  }
}
