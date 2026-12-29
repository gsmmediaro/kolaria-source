const URL_REGEX = /\/+$/;

function normalizeUrl(url: string): string {
  return url.replace(URL_REGEX, "");
}

export const EMAIL_CONFIG = {
  /**
   * Site URL for marketing site (logo, assets, etc.)
   * Falls back to production URL if not set
   */
  getSiteUrl(): string {
    return normalizeUrl(
      process.env.NEXT_PUBLIC_SITE_URL || "https://kolaria.com"
    );
  },

  /**
   * App/Dashboard URL for the Dashboard application
   * Falls back to production URL if not set
   */
  getAppUrl(): string {
    return normalizeUrl(
      process.env.NEXT_PUBLIC_APP_URL || "https://app.kolaria.com"
    );
  },

  /**
   * Get the email-safe PNG icon URL (uses site URL)
   */
  getLogoUrl(): string {
    const siteUrl = this.getSiteUrl();
    return `${siteUrl}/marketing/kolaria-mark.png`;
  },

  /**
   * Horizontal mark + “Kolaria” lockup. PNG so email clients can render it.
   */
  getWordmarkUrl(): string {
    const siteUrl = this.getSiteUrl();
    return `${siteUrl}/marketing/kolaria-wordmark.png`;
  },

  /**
   * Reply-to email address
   */
  replyTo: "gsmmedia.ro@gmail.com",

  /**
   * From email address for automated notification emails.
   * Use a subdomain sender so notification mail does not share the apex domain.
   */
  from: "Kolaria <notifications@notifications.kolaria.com>",

  /**
   * Physical mailing address (matches Legal Notice / CAN-SPAM).
   */
  physicalAddress: {
    name: "GSM MEDIA S.R.L.",
    street: "Strada Apusului nr. 19A",
    locality: "Strejnicu, Prahova",
    country: "Romania",
  },
} as const;
