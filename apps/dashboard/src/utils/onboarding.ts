import { ONBOARDING_WEBSITE_PREFIX_REGEX } from "@notra/geo-core/constants/website-url";
import { ONBOARDING_HEARD_ABOUT_NOTRA_SOURCES } from "@notra/schemas/constants/dashboard/onboarding";
import { slugSchema } from "@notra/schemas/dashboard/organization";
import type { OnboardingHeardAboutNotraSource } from "@notra/schemas/types/dashboard/onboarding";

export function isHeardAboutNotraSource(
  value: string | null | undefined
): value is OnboardingHeardAboutNotraSource {
  return ONBOARDING_HEARD_ABOUT_NOTRA_SOURCES.some(
    (source) => source === value
  );
}

// compat for settings UI that reads the raw stored source
const HEARD_ABOUT_LABELS: Record<OnboardingHeardAboutNotraSource, string> = {
  x: "X / Twitter",
  linkedin: "LinkedIn",
  github: "GitHub",
  search: "Google",
  blog_or_newsletter: "Blog or newsletter",
  friend_or_colleague: "Friend or colleague",
  other: "Other",
};

export function getHeardAboutNotraLabel(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  return isHeardAboutNotraSource(value) ? HEARD_ABOUT_LABELS[value] : value;
}

export function stripWebsitePrefix(value: string): string {
  return value.replace(ONBOARDING_WEBSITE_PREFIX_REGEX, "");
}

export function slugify(value: string): string {
  return slugSchema.safeParse(value).data ?? "";
}

export function slugifyWhileTyping(value: string): string {
  const slug = slugify(value);
  return slug && /[-\s]$/.test(value) ? `${slug}-` : slug;
}
