import { getConfiguredAppUrl } from "@notra/ai/utils/url";

export const SITE_CONFIG = {
  title: "Kolaria",
  description: "Kolaria - Content Management",
  url: getConfiguredAppUrl() ?? "http://localhost:3000",
} as const;
