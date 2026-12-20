// Source de position : le GPS du téléphone, ou un trajet simulé le long de l'itinéraire (mode démo).
// Chaque position émise a la forme { p: [lng, lat], speed (m/s), heading (°), accuracy (m), t (ms) }.

import { bearing, haversine, clamp } from './geo.js';

export class RealLocation {
  constructor(onFix, onError) {
    this.onFix = onFix;
    this.onError = onError;
    this.watchId = null;
    this.prev = null;
  }

  start() {
    if (!('geolocation' in navigator)) {
      this.onError({ code: 0, message: 'Géolocalisation indisponible' });
      return;
    }
    this.stop();
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.#handle(pos),
      (err) => this.onError(err),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
  }

  stop() {
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }

  #handle(pos) {
    const c = pos.coords;
    const fix = {
      p: [c.longitude, c.latitude],
      speed: Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null,
      heading: Number.isFinite(c.heading) && c.heading >= 0 ? c.heading : null,
      accuracy: c.accuracy || 20,
      t: pos.timestamp || Date.now(),
    };
    const prev = this.prev;
    if (prev) {
      const dt = (fix.t - prev.t) / 1000;
      const d = haversine(prev.p, fix.p);
      // Certains navigateurs ne donnent ni vitesse ni cap : on les déduit du déplacement.
      if (fix.speed == null) fix.speed = dt > 0.2 && dt < 6 ? d / dt : prev.speed || 0;
      if (fix.heading == null || fix.speed < 1.2) {
        fix.heading = d > 4 && fix.speed >= 1.2 ? bearing(prev.p, fix.p) : prev.heading;
      }
    }
    if (fix.speed == null) fix.speed = 0;
    if (fix.speed < 0.4) fix.speed = 0;
    this.prev = fix;
    this.onFix(fix);
  }
}

/** Fait rouler une voiture virtuelle le long d'un itinéraire, pour essayer l'interface sans conduire. */
export class DemoLocation {
  constructor(onFix) {
    this.onFix = onFix;
    this.timer = null;
    this.rate = 1;
  }

  start(route) {
    this.stop();
    this.route = route;
    this.s = 0;
    this.v = 0;
    this.last = performance.now();
    this.#emit();
    this.timer = setInterval(() => this.#tick(), 200);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Vitesse visée (m/s) : celle prévue pour l'étape, avec un ralentissement avant chaque manœuvre. */
  #targetSpeed() {
    const { steps, maneuvers, line } = this.route;
    let i = steps.length - 1;
    while (i > 0 && steps[i].s0 > this.s) i--;
    const s1 = i + 1 < steps.length ? steps[i + 1].s0 : line.length;
    const len = s1 - steps[i].s0;
    let v = steps[i].duration > 0 && len > 0 ? len / steps[i].duration : 12;
    v = clamp(v * 1.08, 6, 38);

    const next = maneuvers.find((m) => m.s > this.s + 1);
    if (next) {
      const d = next.s - this.s;
      const corner =
        next.kind === 'arrive' ? 0 :
        next.kind === 'uturn' ? 3 :
        next.kind.startsWith('sharp') ? 4.5 :
        next.kind === 'left' || next.kind === 'right' ? 6.5 :
        next.kind === 'roundabout' ? 7.5 : 16;
      // Freinage confortable : on ne dépasse pas la vitesse qui permet de ralentir à temps.
      v = Math.min(v, Math.sqrt(corner * corner + 2 * 2.2 * Math.max(0, d - 6)));
    }
    return v;
  }

  #tick() {
    const now = performance.now();
    const dt = Math.min(0.5, (now - this.last) / 1000) * this.rate;
    this.last = now;
    const target = this.#targetSpeed();
    const dv = clamp(target - this.v, -3.2 * dt, 2.0 * dt);
    this.v = Math.max(0, this.v + dv);
    this.s = Math.min(this.route.line.length, this.s + this.v * dt);
    this.#emit();
    if (this.s >= this.route.line.length) this.stop();
  }

  #emit() {
    const at = this.route.line.pointAt(this.s);
    this.onFix({ p: at.p, speed: this.v, heading: at.brg, accuracy: 4, t: Date.now(), demo: true, rate: this.rate });
  }
}
