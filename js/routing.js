// Calcul d'itinéraire avec OSRM (données OpenStreetMap), puis traduction des étapes
// en manœuvres affichables : une icône, un libellé court en français, la route à prendre.

import { Polyline } from './geo.js';

const SERVERS = [
  'https://routing.openstreetmap.de/routed-car',
  'https://router.project-osrm.org',
];

async function getJson(url, signal, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    // OSRM répond en JSON même en erreur (code « NoRoute », « NoSegment »…).
    const data = await res.json().catch(() => null);
    if (!data) throw new Error(`HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const SIDE_FR = { left: 'gauche', right: 'droite' };
const sideOf = (modifier = '') => (modifier.includes('left') ? 'left' : modifier.includes('right') ? 'right' : null);

function ordinal(n) {
  return n === 1 ? '1re' : `${n}e`;
}

function turnLabel(modifier) {
  switch (modifier) {
    case 'uturn': return { kind: 'uturn', label: 'Demi-tour' };
    case 'sharp left': return { kind: 'sharp-left', label: 'Serré à gauche' };
    case 'left': return { kind: 'left', label: 'À gauche' };
    case 'slight left': return { kind: 'slight-left', label: 'Légèrement à gauche' };
    case 'sharp right': return { kind: 'sharp-right', label: 'Serré à droite' };
    case 'right': return { kind: 'right', label: 'À droite' };
    case 'slight right': return { kind: 'slight-right', label: 'Légèrement à droite' };
    default: return { kind: 'straight', label: 'Tout droit' };
  }
}

function roadName(step) {
  const name = (step.name || '').trim();
  const ref = (step.ref || '').split(';')[0].trim();
  if (name && ref && !name.includes(ref)) return `${name} · ${ref}`;
  return name || ref || '';
}

function destinationsOf(step) {
  const d = (step.destinations || '').trim();
  if (!d) return '';
  // « A 6: Lyon, Marseille » → on garde les deux premières directions.
  const [head, tail] = d.includes(':') ? d.split(/:\s*/, 2) : ['', d];
  const towns = tail.split(/,\s*/).slice(0, 2).join(', ');
  return [head, towns].filter(Boolean).join(' → ');
}

/** Transforme une étape OSRM en manœuvre affichable, ou null si elle ne mérite pas d'annonce. */
function describe(step, nextStep) {
  const m = step.maneuver || {};
  const mod = m.modifier || '';
  const side = sideOf(mod);
  const straightish = !mod || mod === 'straight';
  const road = roadName(step);

  switch (m.type) {
    case 'depart':
    case 'notification':
    case 'use lane':
    case 'exit roundabout':
    case 'exit rotary':
      return null;

    case 'arrive':
      return {
        kind: 'arrive',
        label: side ? `Arrivée à ${SIDE_FR[side]}` : 'Arrivée',
        road: '',
      };

    case 'new name':
    case 'continue':
      if (straightish) return null;
      return { ...turnLabel(mod), road };

    case 'turn':
      return { ...turnLabel(mod), road };

    case 'end of road':
      return {
        kind: side || 'straight',
        label: side ? `Au bout, à ${SIDE_FR[side]}` : 'Au bout de la route',
        road,
      };

    case 'merge':
      return {
        kind: side === 'left' ? 'merge-left' : 'merge-right',
        label: 'Insertion',
        road,
      };

    case 'on ramp':
      return {
        kind: side === 'left' ? 'slight-left' : side === 'right' ? 'slight-right' : 'straight',
        label: 'Prendre la bretelle',
        road: destinationsOf(step) || road,
      };

    case 'off ramp': {
      const exits = (step.exits || '').split(';')[0].trim();
      return {
        kind: side === 'left' ? 'slight-left' : 'slight-right',
        label: exits ? `Sortie ${exits}` : 'Prendre la sortie',
        road: destinationsOf(step) || road,
      };
    }

    case 'fork':
      return {
        kind: side === 'left' ? 'fork-left' : 'fork-right',
        label: side ? `Rester à ${SIDE_FR[side]}` : 'Continuer',
        road: destinationsOf(step) || road,
      };

    case 'roundabout':
    case 'rotary': {
      const exit = m.exit || 1;
      // Le nom utile est celui de la route prise en sortant du rond-point.
      const after = nextStep ? roadName(nextStep) : '';
      return {
        kind: 'roundabout',
        exit,
        leftHand: step.driving_side === 'left',
        label: `Rond-point · ${ordinal(exit)} sortie`,
        road: after || road,
      };
    }

    case 'roundabout turn': {
      const t = turnLabel(mod);
      return { kind: t.kind, label: `Rond-point · ${t.label.toLowerCase()}`, road };
    }

    default:
      if (straightish) return null;
      return { ...turnLabel(mod), road };
  }
}

function buildRoute(osrmRoute, dest) {
  const steps = (osrmRoute.legs || []).flatMap((leg) => leg.steps || []);
  const coords = [];
  const startIdx = [];
  for (const step of steps) {
    const g = step.geometry?.coordinates || [];
    startIdx.push(Math.max(0, coords.length - 1));
    for (let i = 0; i < g.length; i++) {
      const last = coords[coords.length - 1];
      if (i === 0 && last && last[0] === g[0][0] && last[1] === g[0][1]) continue;
      coords.push(g[i]);
    }
  }
  if (coords.length < 2) throw new Error('Itinéraire vide');
  startIdx[0] = 0;

  const line = new Polyline(coords);
  const bounds = steps.map((step, i) => ({
    s0: line.cum[Math.min(startIdx[i], coords.length - 1)],
    duration: step.duration || 0,
  }));
  // Temps restant au début de chaque étape (somme des durées jusqu'à l'arrivée).
  let acc = 0;
  for (let i = bounds.length - 1; i >= 0; i--) {
    acc += bounds[i].duration;
    bounds[i].remainFrom = acc;
  }

  const maneuvers = [];
  steps.forEach((step, i) => {
    if (i === 0) return;
    const d = describe(step, steps[i + 1]);
    if (!d) return;
    maneuvers.push({ ...d, s: bounds[i].s0 });
  });
  if (!maneuvers.length || maneuvers[maneuvers.length - 1].kind !== 'arrive') {
    maneuvers.push({ kind: 'arrive', label: 'Arrivée', road: '', s: line.length });
  }

  return {
    line,
    coords,
    steps: bounds,
    maneuvers,
    distance: line.length,
    duration: osrmRoute.duration || acc,
    dest,
  };
}

/**
 * Calcule un itinéraire voiture de `from` à `to` ([lng, lat]).
 * `heading` (cap en degrés) oriente le départ dans le sens de la marche quand on roule déjà.
 */
export async function fetchRoute(from, to, { heading = null, signal } = {}) {
  const path = `${from[0].toFixed(6)},${from[1].toFixed(6)};${to[0].toFixed(6)},${to[1].toFixed(6)}`;
  const base = 'overview=false&geometries=geojson&steps=true';
  const variants = [];
  if (heading != null) variants.push(`${base}&bearings=${Math.round(heading) % 360},45;`);
  variants.push(base);

  let lastError = new Error('Aucun serveur d’itinéraire disponible');
  for (const server of SERVERS) {
    for (const query of variants) {
      try {
        const data = await getJson(`${server}/route/v1/driving/${path}?${query}`, signal);
        if (data.code === 'Ok' && data.routes?.[0]) return buildRoute(data.routes[0], to);
        lastError = new Error(data.code === 'NoRoute' ? 'Aucune route trouvée vers ce point' : data.message || data.code || 'Erreur');
        if (data.code === 'NoRoute') throw lastError;
      } catch (err) {
        if (signal?.aborted) throw err;
        lastError = err;
        if (err.message === 'Aucune route trouvée vers ce point') throw err;
      }
    }
  }
  throw lastError;
}
