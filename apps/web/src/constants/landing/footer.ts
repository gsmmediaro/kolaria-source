import { Discord } from "@notra/ui/components/ui/svgs/discord";
import { Linkedin } from "@notra/ui/components/ui/svgs/linkedin";
import { Reddit } from "@notra/ui/components/ui/svgs/reddit";
import { XTwitter } from "@notra/ui/components/ui/svgs/twitter";
import { Youtube } from "@notra/ui/components/ui/svgs/youtube";

import type {
  FooterDitheringConfig,
  FooterLink,
  FooterLinkColumn,
  FooterSocialLink,
} from "@/types/landing/footer";
import { SOCIAL_LINKS } from "@/utils/social-links";

export const FOOTER_TAGLINE =
  "Find out what AI engines say about you, and fix it.";

export const FOOTER_DITHERING: FooterDitheringConfig = {
  speed: 0.57,
  shape: "wave",
  type: "4x4",
  size: 2.9,
  scale: 0.73,
  colorBack: "#00000000",
  colorFront: "#009eb04D",
};

export const FOOTER_SOCIAL_LINKS: readonly FooterSocialLink[] = [
  { label: "X", href: SOCIAL_LINKS.x, Icon: XTwitter },
  { label: "YouTube", href: SOCIAL_LINKS.youtube, Icon: Youtube },
  { label: "LinkedIn", href: SOCIAL_LINKS.linkedin, Icon: Linkedin },
  { label: "Discord", href: SOCIAL_LINKS.discord, Icon: Discord },
  { label: "Reddit", href: SOCIAL_LINKS.reddit, Icon: Reddit },
];

export const FOOTER_LINK_COLUMNS: readonly FooterLinkColumn[] = [
  {
    groups: [
      {
        title: "Product",
        links: [
          { label: "Features", href: "/features" },
          { label: "Pricing", href: "/pricing" },
          { label: "Changelog", href: "/changelog" },
          { label: "Examples", href: "/changelog" },
        ],
      },
      {
        title: "Integrations",
        links: [
          { label: "Marketplace", href: "/integrations" },
          { label: "Slack", href: "/integrations/slack" },
        ],
      },
    ],
  },
  {
    groups: [
      {
        title: "Developers",
        links: [
          {
            label: "MCP Server",
            href: "/mcp",
          },
        ],
      },
    ],
  },
  {
    groups: [
      {
        title: "Company",
        links: [
          { label: "About", href: "/about" },
          { label: "Contact", href: "/contact" },
        ],
      },
      {
        title: "Free Tools",
        links: [
          { label: "AI Crawler IP Checker", href: "/ip-checker" },
          { label: "X Thread Creator", href: "/twitter-thread-creator" },
          { label: "HTML to Figma", href: "/html-to-figma" },
          { label: "HTML to Paper", href: "/html-to-paper" },
        ],
      },
    ],
  },
];

export const FOOTER_LEGAL_LINKS: readonly FooterLink[] = [
  { label: "Privacy", href: "/privacy" },
  { label: "Legal", href: "/legal" },
  { label: "Source code", href: "/legal/source" },
  { label: "Terms", href: "/terms" },
];
