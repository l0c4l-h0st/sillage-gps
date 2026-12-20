// Affichage tête haute : compteur, chrono, manœuvre, mini-carte du trajet, G-mètre.
// Chaque fonction n'écrit dans la page que si la valeur a changé.

import { clamp, fmtChrono, fmtClock, fmtDistance, fmtDuration } from './geo.js';
import { maneuverIcon, signIcon, uiIcon } from './icons.js';
import { SIGN_NAMES } from './signs.js';
import { ui } from './scale.js';

const $ = (id) => document.getElementById(id);
const ACCENT = '#ff2bd6';

function setText(el, text) {
  if (el.__t !== text) {
    el.__t = text;
    el.textContent = text;
  }
}

function setHtml(el, html) {
  if (el.__h !== html) {
    el.__h = html;
    el.innerHTML = html;
  }
}

const kmh = (v) => String(Math.round(v));
const km = (m) => (m / 1000 >= 100 ? String(Math.round(m / 1000)) : (m / 1000).toFixed(1).replace('.', ','));

// ---------- Compteur ----------

const ARC = { cx: 100, cy: 100, r: 84, from: 135, sweep: 270 };

function polar(r, deg) {
  const a = (deg * Math.PI) / 180;
  return [ARC.cx + r * Math.cos(a), ARC.cy + r * Math.sin(a)];
}

