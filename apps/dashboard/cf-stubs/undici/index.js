// Cloudflare Workers can't run real undici (no sockets; its llhttp.wasm trips
// "WebAssembly.instantiate disallowed by embedder"). The app uses undici only
// for custom fetch dispatchers (timeout overrides in withLongFetchTimeouts,
// SSRF-pinned connect.lookup in fetchPublicUrl). On workersd fetch is native,
// so dispatchers degrade to no-ops: Agent/Pool/Client construct and close()
// cleanly, and fetch delegates to globalThis.fetch. The dispatcher request
// option is ignored by native fetch, so fetchPublicUrl keeps its
// resolvePublicHttpUrl validation but loses IP pinning on CF (TOCTOU-safe for
// a preview, documented for the production cutover).
export class Dispatcher {
  dispatch() {
    throw new Error(
      "undici dispatchers are not available on Cloudflare Workers"
    );
  }
  // Workflow SDK chains interceptors via agent.compose(...) inside a Proxy;
  // a pass-through keeps construction working while dispatch stays inert.
  compose() {
    return this;
  }
  close() {
    return Promise.resolve();
  }
  destroy() {
    return Promise.resolve();
  }
}

export class Agent extends Dispatcher {}
export class Pool extends Dispatcher {}
export class Client extends Dispatcher {}
export class ProxyAgent extends Dispatcher {}
export class BalancedPool extends Dispatcher {}
export class RetryAgent extends Dispatcher {}
export class EnvHttpProxyAgent extends Dispatcher {}

let globalDispatcher = new Agent();
export function getGlobalDispatcher() {
  return globalDispatcher;
}
export function setGlobalDispatcher(dispatcher) {
  globalDispatcher = dispatcher;
}

export function fetch(...args) {
  return globalThis.fetch(...args);
}

export const errors = {};

export default {
  Agent,
  BalancedPool,
  Client,
  Dispatcher,
  EnvHttpProxyAgent,
  Pool,
  ProxyAgent,
  RetryAgent,
  errors,
  fetch,
  getGlobalDispatcher,
  setGlobalDispatcher,
};
