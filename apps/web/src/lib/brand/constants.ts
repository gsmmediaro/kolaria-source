import type { BrandAssetPaths, BrandColor, BrandFont } from "~types/brand";

export const BRAND_ASSETS: BrandAssetPaths = {
  mark: {
    svg: "/marketing/kolaria-mark.svg",
    png: "/marketing/kolaria-mark.png",
  },
  wordmark: {
    svg: "/marketing/kolaria-wordmark.svg",
    png: "/marketing/kolaria-wordmark.png",
  },
  wordmarkDark: {
    svg: "/marketing/kolaria-wordmark-dark.svg",
    png: "/marketing/kolaria-wordmark-dark.png",
  },
};

export const BRAND_COLORS: BrandColor[] = [
  {
    name: "Primary",
    hex: "#009eb0",
    value: "#009eb0",
    usage: "Accent color for links, buttons, and highlights.",
  },
  {
    name: "Lavender",
    hex: "#7dd3e0",
    value: "#7dd3e0",
    usage: "Fill color of the Kolaria mark.",
  },
  {
    name: "Ink",
    hex: "#1E1E1E",
    value: "#1E1E1E",
    usage: "Stroke color of the Kolaria mark.",
  },
  {
    name: "Cream",
    hex: "#F6F3F1",
    value: "#F6F3F1",
    usage: "Tile behind the mark on dark surfaces.",
  },
  {
    name: "Background Light",
    hex: "#FFFFFF",
    value: "hsl(0 0% 100%)",
    usage: "Default light surface.",
  },
  {
    name: "Background Dark",
    hex: "#131316",
    value: "hsl(233 7% 8%)",
    usage: "Default dark surface.",
  },
];

export const BRAND_FONTS: BrandFont[] = [
  {
    name: "Inter",
    fontClassName: "font-sans",
    role: "Primary typeface for UI, headings, and body copy.",
    googleFontsUrl: "https://fonts.google.com/specimen/Inter",
  },
  {
    name: "Instrument Serif",
    fontClassName: "font-instrument",
    role: "Display typeface for editorial accents.",
    googleFontsUrl: "https://fonts.google.com/specimen/Instrument+Serif",
  },
];

export const FONT_SAMPLE = "The quick brown fox jumps over the lazy dog";
