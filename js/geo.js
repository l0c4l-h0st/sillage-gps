// Outils géométriques : distances, caps, projection sur un tracé.
// Les points sont toujours [longitude, latitude] en degrés.

export const EARTH_R = 6371008.8;
const RAD = Math.PI / 180;
const M_PER_DEG = EARTH_R * RAD;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function haversine(a, b) {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function bearing(a, b) {
  const la1 = a[1] * RAD, la2 = b[1] * RAD, dLng = (b[0] - a[0]) * RAD;
  const y = Math.sin(dLng) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLng);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function destPoint(p, brg, dist) {
  const d = dist / EARTH_R, b = brg * RAD, la1 = p[1] * RAD, lo1 = p[0] * RAD;
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
  const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return [lo2 / RAD, la2 / RAD];
}

/** Écart signé le plus court de a vers b, dans [-180, 180]. */
export function angleDiff(a, b) {
  return ((b - a + 540) % 360) - 180;
}

export function lerpAngle(a, b, t) {
  return (a + angleDiff(a, b) * t + 360) % 360;
}

const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));

/** Tracé avec distances cumulées, pour suivre une progression le long d'un itinéraire. */
export class Polyline {
  constructor(coords) {
    this.c = coords;
    const n = coords.length;
    this.cum = new Float64Array(n);
    this.merc = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      const a = coords[i - 1], b = coords[i];
      this.cum[i] = this.cum[i - 1] + haversine(a, b);
      this.merc[i] = this.merc[i - 1] + Math.hypot((b[0] - a[0]) * RAD, mercY(b[1]) - mercY(a[1]));
    }
    this.length = n ? this.cum[n - 1] : 0;
  }

  /** Index du segment qui contient la distance s. */
  indexAt(s) {
    const cum = this.cum;
    let lo = 0, hi = cum.length - 1;
    if (hi < 1) return 0;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    return lo;
  }

  pointAt(s) {
    const c = this.c;
    if (c.length < 2) return { p: c[0] ? c[0].slice() : [0, 0], brg: 0, idx: 0 };
    s = clamp(s, 0, this.length);
    let i = this.indexAt(s);
    // On saute les segments de longueur nulle pour garder un cap exploitable.
    while (i < c.length - 2 && this.cum[i + 1] - this.cum[i] < 0.01) i++;
    const seg = this.cum[i + 1] - this.cum[i];
    const t = seg > 0 ? clamp((s - this.cum[i]) / seg, 0, 1) : 0;
    const a = c[i], b = c[i + 1];
    return {
      p: [lerp(a[0], b[0], t), lerp(a[1], b[1], t)],
      brg: seg > 0 ? bearing(a, b) : 0,
      idx: i,
    };
  }

  /** Fraction de la longueur en projection Mercator (celle que la carte utilise pour le dégradé du tracé). */
  mercFraction(s) {
    const total = this.merc[this.merc.length - 1];
    if (!total) return 0;
    s = clamp(s, 0, this.length);
    const i = this.indexAt(s);
    const seg = this.cum[i + 1] - this.cum[i];
    const t = seg > 0 ? (s - this.cum[i]) / seg : 0;
    return clamp(lerp(this.merc[i], this.merc[i + 1] ?? this.merc[i], t) / total, 0, 1);
  }

  /** Point du tracé le plus proche de p, cherché entre les distances sFrom et sTo. */
  project(p, sFrom = 0, sTo = this.length) {
    const c = this.c;
    const best = { dist: Infinity, s: 0, idx: 0 };
    if (c.length < 2) return best;
    const i0 = this.indexAt(clamp(sFrom, 0, this.length));
    const i1 = Math.min(c.length - 2, this.indexAt(clamp(sTo, 0, this.length)));
    const cos = Math.cos(p[1] * RAD);
    for (let i = i0; i <= i1; i++) {
      const a = c[i], b = c[i + 1];
      const ax = (a[0] - p[0]) * cos * M_PER_DEG, ay = (a[1] - p[1]) * M_PER_DEG;
      const bx = (b[0] - p[0]) * cos * M_PER_DEG, by = (b[1] - p[1]) * M_PER_DEG;
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? clamp(-(ax * dx + ay * dy) / l2, 0, 1) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best.dist) {
        best.dist = d;
        best.idx = i;
        best.s = this.cum[i] + t * (this.cum[i + 1] - this.cum[i]);
      }
    }
    return best;
  }

  bounds() {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of this.c) {
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    }
    return [[w, s], [e, n]];
  }
}

/** Distance d'un point à un tracé simple (liste de points), avec le cap du segment le plus proche. */
export function nearestOnPath(p, coords) {
  let best = { dist: Infinity, brg: 0 };
  const cos = Math.cos(p[1] * RAD);
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i], b = coords[i + 1];
    const ax = (a[0] - p[0]) * cos * M_PER_DEG, ay = (a[1] - p[1]) * M_PER_DEG;
    const bx = (b[0] - p[0]) * cos * M_PER_DEG, by = (b[1] - p[1]) * M_PER_DEG;
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? clamp(-(ax * dx + ay * dy) / l2, 0, 1) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.dist) best = { dist: d, brg: (Math.atan2(dx, dy) / RAD + 360) % 360 };
  }
  return best;
}

// ---------- Formats d'affichage (français) ----------

export function fmtDistance(m) {
  if (!isFinite(m)) return { v: '–', u: '' };
  if (m >= 10000) return { v: String(Math.round(m / 1000)), u: 'km' };
  if (m >= 1000) return { v: (m / 1000).toFixed(1).replace('.', ','), u: 'km' };
  if (m >= 300) return { v: String(Math.round(m / 50) * 50), u: 'm' };
  return { v: String(Math.max(0, Math.round(m / 10) * 10)), u: 'm' };
}

export function fmtDuration(sec) {
  if (!isFinite(sec)) return '–';
  const min = Math.max(1, Math.round(sec / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

export function fmtClock(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Chrono façon temps au tour : mm:ss.d, puis h:mm:ss au-delà d'une heure. */
export function fmtChrono(ms) {
  const t = Math.max(0, ms);
  const h = Math.floor(t / 3600000);
  const m = Math.floor((t % 3600000) / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const d = Math.floor((t % 1000) / 100);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}
