// G-mètre : accélérations longitudinale (freinage / accélération) et latérale (virages), en g.
// Source principale : les capteurs de mouvement du téléphone. Sans capteurs (ou en démo),
// on retombe sur une estimation tirée du GPS : variation de vitesse et de cap.

import { angleDiff, clamp } from './geo.js';

const G = 9.80665;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function screenAngle() {
  if (typeof window.orientation === 'number') return (window.orientation + 360) % 360;
  return screen.orientation?.angle ?? 0;
}

export class GMeter {
  constructor() {
    this.long = 0; // + = accélération, − = freinage
    this.lat = 0; // + = vers la droite
    this.peak = 0;
    this.source = 'gps';
    this.gravity = null;
    this.sensorAt = 0;
    this.prevFix = null;
    this.gps = { long: 0, lat: 0 };
    this.raw = { long: 0, lat: 0 };
    // Signe appris en comparant capteurs et GPS : le support du téléphone peut être orienté autrement.
    this.corr = { long: 0, lat: 0 };
    this.forceGps = false;
    this.onMotion = this.onMotion.bind(this);
  }

  /** À appeler depuis un appui de l'utilisateur : iOS exige un geste pour autoriser les capteurs. */
  async enableSensors() {
    try {
      const DM = window.DeviceMotionEvent;
      if (!DM) return false;
      if (typeof DM.requestPermission === 'function') {
        const res = await DM.requestPermission();
        if (res !== 'granted') return false;
      }
      window.addEventListener('devicemotion', this.onMotion);
      return true;
    } catch {
      return false;
    }
  }

  onMotion(e) {
    const ag = e.accelerationIncludingGravity;
    if (!ag || ag.x == null) return;
    const total = [ag.x, ag.y, ag.z];
    const a = e.acceleration;
    const hasLinear = a && a.x != null;

    // Estimation lente de la gravité, pour savoir où est la verticale.
    const gInst = hasLinear ? sub(total, [a.x, a.y, a.z]) : total;
    if (!this.gravity) this.gravity = gInst;
    else this.gravity = this.gravity.map((v, i) => v + (gInst[i] - v) * 0.04);
    const gn = norm(this.gravity);
    if (gn < 4) return;
    const up = scale(this.gravity, 1 / gn);

    const lin = hasLinear ? [a.x, a.y, a.z] : sub(total, this.gravity);
    const horiz = sub(lin, scale(up, dot(lin, up)));

    // Avant de la voiture : le dos du téléphone (écran tourné vers le conducteur).
    let fwd = sub([0, 0, -1], scale(up, -up[2]));
    const fn = norm(fwd);
    if (fn < 0.25) return; // téléphone posé à plat : direction inconnue, le GPS prend le relais
    fwd = scale(fwd, 1 / fn);

    const ang = screenAngle();
    const rightDev = ang === 90 ? [0, -1, 0] : ang === 270 ? [0, 1, 0] : ang === 180 ? [-1, 0, 0] : [1, 0, 0];
    let right = sub(rightDev, scale(up, dot(rightDev, up)));
    const rn = norm(right);
    if (rn < 0.25) return;
    right = scale(right, 1 / rn);

    const k = 0.18;
    this.raw.long += (dot(horiz, fwd) / G - this.raw.long) * k;
    this.raw.lat += (dot(horiz, right) / G - this.raw.lat) * k;
    this.sensorAt = performance.now();
  }

  /** Estimation GPS, à chaque nouvelle position. */
  onFix(fix) {
    const prev = this.prevFix;
    this.prevFix = fix;
    if (!prev) return;
    const dt = ((fix.t - prev.t) / 1000) * (fix.rate || 1);
    if (dt < 0.1 || dt > 4) return;
    const long = (fix.speed - prev.speed) / dt / G;
    let lat = 0;
    if (fix.heading != null && prev.heading != null && fix.speed > 2) {
      const yaw = (angleDiff(prev.heading, fix.heading) * Math.PI) / 180 / dt;
      lat = (fix.speed * yaw) / G;
    }
    const k = fix.demo ? 0.35 : 0.5;
    this.gps.long += (clamp(long, -1.2, 1.2) - this.gps.long) * k;
    this.gps.lat += (clamp(lat, -1.2, 1.2) - this.gps.lat) * k;

    // Apprentissage du signe des capteurs quand le GPS mesure une accélération nette.
    if (!fix.demo && performance.now() - this.sensorAt < 500) {
      if (Math.abs(this.gps.long) > 0.06) this.corr.long = clamp(this.corr.long * 0.98 + this.raw.long * this.gps.long, -1, 1);
      if (Math.abs(this.gps.lat) > 0.06) this.corr.lat = clamp(this.corr.lat * 0.98 + this.raw.lat * this.gps.lat, -1, 1);
    }
  }

  /** Valeurs lissées à afficher. À appeler à chaque image. */
  frame() {
    const sensorFresh = !this.forceGps && performance.now() - this.sensorAt < 600;
    this.source = sensorFresh ? 'sensor' : 'gps';
    let tLong, tLat;
    if (sensorFresh) {
      tLong = this.raw.long * (this.corr.long < -0.02 ? -1 : 1);
      tLat = this.raw.lat * (this.corr.lat < -0.02 ? -1 : 1);
    } else {
      tLong = this.gps.long;
      tLat = this.gps.lat;
    }
    this.long += (tLong - this.long) * 0.2;
    this.lat += (tLat - this.lat) * 0.2;
    const mag = Math.hypot(this.long, this.lat);
    if (mag > this.peak) this.peak = mag;
    return { long: this.long, lat: this.lat, mag };
  }

  reset() {
    this.peak = 0;
    this.gravity = null;
    this.corr = { long: 0, lat: 0 };
  }
}
