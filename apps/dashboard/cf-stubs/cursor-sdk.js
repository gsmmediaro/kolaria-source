export const Agent = {
  create() {
    return Promise.reject(new Error("cursor sdk is not available on workers"));
  },
};

export function JsonlLocalAgentStore() {
  return {};
}
