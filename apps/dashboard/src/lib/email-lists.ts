/**
 * Lazy loaders for the disposable/free email domain corpora.
 *
 * `mailchecker` and `free-email-domains-list` ship multi-MiB domain tables.
 * Statically importing them pulls those tables into the eager module graph of
 * every server route that transitively imports auth or onboarding code, which
 * measurably increases worker cold-start evaluation cost. The checks below are
 * only ever needed inside request handlers, so the corpora are loaded on first
 * use and cached for the lifetime of the isolate.
 */

let mailcheckerPromise: Promise<typeof import("mailchecker")> | undefined;
let freeEmailDomainsPromise:
  | Promise<typeof import("free-email-domains-list")>
  | undefined;

function loadMailchecker() {
  mailcheckerPromise ??= import("mailchecker");
  return mailcheckerPromise;
}

function loadFreeEmailDomains() {
  freeEmailDomainsPromise ??= import("free-email-domains-list");
  return freeEmailDomainsPromise;
}

export async function isDisposableEmail(email: string): Promise<boolean> {
  const { isValid } = await loadMailchecker();
  return !isValid(email);
}

export async function isFreeEmailAddress(email: string): Promise<boolean> {
  const { isFreeEmail } = await loadFreeEmailDomains();
  return isFreeEmail(email);
}

export async function isFreeEmailDomain(domain: string): Promise<boolean> {
  const { DOMAINS } = await loadFreeEmailDomains();
  return DOMAINS.has(domain.toLowerCase());
}
