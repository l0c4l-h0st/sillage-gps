// Pictogrammes dessinés pour Sillage : flèches de manœuvre et icônes d'interface.
// Tout est en SVG, tracé au trait, sur une grille de 48 (manœuvres) ou 24 (interface).

const ARROW = 'fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"';

// Chaque flèche est décrite pour un virage à droite ; la version gauche est son miroir.
const SHAPES = {
  straight: '<path d="M24 41V9"/><path d="M14 19 24 9l10 10"/>',
  'slight-right': '<path d="M19 41V27c0-3 1-5 3-7l11-10"/><path d="M20 10h13v13"/>',
  right: '<path d="M16 41V25c0-4 3-7 7-7h15"/><path d="M30 9l9 9-9 9"/>',
  'sharp-right': '<path d="M16 41V17c0-3 3-4 5-2l15 16"/><path d="M36 18v13H23"/>',
  uturn: '<path d="M33 41V19a8.500 8.500 0 0 0-17 0v14"/><path d="M8 26l8 8 8-8"/>',
  'fork-right': '<path d="M24 41V29"/><path d="M24 29c0-6-9-8-9-17" opacity=".35"/><path d="M24 29c0-6 9-8 9-17"/><path d="M25 14l8-3 3 8"/>',
  'merge-right': '<path d="M24 41V9"/><path d="M14 19 24 9l10 10"/><path d="M38 41c0-9-14-9-14-18" opacity=".45"/>',
};

function mirror(inner) {
  return `<g transform="matrix(-1 0 0 1 48 0)">${inner}</g>`;
}

function roundabout(exit, leftHand) {
  // Anneau, entrée par le bas, et flèche de sortie placée selon le numéro de sortie.
  // Angles mathématiques : 0° = à droite, 90° = en face, 180° = à gauche.
  const angles = [0, 90, 180, 232, 250];
  const a = (angles[Math.min(exit, angles.length) - 1] * Math.PI) / 180;
  const dir = leftHand ? -1 : 1;
  const cx = 24, cy = 23, r = 9;
  const ex = cx + Math.cos(a) * r * dir, ey = cy - Math.sin(a) * r;
  const tx = cx + Math.cos(a) * (r + 11) * dir, ty = cy - Math.sin(a) * (r + 11);
  return (
    `<circle cx="${cx}" cy="${cy}" r="${r}" opacity=".4"/>` +
    `<path d="M24 43V32"/>` +
    `<path d="M${ex.toFixed(1)} ${ey.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}"/>` +
    `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="2.6" fill="currentColor"/>`
  );
}

const ARRIVE =
  '<path d="M24 42s11-11.500 11-20a11 11 0 1 0-22 0c0 8.500 11 20 11 20z"/><circle cx="24" cy="21" r="3.600" fill="currentColor"/>';

/** Icône SVG d'une manœuvre ({ kind, exit, leftHand }). */
export function maneuverIcon(m) {
  let inner;
  if (!m) inner = SHAPES.straight;
  else if (m.kind === 'arrive') inner = ARRIVE;
  else if (m.kind === 'roundabout') inner = roundabout(m.exit || 1, m.leftHand);
  else if (m.kind.endsWith('-left')) inner = mirror(SHAPES[m.kind.replace('-left', '-right')] || SHAPES.straight);
  else if (m.kind === 'left') inner = mirror(SHAPES.right);
  else inner = SHAPES[m.kind] || SHAPES.straight;
  return `<svg viewBox="0 0 48 48" ${ARROW} aria-hidden="true">${inner}</svg>`;
}

const UI = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';

const UI_SHAPES = {
  search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500 21 21"/>',
  settings:
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.200"/><circle cx="9" cy="17" r="2.200"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  star: '<path d="M12 3.500l2.600 5.400 5.900.800-4.300 4.100 1.050 5.850L12 16.900l-5.250 2.750L7.800 13.800 3.500 9.700l5.900-.800z"/>',
  home: '<path d="M4 11.200 12 4.500l8 6.700"/><path d="M6.500 9.800V19.500h11V9.800"/>',
  work: '<rect x="3.500" y="7.500" width="17" height="12" rx="2.200"/><path d="M9 7.500V5.500h6v2M3.500 13h17"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  pin: '<path d="M12 21s6-6.200 6-11a6 6 0 1 0-12 0c0 4.800 6 11 6 11z"/><circle cx="12" cy="10" r="2"/>',
  center: '<path d="M12 3.500 19 20l-7-3.500L5 20z"/>',
  trash: '<path d="M5 7h14M9.500 7V5h5v2M7 7l.800 12.500h8.400L17 7"/>',
};

export function uiIcon(name) {
  return `<svg viewBox="0 0 24 24" ${UI} aria-hidden="true">${UI_SHAPES[name] || ''}</svg>`;
}

// ---------- Panneaux routiers ----------

const SIGNS = {
  // Stop : octogone rouge.
  s: '<path d="M10.2 2.5h11.6l7.7 7.7v11.6l-7.7 7.7H10.2l-7.7-7.7V10.2z" fill="#d9262c" stroke="#fff" stroke-width="2"/>' +
    '<text x="16" y="19.4" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="700" font-size="9.4" letter-spacing="0.3" fill="#fff">STOP</text>',
  // Cédez le passage : triangle pointe en bas.
  g: '<path d="M3.2 5h25.6L16 28z" fill="#fff" stroke="#d9262c" stroke-width="3.4" stroke-linejoin="round"/>',
  // Feu tricolore.
  f: '<rect x="9.5" y="2" width="13" height="28" rx="4" fill="#1b1d26" stroke="#fff" stroke-width="1.6"/>' +
    '<circle cx="16" cy="8.4" r="3" fill="#ff4a40"/><circle cx="16" cy="16" r="3" fill="#ffb020"/><circle cx="16" cy="23.6" r="3" fill="#3ddc84"/>',
  // Ralentisseur : triangle de danger avec une bosse.
  r: '<path d="M16 3.5 29.5 27h-27z" fill="#fff" stroke="#d9262c" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M8.6 23.2h3.2c1.3 0 1.6-4.4 4.2-4.4s2.9 4.4 4.2 4.4h3.2" fill="none" stroke="#14121c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  // Passage à niveau : triangle de danger avec une voie ferrée.
  p: '<path d="M16 3.5 29.5 27h-27z" fill="#fff" stroke="#d9262c" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M13.6 13.5 11.4 24M18.4 13.5 20.6 24M11.6 16.8h8.8M10.8 20.6h10.4" fill="none" stroke="#14121c" stroke-width="1.9" stroke-linecap="round"/>',
};

export function signIcon(kind) {
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${SIGNS[kind] || ''}</svg>`;
}
