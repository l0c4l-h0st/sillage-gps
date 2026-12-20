// Panneaux à venir sur le trajet : stops, cédez-le-passage, feux, ralentisseurs, passages à niveau.
// Un panneau n'est retenu que s'il se trouve devant le véhicule, sur sa route, et s'il
// s'adresse à son sens de circulation.

import { angleDiff, bearing, haversine } from './geo.js';

export const SIGN_NAMES = {
  s: 'Stop',
  g: 'Cédez le passage',
  f: 'Feu',
  r: 'Ralentisseur',
  p: 'Passage à niveau',
};

/** Réglage « Panneaux annoncés » -> types de panneaux concernés. */
export const SIGN_SETS = {
  off: '',
  stop: 's',
  prio: 'sg',
  all: 'sgfrp',
};

const LOOK_AHEAD = 450; // mètres
const RAD = Math.PI / 180;

export class SignWatch {
  constructor(road) {
    this.road = road;
    this.last = [];
  }

  /**
   * Panneaux devant le véhicule, du plus proche au plus lointain : [{ kind, p, dist }].
   * `route` et `s` (position le long du tracé) sont donnés pendant le guidage ;
   * sinon on regarde droit devant, dans le cap du véhicule.
   */
  ahead({ p, heading, speed, route, s, kinds }) {
    if (!kinds) return (this.last = []);
    // À l'arrêt sans itinéraire, le cap n'est plus fiable : on garde ce qui était annoncé.
    if (!route && (heading == null || speed < 1.5)) return this.last;

    const found = [];
    for (const sign of this.road.signsNear(p, LOOK_AHEAD)) {
      if (!kinds.includes(sign.kind)) continue;
      let dist, course;
      if (route) {
        const q = route.line.project(sign.p, s - 30, s + LOOK_AHEAD + 150);
        if (q.dist > 8) continue;
        dist = q.s - s;
        course = route.line.pointAt(q.s).brg;
      } else {
        const d = haversine(p, sign.p);
        const off = angleDiff(heading, bearing(p, sign.p)) * RAD;
        dist = d * Math.cos(off);
        // Couloir étroit devant le véhicule, qui s'élargit un peu avec la distance.
        if (Math.abs(d * Math.sin(off)) > 7 + Math.max(0, dist) * 0.06 || dist > 300) continue;
        course = heading;
      }
      if (dist < -8 || dist > LOOK_AHEAD) continue;
      if (sign.brg >= 0 && Math.abs(angleDiff(course, sign.brg)) > 55) continue;
      found.push({ kind: sign.kind, p: sign.p, dist: Math.max(0, dist) });
    }
    found.sort((a, b) => a.dist - b.dist);
    // Un même panneau peut être décrit deux fois (deux nœuds voisins) : on n'en garde qu'un.
    this.last = found.filter((a, i) => !found.slice(0, i).some((b) => b.kind === a.kind && haversine(a.p, b.p) < 15));
    return this.last;
  }
}

/** Distance à partir de laquelle un panneau est annoncé, selon la vitesse (m/s). */
export const announceRange = (speed) => Math.min(300, Math.max(110, speed * 9));
