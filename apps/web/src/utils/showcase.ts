import type { ShowcaseCompany } from "~types/showcase";

export const SHOWCASE_COMPANIES: readonly ShowcaseCompany[] = [];

const MDX_EXTENSION_REGEX = /\.mdx$/;

export function getShowcaseCompany(slug: string) {
  return SHOWCASE_COMPANIES.find((company) => company.slug === slug);
}

export function getShowcaseEntrySlug(infoPath: string) {
  return infoPath.split("/").pop()?.replace(MDX_EXTENSION_REGEX, "") ?? "";
}
