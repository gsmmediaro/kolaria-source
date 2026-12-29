// Stub logger for the OpenNext node-middleware bundle on Workers.
export function initLogger() {}
export function lockLogger() {}
export const log = {
  error: () => {},
  warn: () => {},
  info: () => {},
  debug: () => {},
};
export default { initLogger, lockLogger, log };