class Speedo {
  constructor() {
    this.root = $('speedo');
    this.arc = $('spArc');
    this.value = $('spValue');
    this.limitEl = $('spLimit');
    this.limitValue = $('spLimitValue');
    this.mark = $('spLimitMark');
    const [x0, y0] = polar(ARC.r, ARC.from);
    const [x1, y1] = polar(ARC.r, ARC.from + ARC.sweep);
    const d = `M${x0.toFixed(2)} ${y0.toFixed(2)}A${ARC.r} ${ARC.r} 0 1 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
    $('spTrack').setAttribute('d', d);
    this.arc.setAttribute('d', d);
    this.len = (2 * Math.PI * ARC.r * ARC.sweep) / 360;
    this.mark.setAttribute('d', 'M0 -93V-75');
    this.shown = 0;
    this.setMax(160);
  }

  setMax(max) {
    if (this.max === max) return;
    this.max = max;
    const step = max > 200 ? 20 : 10;
    let html = '';
    for (let v = 0; v <= max; v += step) {
      const major = v % (step * 2) === 0;
      const ang = ARC.from + (ARC.sweep * v) / max;
      const [a, b] = polar(major ? 66 : 69, ang);
      const [c, d] = polar(73, ang);
      html += `<line class="sp-tick${major ? ' major' : ''}" x1="${a.toFixed(1)}" y1="${b.toFixed(1)}" x2="${c.toFixed(1)}" y2="${d.toFixed(1)}"/>`;
    }
    $('spTicks').innerHTML = html;
  }

  /** speed en km/h (valeur réelle), limit en km/h ou null. */
  update(speed, limit, dt) {
    // L'aiguille lumineuse glisse, le chiffre reste net.
    this.shown += (speed - this.shown) * (1 - Math.exp(-dt / 0.25));
    if (this.max === 160 && speed > 152) this.setMax(260);
    else if (this.max === 260 && speed < 120) this.setMax(160);
    const frac = clamp(this.shown / this.max, 0, 1);
    const dash = `${(this.len * frac).toFixed(1)} ${this.len.toFixed(1)}`;
    if (this.dash !== dash) {
      this.dash = dash;
      this.arc.style.strokeDasharray = dash;
      this.arc.style.opacity = frac < 0.004 ? '0' : '1';
    }
    setText(this.value, kmh(speed));

    if (limit !== this.limit) {
      this.limit = limit;
      this.limitEl.hidden = limit == null;
      this.mark.toggleAttribute('hidden', limit == null);
      if (limit != null) {
        setText(this.limitValue, String(limit));
        const ang = ARC.from + ARC.sweep * clamp(limit / this.max, 0, 1) - 270;
        this.mark.setAttribute('transform', `translate(100 100) rotate(${ang.toFixed(1)})`);
      }
    }
    if (limit != null && this.markMax !== this.max) {
      this.markMax = this.max;
      const ang = ARC.from + ARC.sweep * clamp(limit / this.max, 0, 1) - 270;
      this.mark.setAttribute('transform', `translate(100 100) rotate(${ang.toFixed(1)})`);
    }
    // Petite marge pour ne pas clignoter à 1 km/h près.
    const over = limit != null && speed > limit + 3;
    if (over !== this.over) {
      this.over = over;
      this.root.classList.toggle('over', over);
    }
  }
}

// ---------- Mini-carte du trajet ----------

class MiniMap {
  constructor() {
    this.canvas = $('miniCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.label = $('miniLabel');
    this.pts = null; // itinéraire allégé : [{ x, y, s }]
    this.resize();
  }

  resize() {
    const dpr = Math.min((window.devicePixelRatio || 1) * ui.scale, 3);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(this.w * dpr));
    this.canvas.height = Math.max(1, Math.round(this.h * dpr));
    this.dpr = dpr;
  }

  setRoute(route) {
    if (!route) {
      this.pts = null;
      return;
    }
    const { coords, line } = route;
    const stepN = Math.max(1, Math.ceil(coords.length / 700));
    const pts = [];
    for (let i = 0; i < coords.length; i += stepN) pts.push({ ll: coords[i], s: line.cum[i] });
    const last = coords.length - 1;
    if (pts[pts.length - 1].s !== line.cum[last]) pts.push({ ll: coords[last], s: line.cum[last] });
    this.pts = pts;
  }

  #fit(lls, minSpanM) {
    let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
    for (const [x, y] of lls) {
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    }
    const lat0 = (s + n) / 2, lng0 = (w + e) / 2;
    const kx = Math.cos((lat0 * Math.PI) / 180) * 111320, ky = 110540;
    const spanX = Math.max((e - w) * kx, minSpanM), spanY = Math.max((n - s) * ky, minSpanM);
    const padX = 20, padTop = 26, padBottom = 16;
    const scale = Math.min((this.w - padX * 2) / spanX, (this.h - padTop - padBottom) / spanY);
    const cx = this.w / 2, cy = padTop + (this.h - padTop - padBottom) / 2;
    return (ll) => [cx + (ll[0] - lng0) * kx * scale, cy - (ll[1] - lat0) * ky * scale];
  }

  /** Dessine le tracé. `trail` sert quand aucun itinéraire n'est en cours. */
  draw({ veh, s, trail }) {
    const ctx = this.ctx;
    if (this.w < 40 || this.h < 40) return; // panneau masqué
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    let project;
    if (this.pts) {
      setText(this.label, 'Tracé');
      project = this.#fit(this.pts.map((p) => p.ll), 150);
      const xy = this.pts.map((p) => project(p.ll));
      // Partie déjà parcourue, éteinte.
      let split = this.pts.findIndex((p) => p.s > s);
      if (split < 0) split = this.pts.length;
      const here = veh ? project(veh.p) : xy[0];
      if (split > 0) {
        ctx.beginPath();
        xy.slice(0, split).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.lineTo(here[0], here[1]);
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      // Partie restante, lumineuse.
      if (split < xy.length) {
        ctx.beginPath();
        ctx.moveTo(here[0], here[1]);
        xy.slice(split).forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.shadowColor = ACCENT;
        ctx.shadowBlur = 9;
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      // Arrivée : un losange.
      const [ex, ey] = xy[xy.length - 1];
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = ACCENT;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-4.2, -4.2, 8.4, 8.4);
      ctx.strokeRect(-4.2, -4.2, 8.4, 8.4);
      ctx.restore();
    } else {
      setText(this.label, 'Trace');
      const lls = trail && trail.length ? trail.slice() : [];
      if (veh) lls.push(veh.p);
      if (!lls.length) return;
      project = this.#fit(lls, 500);
      if (lls.length > 1) {
        ctx.beginPath();
        lls.forEach((ll, i) => {
          const [x, y] = project(ll);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.shadowColor = ACCENT;
        ctx.shadowBlur = 7;
        ctx.strokeStyle = 'rgba(255,43,214,0.85)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    }

    if (veh) {
      const [x, y] = project(veh.p);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((veh.brg * Math.PI) / 180);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 6.5);
      ctx.lineTo(0, 3.5);
      ctx.lineTo(-6, 6.5);
      ctx.closePath();
      ctx.shadowColor = ACCENT;
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.restore();
    }
  }
}

// ---------- G-mètre ----------

class GDisplay {
  constructor() {
    this.canvas = $('gCanvas');
    this.ctx = this.canvas.getContext('2d');
    this.value = $('gValue');
    this.trail = [];
    this.max = 0.6;
    this.resize();
  }

  resize() {
    const dpr = Math.min((window.devicePixelRatio || 1) * ui.scale, 3);
    this.size = this.canvas.clientWidth;
    this.canvas.width = Math.max(1, Math.round(this.size * dpr));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    this.dpr = dpr;
  }

  draw({ long, lat, mag }) {
    const ctx = this.ctx, size = this.size, c = size / 2, R = c - 3;
    if (size < 20) return; // panneau masqué
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    for (const g of [0.25, 0.5]) {
      ctx.beginPath();
      ctx.arc(c, c, (R * g) / this.max, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.moveTo(c, c - R);
    ctx.lineTo(c, c + R);
    ctx.moveTo(c - R, c);
    ctx.lineTo(c + R, c);
    ctx.stroke();

    // Le point part du côté où l'on est poussé : vers l'avant au freinage, vers l'extérieur en virage.
    let x = -lat / this.max, y = long / this.max;
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    const px = c + x * R, py = c + y * R;
    this.trail.push([px, py]);
    if (this.trail.length > 22) this.trail.shift();
    this.trail.forEach(([tx, ty], i) => {
      ctx.fillStyle = `rgba(255,43,214,${((i / this.trail.length) * 0.32).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(tx, ty, 2.4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.shadowColor = ACCENT;
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(px, py, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    setText(this.value, mag.toFixed(2).replace('.', ','));
  }
}

// ---------- Ensemble ----------

export class Hud {
  constructor() {
    this.root = $('hud');
    document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = uiIcon(el.dataset.icon)));
    this.speedo = new Speedo();
    this.mini = new MiniMap();
    this.g = new GDisplay();
    this.toastTimer = null;
  }

  setMode(mode) {
    this.root.dataset.mode = mode;
    this.root.hidden = mode === 'start';
    $('destPill').hidden = mode !== 'free' || !$('placeCard').hidden;
    $('routeCard').hidden = mode !== 'preview';
    $('maneuver').hidden = mode !== 'nav';
    $('progress').hidden = mode !== 'nav';
    if (mode !== 'free') $('placeCard').hidden = true;
    const nav = mode === 'nav';
    setText($('c2Label'), nav ? 'Arrivée' : 'Distance');
    setText($('c3Label'), nav ? 'Reste' : 'Moyenne');
    setText($('c4Label'), nav ? 'Durée' : 'Max');
    requestAnimationFrame(() => this.resize());
  }

  resize() {
    this.mini.resize();
    this.g.resize();
  }

  /** Chrono et statistiques du trajet libre. */
  setFreeStats({ elapsedMs, distance, avgKmh, maxKmh }) {
    setText($('c1Value'), fmtChrono(elapsedMs));
    setHtml($('c2Value'), `${km(distance)}<small>km</small>`);
    setHtml($('c3Value'), avgKmh ? `${kmh(avgKmh)}<small>km/h</small>` : '–');
    setHtml($('c4Value'), maxKmh ? `${kmh(maxKmh)}<small>km/h</small>` : '–');
  }

  /** Chrono et arrivée pendant le guidage. */
  setNavStats({ elapsedMs, remainDist, remainTime, progress }) {
    setText($('c1Value'), fmtChrono(elapsedMs));
    setText($('c2Value'), fmtClock(new Date(Date.now() + remainTime * 1000)));
    const d = fmtDistance(remainDist);
    setHtml($('c3Value'), `${d.v}<small>${d.u}</small>`);
    setText($('c4Value'), fmtDuration(remainTime));
    const pct = `${(clamp(progress, 0, 1) * 100).toFixed(1)}%`;
    if (this.pct !== pct) {
      this.pct = pct;
      $('progressFill').style.width = pct;
      $('progressDot').style.left = pct;
    }
  }

  setChronoOnly(elapsedMs) {
    setText($('c1Value'), fmtChrono(elapsedMs));
  }

  setManeuver({ next, distToNext, then }, rerouting) {
    $('maneuver').classList.toggle('reroute', !!rerouting);
    if (rerouting) {
      setHtml($('manIcon'), maneuverIcon({ kind: 'uturn' }));
      setText($('manDist'), '···');
      setText($('manUnit'), '');
      setText($('manLabel'), 'Nouveau calcul');
      setText($('manRoad'), 'Tu as quitté le tracé');
      $('manThen').hidden = true;
      return;
    }
    if (!next) return;
    setHtml($('manIcon'), maneuverIcon(next));
    if (distToNext < 25 && next.kind !== 'arrive') {
      setText($('manDist'), 'Ici');
      setText($('manUnit'), '');
    } else {
      const d = fmtDistance(distToNext);
      setText($('manDist'), d.v);
      setText($('manUnit'), d.u);
    }
    setText($('manLabel'), next.label);
    setText($('manRoad'), next.road || '');
    $('manRoad').hidden = !next.road;
    $('manThen').hidden = !then;
    if (then) setHtml($('manThenIcon'), maneuverIcon(then));
  }

  /** Panneau à venir : { kind, dist } ou null pour ne rien afficher. */
  setSign(sign) {
    const el = $('signChip');
    el.hidden = !sign;
    if (!sign) return;
    setHtml($('signIcon'), signIcon(sign.kind));
    if (sign.dist < 15) {
      setText($('signDist'), 'Ici');
      setText($('signUnit'), '');
    } else {
      const d = fmtDistance(sign.dist);
      setText($('signDist'), d.v);
      setText($('signUnit'), d.u);
    }
    const label = `${SIGN_NAMES[sign.kind]} à ${Math.round(sign.dist / 10) * 10} mètres`;
    if (el.__label !== label) {
      el.__label = label;
      el.setAttribute('aria-label', label);
    }
  }

  toast(message, ms = 3200) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (el.hidden = true), ms);
  }

  setGpsState(message) {
    const el = $('gpsState');
    el.hidden = !message;
    if (message) setText(el, message);
  }
}

export { $, setText, kmh, km };
