// Suivi de la progression le long de l'itinéraire : position recalée sur le tracé,
// prochaine manœuvre, distance et temps restants, sortie de route, arrivée.

import { angleDiff, clamp } from './geo.js';

export class Guidance {
  constructor(route) {
    this.route = route;
    this.s = 0; // distance parcourue le long du tracé (m)
    this.sMax = 0;
    this.offCount = 0;
    this.wrongWay = 0;
    this.arrived = false;
  }

  /** Met à jour avec une position GPS. Renvoie l'état de guidage. */
  update(fix) {
    const { line } = this.route;
    const speed = fix.speed || 0;
    const tolerance = clamp((fix.accuracy || 15) * 1.5, 35, 70);

    // Recherche locale d'abord, autour de la dernière progression connue.
    let proj = line.project(fix.p, this.s - 60, this.s + Math.max(300, speed * 15));
    if (proj.dist > tolerance) {
      const wide = line.project(fix.p);
      if (wide.dist <= tolerance) proj = wide;
    }

    let snapped = null;
    if (proj.dist <= tolerance) {
      this.offCount = 0;
      this.s = proj.s;
      const at = line.pointAt(this.s);
      snapped = at;
      // Rouler à contresens du tracé pendant plusieurs secondes vaut une sortie de route.
      if (speed > 3 && fix.heading != null && Math.abs(angleDiff(at.brg, fix.heading)) > 140) this.wrongWay++;
      else this.wrongWay = 0;
      if (this.s > this.sMax) this.sMax = this.s;
    } else {
      this.offCount++;
    }

    const remainDist = Math.max(0, line.length - this.s);
    const offRoute = this.offCount >= 3 || this.wrongWay >= 6;

    if (!this.arrived && snapped && (remainDist < 25 || (remainDist < 45 && speed < 2))) this.arrived = true;

    return {
      s: this.s,
      snapped,
      distToRoute: proj.dist,
      offRoute,
      arrived: this.arrived,
      remainDist,
      remainTime: this.#remainingTime(),
      progress: line.length ? this.s / line.length : 0,
      ...this.#nextManeuvers(),
    };
  }

  #remainingTime() {
    const { steps, line } = this.route;
    if (!steps.length) return 0;
    let i = steps.length - 1;
    while (i > 0 && steps[i].s0 > this.s) i--;
    const s0 = steps[i].s0;
    const s1 = i + 1 < steps.length ? steps[i + 1].s0 : line.length;
    const frac = s1 > s0 ? clamp((s1 - this.s) / (s1 - s0), 0, 1) : 0;
    const after = i + 1 < steps.length ? steps[i + 1].remainFrom : 0;
    return frac * steps[i].duration + after;
  }

  #nextManeuvers() {
    const list = this.route.maneuvers;
    const idx = list.findIndex((m) => m.s > this.s - 8);
    if (idx < 0) return { next: list[list.length - 1] || null, distToNext: 0, then: null };
    const next = list[idx];
    const after = list[idx + 1];
    // On n'annonce la manœuvre suivante que si elle s'enchaîne rapidement.
    const then = after && after.s - next.s < 180 ? after : null;
    return { next, distToNext: Math.max(0, next.s - this.s), then };
  }
}
