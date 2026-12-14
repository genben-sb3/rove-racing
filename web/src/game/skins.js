// Car skins: the player's own paint job (visual only, the simulation never looks at it). A skin is
// { color, accent, pattern, finish }; null means the team livery. Travels to the other players in multiplayer.

export const SKIN_PATTERNS = [
  { id: 'team', label: 'Team' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'split', label: 'Split' },
  { id: 'fade', label: 'Fade' },
  { id: 'chevron', label: 'Arrows' },
  { id: 'blackout', label: 'Blackout' },
  { id: 'checker', label: 'Checker' },
  { id: 'signature', label: 'Signature', owner: true },
];
export const SKIN_FINISHES = [
  { id: 'gloss', label: 'Gloss' },
  { id: 'matte', label: 'Matte' },
  { id: 'metallic', label: 'Metallic' },
  { id: 'chrome', label: 'Chrome' },
  { id: 'holo', label: 'Holo', owner: true },
];
export const SKIN_PRESETS = [
  { id: 'ice', name: 'Ice', color: '#e8f1f8', accent: '#1f6bff', pattern: 'stripes', finish: 'gloss' },
  { id: 'lava', name: 'Lava', color: '#ff3b1f', accent: '#1b1b1f', pattern: 'fade', finish: 'gloss' },
  { id: 'toxic', name: 'Toxic', color: '#9bff2e', accent: '#101216', pattern: 'chevron', finish: 'matte' },
  { id: 'chrome', name: 'Mirror', color: '#c9ced6', accent: '#ff3b30', pattern: 'stripes', finish: 'chrome' },
  { id: 'violet', name: 'Violet', color: '#6b2bd9', accent: '#ff7ad9', pattern: 'split', finish: 'metallic' },
  { id: 'sunset', name: 'Sunset', color: '#ff7a1a', accent: '#e6197d', pattern: 'fade', finish: 'metallic' },
  { id: 'ocean', name: 'Ocean', color: '#0aa3b8', accent: '#ffffff', pattern: 'split', finish: 'gloss' },
  { id: 'gold', name: 'Gold rush', color: '#d4a017', accent: '#111318', pattern: 'stripes', finish: 'metallic' },
  { id: 'stealth', name: 'Stealth', color: '#2a2d33', accent: '#2bd96a', pattern: 'blackout', finish: 'matte' },
  { id: 'cherry', name: 'Cherry', color: '#b0102c', accent: '#f4f6fb', pattern: 'chevron', finish: 'gloss' },
  { id: 'mint', name: 'Mint', color: '#9fe8cf', accent: '#1b1b1f', pattern: 'team', finish: 'matte' },
  { id: 'flag', name: 'Flag', color: '#f4f6fb', accent: '#111318', pattern: 'checker', finish: 'gloss' },
  { id: 'karting', name: 'Kart Club', color: '#ffd400', accent: '#0d47ff', pattern: 'chevron', finish: 'gloss' },
];

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v, def) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : def);
const pick = (list, v, def) => (list.some((x) => x.id === v) ? v : def);
/**
 * A valid skin or null (anything from storage or the network goes through here). Driver and wheel
 * colours default to the car colours, so a car-only skin still gets a matching helmet.
 */
export function cleanSkin(s) {
  if (!s || typeof s !== 'object' || !HEX.test(s.color) || !HEX.test(s.accent)) return null;
  const color = s.color.toLowerCase(), accent = s.accent.toLowerCase();
  return {
    color, accent,
    pattern: pick(SKIN_PATTERNS, s.pattern, 'team'),
    finish: pick(SKIN_FINISHES, s.finish, 'gloss'),
    helmet: hex(s.helmet, accent), helmetAccent: hex(s.helmetAccent, color),
    helmetDesign: pick(HELMET_DESIGNS, s.helmetDesign, 'stripe'),
    suit: hex(s.suit, color),
    rim: hex(s.rim, '#30343b'), rimFinish: pick(RIM_FINISHES, s.rimFinish, 'satin'),
  };
}

/** Paint material settings for a finish. */
export function finishParams(finish) {
  switch (finish) {
    case 'matte': return { roughness: 0.78, metalness: 0.05, clearcoat: 0, clearcoatRoughness: 0.6 };
    case 'metallic': return { roughness: 0.3, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.08 };
    case 'chrome': return { roughness: 0.1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.04 };
    case 'holo': return { roughness: 0.18, metalness: 0.7, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [180, 620] };
    default: return { roughness: 0.38, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 };
  }
}

// ---- driver (helmet, suit) and wheels
export const HELMET_DESIGNS = [
  { id: 'stripe', label: 'Stripe' },
  { id: 'solid', label: 'Solid' },
  { id: 'cross', label: 'Cross' },
  { id: 'split', label: 'Two-tone' },
];
export const RIM_FINISHES = [
  { id: 'satin', label: 'Satin' },
  { id: 'gloss', label: 'Gloss' },
  { id: 'chrome', label: 'Chrome' },
];

/** The owner's signature skin (see owner.js): black chrome with a gold lightning bolt and holographic paint. */
export const SIGNATURE_SKIN = {
  color: '#14101f', accent: '#ffcf3a', pattern: 'signature', finish: 'holo',
  helmet: '#ffcf3a', helmetAccent: '#14101f', helmetDesign: 'cross', suit: '#1d1630', rim: '#ffcf3a', rimFinish: 'chrome',
};
