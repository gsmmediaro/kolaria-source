const KOLARIA_MARK_SIZE = 240;

/** Kolaria mark as an SVG string — same shape as `<Notra />`. */
export function notraMarkSvg(_stroke: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${KOLARIA_MARK_SIZE}" height="${KOLARIA_MARK_SIZE}" viewBox="0 0 ${KOLARIA_MARK_SIZE} ${KOLARIA_MARK_SIZE}" fill="none"><defs><radialGradient id="kolaria-sphere" cx="38%" cy="30%" r="85%"><stop offset="0%" stop-color="#7df1fa"/><stop offset="55%" stop-color="#24d4df"/><stop offset="100%" stop-color="#15adba"/></radialGradient></defs><circle cx="120" cy="120" r="114" fill="url(#kolaria-sphere)"/><rect x="82.5" y="88" width="20" height="50" rx="10" fill="#111316"/><rect x="137.5" y="88" width="20" height="50" rx="10" fill="#111316"/></svg>`;
}
