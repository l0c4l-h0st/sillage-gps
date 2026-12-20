// Limitation de vitesse de la route sur laquelle on roule, lue dans OpenStreetMap.
// Là où un pack de données est embarqué (voir roaddata.js), on s'en sert directement.
// Ailleurs, on télécharge les routes proches par zones via l'API Overpass. Dans les deux
// cas, on cherche ensuite la route qui correspond à la position et au cap.

import { angleDiff, haversine, nearestOnPath, clamp } from './geo.js';

// Deux serveurs publics : si l'un ne répond pas, la demande suivante part sur l'autre.
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const IMPLICIT = {
  'fr:urban': 50,
  'fr:rural': 80,
  'fr:motorway': 130,
  'fr:zone30': 30,
  'fr:zone20': 20,
  'fr:living_street': 20,
  'be:urban': 50,
  'be:motorway': 120,
  'ch:urban': 50,
  'ch:rural': 80,
  'ch:motorway': 120,
  'de:urban': 50,
  'de:rural': 100,
  'es:urban': 50,
  'es:motorway': 120,
  'it:urban': 50,
  'it:motorway': 130,
  'lu:urban': 50,
  'lu:rural': 90,
  'lu:motorway': 130,
};

/** Lit une valeur OSM « maxspeed » et renvoie des km/h, ou null si elle n'est pas exploitable. */
export function parseMaxspeed(raw) {
  if (!raw) return null;
  const v = String(raw).trim().toLowerCase();
  const implicit = IMPLICIT[v] ?? IMPLICIT[v.replace('zone:', 'fr:zone')];
  if (implicit) return implicit;
  const m = v.match(/^(\d{1,3})(?:\s*(km\/h|kmh|kph|mph))?$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!n) return null;
  return m[2] === 'mph' ? Math.round(n * 1.609344) : n;
}

export class SpeedLimits {
  constructor(road) {
    this.road = road; // pack embarqué, facultatif
    this.ways = []; // routes reçues d'Overpass : { f, b, oneway, coords: [[lng, lat], …] }
    this.center = null;
    this.radius = 0;
    this.loading = false;
    this.retryAt = 0;
    this.current = null;
    this.candidate = null;
    this.candidateCount = 0;
    this.lastMatchPos = null;
    this.server = 0;
  }

  /** Renvoie la limite en km/h pour cette position, ou null si elle est inconnue. */
  update(fix) {
    let found;
    if (this.road?.covers(fix.p)) {
      found = this.#match(fix, this.road.waysNear(fix.p, 30));
    } else {
      this.#maybeFetch(fix);
      found = this.#match(fix, this.ways);
    }

    if (found != null) {
      this.lastMatchPos = fix.p;
      if (found === this.current) {
        this.candidate = null;
      } else if (found === this.candidate) {
        // Deux lectures identiques de suite avant de changer l'affichage, pour éviter les sauts aux carrefours.
        if (++this.candidateCount >= 2) {
          this.current = found;
          this.candidate = null;
        }
      } else {
        this.candidate = found;
        this.candidateCount = 1;
        if (this.current == null) this.current = found;
      }
    } else if (this.current != null && this.lastMatchPos && haversine(this.lastMatchPos, fix.p) > 150) {
      // Plus aucune route connue depuis 150 m : mieux vaut ne rien afficher qu'une limite périmée.
      this.current = null;
    }
    return this.current;
  }

  #match(fix, ways) {
    if (!ways.length) return null;
    const maxDist = clamp(fix.accuracy || 12, 12, 25);
    const useHeading = fix.heading != null && (fix.speed || 0) > 3;
    let best = null;
    for (const way of ways) {
      const near = nearestOnPath(fix.p, way.coords);
      if (near.dist > maxDist) continue;
      let limit = way.f || way.b;
      if (useHeading) {
        const d = Math.abs(angleDiff(near.brg, fix.heading));
        if (Math.min(d, 180 - d) > 35) continue;
        // On roule dans le sens du tracé de la route, ou à rebours ?
        const forward = d <= 90;
        if ((way.oneway === 1 && !forward) || (way.oneway === 2 && forward)) continue; // chaussée d'en face
        limit = forward ? way.f : way.b;
      }
      if (!limit) continue;
      if (!best || near.dist < best.dist) best = { dist: near.dist, limit };
    }
    return best ? best.limit : null;
  }

  #maybeFetch(fix) {
    const now = Date.now();
    if (this.loading || now < this.retryAt) return;
    if (this.center && haversine(this.center, fix.p) < this.radius * 0.55) return;
    const radius = Math.round(clamp((fix.speed || 0) * 28, 350, 1600));
    this.loading = true;
    this.#fetch(fix.p, radius)
      .then((ways) => {
        this.ways = ways;
        this.center = fix.p;
        this.radius = radius;
      })
      .catch(() => {
        // Serveur occupé ou hors réseau : on retente plus tard, sur l'autre serveur, sans gêner le reste.
        this.server = (this.server + 1) % OVERPASS.length;
        this.retryAt = Date.now() + 20000;
      })
      .finally(() => {
        this.loading = false;
      });
  }

  async #fetch(p, radius) {
    const query =
      `[out:json][timeout:8];way(around:${radius},${p[1].toFixed(5)},${p[0].toFixed(5)})` +
      `[highway][maxspeed];out tags geom qt;`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`${OVERPASS[this.server]}?data=${encodeURIComponent(query)}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const ways = [];
      for (const el of data.elements || []) {
        if (el.type !== 'way' || !el.geometry) continue;
        const limit = parseMaxspeed(el.tags?.maxspeed);
        if (limit == null) continue;
        ways.push({ f: limit, b: limit, oneway: 0, coords: el.geometry.map((g) => [g.lon, g.lat]) });
      }
      return ways;
    } finally {
      clearTimeout(timer);
    }
  }
}
