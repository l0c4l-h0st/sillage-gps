// Données routières embarquées : limitations de vitesse et panneaux, tirés d'OpenStreetMap
// et rangés par petites cases géographiques dans le dossier `data/`. Seules les cases
// autour du véhicule sont téléchargées. Le pack est fabriqué par tools/build-road-data.py.

import { haversine } from './geo.js';

const ROOT = new URL('../data/', import.meta.url);
const LOAD_RADIUS = 900; // mètres : on garde de l'avance sur le véhicule
const KEEP_RADIUS = 9000; // au-delà, les cases sont oubliées
const M_LAT = 110540;

/** Décode un tracé au format « polyline » (précision 1e-5) en [[lng, lat], …]. */
function decodePolyline(str) {
  const coords = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0, value = 0, byte;
      do {
        byte = str.charCodeAt(i++) - 63;
        value |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = value & 1 ? ~(value >> 1) : value >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    coords.push([lng / 1e5, lat / 1e5]);
  }
  return coords;
}

function readCell(raw, center) {
  const ways = (raw.w || []).map(([line, f, oneway, b]) => {
    const coords = decodePolyline(line);
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of coords) {
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    }
    // f : limite dans le sens du tracé ; b : dans l'autre sens ; oneway : 0 non, 1 sens du tracé, 2 inverse.
    return { coords, f, b: b ?? f, oneway, box: [w, s, e, n] };
  });
  const signs = (raw.s || []).map(([kind, lng, lat, brg]) => ({ kind, p: [lng, lat], brg }));
  return { ways, signs, center };
}

export class RoadData {
  constructor() {
    this.packs = []; // { id, name, date, dx, dy, cells: Set }
    this.cells = new Map(); // « pack/case » -> { ways, signs, center } | { loading } | { retryAt }
    this.ready = this.#loadIndex();
  }

  async #loadIndex() {
    try {
      const list = await (await fetch(new URL('index.json', ROOT))).json();
      this.packs = await Promise.all(
        (list.packs || []).map(async (id) => {
          const res = await fetch(new URL(`${id}/index.json`, ROOT));
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const idx = await res.json();
          return { id, name: idx.name, date: idx.date, dx: idx.cell[0], dy: idx.cell[1], cells: new Set(idx.cells) };
        }),
      );
    } catch {
      this.packs = []; // pas de pack : l'application s'en passe
    }
  }

  /** Vrai si cette position est couverte par un pack embarqué. */
  covers(p) {
    return this.packs.some((k) => k.cells.has(`${Math.floor(p[0] / k.dx)}_${Math.floor(p[1] / k.dy)}`));
  }

  /** Cases chargées qui touchent le carré de `radius` mètres autour de p. */
  #around(p, radius, visit) {
    const dLat = radius / M_LAT;
    const dLng = radius / (M_LAT * Math.cos((p[1] * Math.PI) / 180));
    for (const k of this.packs) {
      for (let cx = Math.floor((p[0] - dLng) / k.dx); cx <= Math.floor((p[0] + dLng) / k.dx); cx++) {
        for (let cy = Math.floor((p[1] - dLat) / k.dy); cy <= Math.floor((p[1] + dLat) / k.dy); cy++) {
          const name = `${cx}_${cy}`;
          if (k.cells.has(name)) visit(k, name, [(cx + 0.5) * k.dx, (cy + 0.5) * k.dy]);
        }
      }
    }
  }

  /** À appeler à chaque position : télécharge les cases proches, oublie les lointaines. */
  update(p) {
    this.#around(p, LOAD_RADIUS, (pack, name, center) => {
      const key = `${pack.id}/${name}`;
      const cell = this.cells.get(key);
      if (cell && (cell.ways || cell.loading || Date.now() < cell.retryAt)) return;
      this.cells.set(key, { loading: true });
      fetch(new URL(`${pack.id}/c${name}.json`, ROOT))
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((raw) => this.cells.set(key, readCell(raw, center)))
        .catch(() => this.cells.set(key, { retryAt: Date.now() + 30000 }));
    });
    if (this.cells.size > 40) {
      for (const [key, cell] of this.cells) {
        if (cell.center && haversine(cell.center, p) > KEEP_RADIUS) this.cells.delete(key);
      }
    }
  }

  /** Routes à limitation connue dont l'emprise passe à moins de `radius` mètres de p. */
  waysNear(p, radius) {
    const dLat = radius / M_LAT;
    const dLng = radius / (M_LAT * Math.cos((p[1] * Math.PI) / 180));
    const out = [];
    this.#around(p, radius, (pack, name) => {
      const cell = this.cells.get(`${pack.id}/${name}`);
      if (!cell?.ways) return;
      for (const way of cell.ways) {
        const [w, s, e, n] = way.box;
        if (p[0] < w - dLng || p[0] > e + dLng || p[1] < s - dLat || p[1] > n + dLat) continue;
        out.push(way);
      }
    });
    return out;
  }

  /** Panneaux à moins de `radius` mètres de p. */
  signsNear(p, radius) {
    const out = [];
    this.#around(p, radius, (pack, name) => {
      const cell = this.cells.get(`${pack.id}/${name}`);
      if (!cell?.signs) return;
      for (const sign of cell.signs) {
        if (haversine(sign.p, p) <= radius) out.push(sign);
      }
    });
    return out;
  }
}
