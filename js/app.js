// Sillage — assemblage : position, carte, guidage et affichage.

import { MapView } from './map.js';
import { Hud, $, setText, kmh, km } from './hud.js';
import { store } from './store.js';
import { searchPlaces, reverseGeocode } from './geocode.js';
import { fetchRoute } from './routing.js';
import { Guidance } from './guidance.js';
import { RealLocation, DemoLocation } from './location.js';
import { GMeter } from './gmeter.js';
import { SpeedLimits } from './speedlimit.js';
import { RoadData } from './roaddata.js';
import { SignWatch, SIGN_SETS, announceRange } from './signs.js';
import { destPoint, haversine, lerpAngle, fmtChrono, fmtClock, fmtDistance, fmtDuration } from './geo.js';
import { uiIcon } from './icons.js';
import { ui, fitScreen } from './scale.js';
import { dayOrNight } from './sun.js';

const DEMO_ORIGIN = [5.3743, 43.2952]; // point de départ de la démo sans GPS (Marseille, Vieux-Port)
const SUN_FALLBACK = [2.35, 48.86]; // sans aucune position connue, le soleil est calculé pour Paris
const DEMO_RATES = [1, 4, 12];

const app = {
  mode: 'start', // start | free | preview | nav
  theme: null, // carte affichée : 'day' | 'night'
  fix: null,
  veh: null, // position affichée, lissée : { p, brg }
  target: null,
  route: null,
  guidance: null,
  nav: null,
  dest: null,
  limit: null,
  signs: [], // panneaux à venir : [{ kind, p, dist }]
  signsAt: 0,
  signShown: null,
  trail: [],
  trip: { elapsedMs: 0, distance: 0, maxKmh: 0 },
  rerouting: false,
  lastRerouteAt: 0,
  lastFixAt: 0,
  lastTouchAt: 0,
  pendingPlace: null,
  busy: null,
};

fitScreen();
const hud = new Hud();
app.theme = themeNow();
document.body.dataset.theme = app.theme;
applyBlocks();
const map = new MapView('map', {
  buildings3d: store.settings.buildings,
  view: store.settings.view,
  theme: app.theme,
  labels: store.settings.labels,
});
const gmeter = new GMeter();
const road = new RoadData();
const limits = new SpeedLimits(road);
const signs = new SignWatch(road);
const real = new RealLocation(onFix, onGpsError);
const demo = new DemoLocation(onFix);

const demoOn = () => !!store.settings.demo;
const demoRunning = () => demo.timer != null;

// ---------- Position ----------

function onFix(fix) {
  // Pendant une simulation, les vraies positions sont ignorées.
  if (!fix.demo && demoRunning()) return;
  const prev = app.fix;
  app.fix = fix;
  app.lastFixAt = performance.now();
  hud.setGpsState('');
  gmeter.onFix(fix);

  if (prev) {
    const d = haversine(prev.p, fix.p);
    if (fix.speed > 0.8 && d < 250) app.trip.distance += d;
  }
  app.trip.maxKmh = Math.max(app.trip.maxKmh, fix.speed * 3.6);
  const lastTrail = app.trail[app.trail.length - 1];
  if (!lastTrail || haversine(lastTrail, fix.p) > 12) {
    app.trail.push(fix.p);
    if (app.trail.length > 4000) app.trail.splice(0, 1000);
  }

  road.update(fix.p);
  app.limit = limits.update(fix);
  if (!fix.demo) store.setLastPos(fix.p);
  if (!prev) applyTheme(); // la première position peut changer l'heure du coucher du soleil

  let heading = fix.heading ?? app.target?.brg ?? 0;
  let p = fix.p;
  let snapS = null;

  if (app.mode === 'nav' && app.guidance) {
    const st = app.guidance.update(fix);
    app.nav = st;
    if (st.snapped && st.distToRoute < 30) {
      p = st.snapped.p;
      heading = st.snapped.brg;
      snapS = st.s;
    }
    map.setProgress(app.route.line.mercFraction(st.s));
    hud.setManeuver(st, app.rerouting);
    hud.setNavStats({ elapsedMs: app.trip.elapsedMs, ...st });
    if (st.arrived) {
      finishNav();
    } else if (st.offRoute && !fix.demo) {
      reroute();
    }
  } else {
    updateFreeStats();
  }

  app.target = { p, brg: heading, speed: fix.speed, at: performance.now(), snapS, rate: fix.rate || 1 };
  if (!app.veh) {
    app.veh = { p: p.slice(), brg: heading };
    map.snapTo(app.veh);
  }
  updateSigns();
}

// ---------- Carte de jour ou de nuit ----------

/** Carte à afficher : celle choisie dans les réglages ou, en « Auto », celle que donne le soleil ici. */
function themeNow() {
  const choice = store.settings.theme;
  if (choice !== 'auto') return choice;
  return dayOrNight(new Date(), app.fix?.p || store.lastPos || SUN_FALLBACK, app.theme);
}

function applyTheme() {
  const theme = themeNow();
  if (theme === app.theme) return;
  app.theme = theme;
  document.body.dataset.theme = theme;
  map.setTheme(theme);
}
setInterval(applyTheme, 30000);

// ---------- Blocs affichés ----------

/** Écran vertical : les blocs du bas montent haut, la carte garde le véhicule au-dessus d'eux. */
function fitFollow() {
  const k = ui.scale;
  const W = window.innerWidth / k, H = window.innerHeight / k;
  let inset = 0;
  if (H > W) {
    for (const id of ['chrono', 'minimap', 'cluster', 'demoBadge']) {
      const el = $(id);
      if (el.offsetParent !== null) inset = Math.max(inset, H - el.getBoundingClientRect().top / k);
    }
  }
  map.setBottomInset(inset);
}

/** Montre ou masque la mini-carte, le chrono et le G-mètre selon les réglages. */
function applyBlocks() {
  const { showMini, showChrono, showG } = store.settings;
  hud.root.dataset.mini = showMini === false ? 'off' : 'on';
  hud.root.dataset.chrono = showChrono === false ? 'off' : 'on';
  hud.root.dataset.g = showG === false ? 'off' : 'on';
  requestAnimationFrame(() => hud.resize());
}

// ---------- Panneaux à venir ----------

function updateSigns() {
  const t = app.target;
  const kinds = SIGN_SETS[store.settings.signs] ?? SIGN_SETS.prio;
  if (!t || app.mode === 'start' || app.mode === 'preview') {
    app.signs = [];
  } else {
    const onRoute = app.mode === 'nav' && t.snapS != null && app.route;
    app.signs = signs.ahead({
      p: t.p,
      heading: t.brg,
      speed: t.speed,
      route: onRoute ? app.route : null,
      s: t.snapS,
      kinds,
    });
  }
  app.signsAt = performance.now();
  map.setSigns(app.signs);
  showSign();
}

/** Pastille du prochain panneau : elle apparaît à l'approche et reste jusqu'au passage. */
function showSign() {
  const next = app.signs[0];
  const t = app.target;
  if (!next || !t) {
    app.signShown = null;
    return hud.setSign(null);
  }
  // Entre deux positions, la distance continue de décroître avec la vitesse.
  const age = Math.min((performance.now() - app.signsAt) / 1000, 1.5) * t.rate;
  const dist = Math.max(0, next.dist - t.speed * age);
  const key = `${next.kind}${next.p}`;
  if (dist <= announceRange(t.speed)) app.signShown = key;
  hud.setSign(app.signShown === key ? { kind: next.kind, dist } : null);
}

function onGpsError(err) {
  if (demoOn() && !app.fix) return useVirtualOrigin();
  if (err.code === 1) {
    hud.setGpsState('Position refusée. Autorise la localisation pour ce site dans les réglages du téléphone.');
  } else if (!app.fix) {
    hud.setGpsState('Recherche du signal GPS…');
  }
}

function useVirtualOrigin() {
  onFix({ p: DEMO_ORIGIN, speed: 0, heading: 0, accuracy: 5, t: Date.now(), demo: true });
}

function updateFreeStats() {
  const { elapsedMs, distance, maxKmh } = app.trip;
  hud.setFreeStats({
    elapsedMs,
    distance,
    avgKmh: elapsedMs > 20000 && distance > 50 ? distance / (elapsedMs / 1000) * 3.6 : 0,
    maxKmh: maxKmh > 1 ? maxKmh : 0,
  });
}

// ---------- Boucle d'affichage ----------

let lastFrame = performance.now();
let lastWall = Date.now();
let frameNo = 0;

function frame(now) {
  const dt = Math.min(0.1, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;
  const wall = Date.now();
  const rate = demoRunning() ? demo.rate : 1;
  if (app.mode !== 'start') app.trip.elapsedMs += (wall - lastWall) * rate;
  lastWall = wall;
  frameNo++;

  const t = app.target;
  if (t && app.veh) {
    // Entre deux positions GPS, on prolonge le mouvement pour un déplacement fluide.
    const age = Math.min((now - t.at) / 1000, 1.5) * t.rate;
    let tp = t.p, tb = t.brg;
    if (t.snapS != null && app.route) {
      const at = app.route.line.pointAt(t.snapS + t.speed * age);
      tp = at.p;
      tb = at.brg;
    } else if (t.speed > 0.5) {
      tp = destPoint(t.p, t.brg, t.speed * age);
    }
    const k = 1 - Math.exp(-dt / 0.16);
    app.veh.p[0] += (tp[0] - app.veh.p[0]) * k;
    app.veh.p[1] += (tp[1] - app.veh.p[1]) * k;
    app.veh.brg = lerpAngle(app.veh.brg, tb, 1 - Math.exp(-dt / 0.3));
  }

  const speedKmh = app.fix ? app.fix.speed * 3.6 : 0;

  if (app.mode !== 'start') {
    hud.speedo.update(speedKmh, app.limit, dt);
    hud.setChronoOnly(app.trip.elapsedMs);
    if (frameNo % 2 === 0) hud.g.draw(gmeter.frame());
    if (frameNo % 12 === 0) {
      hud.mini.draw({ veh: app.veh, s: app.nav ? app.nav.s : 0, trail: app.trail });
    }
    if (frameNo % 6 === 0) showSign();
    if (frameNo % 30 === 0) fitFollow();
    if (app.veh) {
      map.frame(app.veh, {
        speedKmh,
        nearManeuver: app.mode === 'nav' && app.nav && app.nav.distToNext < 220,
        dt,
      });
    }
    // Sans appui depuis un moment et en roulant, la carte revient d'elle-même sur le véhicule.
    if (!map.follow && app.mode !== 'preview' && app.veh && app.fix && app.fix.speed > 2.8 && now - app.lastTouchAt > 12000) {
      map.resumeFollow(app.veh, speedKmh);
    }
    // À l'arrêt, certains téléphones espacent les positions : on patiente plus longtemps avant d'alerter.
    const silence = app.fix && app.fix.speed > 2 ? 8000 : 45000;
    if (!demoOn() && app.fix && now - app.lastFixAt > silence) hud.setGpsState('Signal GPS perdu…');
  }
  requestAnimationFrame(frame);
}

map.onFollowChange = (following) => {
  if (!following) app.lastTouchAt = performance.now();
  $('recenter').hidden = following || app.mode === 'start' || app.mode === 'preview';
};

// ---------- Modes ----------

function setMode(mode) {
  app.mode = mode;
  hud.setMode(mode);
  $('recenter').hidden = map.follow || mode === 'start' || mode === 'preview';
  $('demoBadge').hidden = !demoOn() || mode === 'start' || mode === 'preview';
  updateSigns();
}

async function start({ asDemo }) {
  // Les capteurs se demandent en premier : iOS exige que ce soit pendant l'appui.
  const sensors = gmeter.enableSensors();
  if (asDemo) store.setSetting('demo', true);
  $('start').hidden = true;
  setMode('free');
  map.resize(ui.scale);
  resetTrip();
  keepAwake();
  await sensors;
  if (asDemo) {
    useVirtualOrigin();
  } else {
    hud.setGpsState('Recherche du signal GPS…');
    real.start();
    // En démo avec GPS autorisé mais muet, on part d'un point par défaut.
    if (demoOn()) setTimeout(() => !app.fix && useVirtualOrigin(), 5000);
  }
  syncSettingsUi();
}

function resetTrip() {
  app.trip = { elapsedMs: 0, distance: 0, maxKmh: 0 };
  app.trail = app.fix ? [app.fix.p] : [];
  gmeter.reset();
  lastWall = Date.now();
}

let wakeLock = null;
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    // refusé (batterie faible, onglet masqué) : sans gravité
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  applyTheme();
  if (app.mode !== 'start') keepAwake();
});

// ---------- Destination et itinéraire ----------

function hudInsets() {
  // Mesures ramenées à l'échelle de l'interface, celle dans laquelle la carte compte ses marges.
  const k = ui.scale;
  const W = window.innerWidth / k, H = window.innerHeight / k;
  const rect = (id) => {
    const el = $(id);
    if (el.offsetParent === null) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top / k, bottom: r.bottom / k, left: r.left / k, right: r.right / k };
  };
  let pad;
  if (H > W) {
    const top = (rect('topLeft')?.bottom ?? 60) + 16;
    const lows = [rect('minimap')?.top, rect('chrono')?.top].filter((v) => v != null);
    pad = { top, bottom: (lows.length ? H - Math.min(...lows) : 30) + 16, left: 36, right: 36 };
  } else if (app.mode === 'preview') {
    pad = { top: 48, bottom: 48, left: (rect('routeCard')?.right ?? 0) + 28, right: 48 };
  } else {
    pad = {
      top: (rect('chrono')?.bottom ?? 40) + 14,
      bottom: 36,
      left: (rect('minimap')?.right ?? 0) + 24,
      right: W - (rect('cluster')?.left ?? W) + 24,
    };
  }
  // La carte doit garder une zone libre suffisante, sinon l'ajustement échoue.
  if (W - pad.left - pad.right < 140) pad.left = pad.right = Math.max(20, (W - 140) / 2);
  if (H - pad.top - pad.bottom < 120) pad.top = pad.bottom = Math.max(20, (H - 120) / 2);
  return pad;
}

async function chooseDestination(place) {
  closeSheets();
  hidePlaceCard();
  if (!app.fix) {
    hud.toast('Position encore inconnue : attends le signal GPS.');
    return;
  }
  if (app.mode === 'nav') stopNav({ quiet: true });
  app.busy?.abort();
  const ctrl = (app.busy = new AbortController());
  hud.toast('Calcul de l’itinéraire…', 15000);
  try {
    const heading = app.fix.speed > 3 && !app.fix.demo ? app.fix.heading : null;
    const route = await fetchRoute(app.fix.p, place.p, { heading, signal: ctrl.signal });
    if (ctrl.signal.aborted) return;
    app.dest = place;
    app.route = route;
    await map.showRoute(route);
    setMode('preview');
    setText($('routeName'), place.name);
    const eta = fmtClock(new Date(Date.now() + route.duration * 1000));
    const d = fmtDistance(route.distance);
    setText($('routeInfo'), `${d.v} ${d.u} · ${fmtDuration(route.duration)} · arrivée ${eta}`);
    setText($('routeGo'), demoOn() ? 'Lancer la démo' : 'Départ');
    $('routeSave').classList.toggle('on', store.isFav(place.p));
    hud.toast('Itinéraire prêt', 1200);
    requestAnimationFrame(() => map.overview(route.line.bounds(), hudInsets()));
  } catch (err) {
    if (ctrl.signal.aborted) return;
    hud.toast(err?.message?.startsWith('Aucune route') ? err.message : 'Itinéraire indisponible. Vérifie la connexion et réessaie.', 4500);
  }
}

function cancelPreview() {
  app.busy?.abort();
  app.route = null;
  app.dest = null;
  map.clearRoute();
  $('saveMenu').hidden = true;
  setMode('free');
  if (app.veh) map.resumeFollow(app.veh, 0);
}

function startNav() {
  if (!app.route) return;
  $('saveMenu').hidden = true;
  app.guidance = new Guidance(app.route);
  app.nav = null;
  resetTrip();
  hud.mini.setRoute(app.route);
  store.addRecent(app.dest);
  setMode('nav');
  if (demoOn()) {
    demo.rate = DEMO_RATES[0];
    setText($('demoRate'), '×1');
    demo.start(app.route);
  } else if (app.fix) {
    onFix({ ...app.fix, t: Date.now() });
  }
  if (app.veh) map.resumeFollow(app.veh, 0);
}

function stopNav({ quiet = false } = {}) {
  demo.stop();
  app.guidance = null;
  app.nav = null;
  app.route = null;
  app.rerouting = false;
  hud.mini.setRoute(null);
  map.clearRoute();
  $('arrive').hidden = true;
  setMode('free');
  if (demoOn() && app.fix?.demo) app.fix = { ...app.fix, speed: 0 };
  if (app.target) app.target = { ...app.target, speed: 0, snapS: null };
  updateFreeStats();
  if (!quiet && app.veh) map.resumeFollow(app.veh, 0);
}

function finishNav() {
  demo.stop();
  const { elapsedMs, distance, maxKmh } = app.trip;
  setText($('arriveName'), app.dest?.name || 'Destination');
  setText($('aTime'), fmtChrono(elapsedMs));
  $('aDist').innerHTML = `${km(distance)}<small>km</small>`;
  $('aAvg').innerHTML = elapsedMs > 1000 ? `${kmh(distance / (elapsedMs / 1000) * 3.6)}<small>km/h</small>` : '–';
  $('aMax').innerHTML = `${kmh(maxKmh)}<small>km/h</small>`;
  setText($('aG'), gmeter.peak.toFixed(2).replace('.', ','));
  app.guidance = null;
  $('arrive').hidden = false;
}

async function reroute() {
  if (app.rerouting || Date.now() - app.lastRerouteAt < 8000 || !app.dest) return;
  app.rerouting = true;
  hud.setManeuver({}, true);
  try {
    const route = await fetchRoute(app.fix.p, app.dest.p, { heading: app.fix.speed > 3 ? app.fix.heading : null });
    if (app.mode !== 'nav') return;
    app.route = route;
    app.guidance = new Guidance(route);
    hud.mini.setRoute(route);
    await map.showRoute(route);
  } catch {
    hud.toast('Nouveau calcul impossible pour l’instant.');
  } finally {
    app.rerouting = false;
    app.lastRerouteAt = Date.now();
  }
}

// ---------- Point touché sur la carte ----------

function showPlaceCard(place) {
  app.pendingPlace = place;
  setText($('placeName'), place.name);
  setText($('placeDetail'), place.detail || '');
  $('placeSave').classList.toggle('on', store.isFav(place.p));
  $('placeCard').hidden = false;
  $('destPill').hidden = true;
  map.showGhost(place.p);
}

function hidePlaceCard() {
  app.pendingPlace = null;
  $('placeCard').hidden = true;
  $('saveMenu').hidden = true;
  $('destPill').hidden = app.mode !== 'free';
  map.hideGhost();
}

map.onTap(async (p) => {
  if (app.mode !== 'free') return;
  const coords = `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`;
  const place = { name: 'Point sur la carte', detail: coords, p };
  showPlaceCard(place);
  const found = await reverseGeocode(p);
  if (found && app.pendingPlace === place) {
    place.name = found.name;
    place.detail = found.detail || coords;
    setText($('placeName'), place.name);
    setText($('placeDetail'), place.detail);
  }
});

$('placeGo').onclick = () => app.pendingPlace && chooseDestination(app.pendingPlace);
$('placeClose').onclick = hidePlaceCard;
$('placeSave').onclick = () => toggleSaveMenu(app.pendingPlace, $('placeSave'));
$('routeSave').onclick = () => toggleSaveMenu(app.dest, $('routeSave'));
$('routeGo').onclick = startNav;
$('routeClose').onclick = cancelPreview;
$('navStop').onclick = () => stopNav();
$('arriveClose').onclick = () => stopNav();
$('recenter').onclick = () => app.veh && map.resumeFollow(app.veh, app.fix ? app.fix.speed * 3.6 : 0);

$('minimap').onclick = () => {
  if (!app.veh) return;
  if (app.route && map.follow) {
    map.overview(app.route.line.bounds(), hudInsets());
    app.lastTouchAt = performance.now();
  } else {
    map.resumeFollow(app.veh, app.fix ? app.fix.speed * 3.6 : 0);
  }
};

let saveTarget = null;
function toggleSaveMenu(place, button) {
  const menu = $('saveMenu');
  if (!place) return;
  if (!menu.hidden && saveTarget?.place === place) {
    menu.hidden = true;
    return;
  }
  saveTarget = { place, button };
  menu.hidden = false;
}
$('saveMenu').onclick = (e) => {
  const kind = e.target.closest('button')?.dataset.kind;
  if (!kind || !saveTarget) return;
  const { place, button } = saveTarget;
  if (kind === 'fav' && store.isFav(place.p)) {
    store.removeFavAt(place.p);
    hud.toast('Retiré des favoris');
  } else {
    store.saveFav(kind, place);
    hud.toast(kind === 'home' ? 'Enregistré comme Maison' : kind === 'work' ? 'Enregistré comme Travail' : 'Ajouté aux favoris');
  }
  button.classList.toggle('on', store.isFav(place.p));
  $('saveMenu').hidden = true;
};

// ---------- Panneau de destination ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let listed = [];

function placeRow(place, icon) {
  const i = listed.push(place) - 1;
  return (
    `<li><button class="place" type="button" data-i="${i}"><span class="ico">${uiIcon(icon)}</span>` +
    `<span><b>${esc(place.name)}</b>${place.detail ? `<small>${esc(place.detail)}</small>` : ''}</span></button></li>`
  );
}

function renderDestHome() {
  listed = [];
  const home = store.favOf('home'), work = store.favOf('work');
  const chip = (kind, fav, label, icon) =>
    `<button class="chip${fav ? '' : ' empty'}" type="button" data-kind="${kind}"><span class="ico">${uiIcon(icon)}</span>${label}</button>`;
  let html = `<div class="chips">${chip('home', home, 'Maison', 'home')}${chip('work', work, 'Travail', 'work')}</div>`;
  const favs = store.favs.filter((f) => f.kind === 'fav');
  if (favs.length) html += `<p class="eyebrow">Favoris</p><ul class="list">${favs.map((f) => placeRow(f, 'star')).join('')}</ul>`;
  if (store.recents.length) html += `<p class="eyebrow">Récents</p><ul class="list">${store.recents.map((r) => placeRow(r, 'clock')).join('')}</ul>`;
  if (!favs.length && !store.recents.length) html += '<p class="hint">Tape une adresse, ou ferme ce panneau et touche la carte pour poser un repère.</p>';
  $('destBody').innerHTML = html;
}

function renderResults(results) {
  listed = [];
  $('destBody').innerHTML = results.length
    ? `<ul class="list">${results.map((r) => placeRow(r, 'pin')).join('')}</ul>`
    : '<p class="hint">Aucun résultat. Essaie avec la ville ou le code postal.</p>';
}

let searchCtrl = null;
let searchTimer = null;
function runSearch(now = false) {
  clearTimeout(searchTimer);
  const q = $('destInput').value.trim();
  if (q.length < 2) {
    searchCtrl?.abort();
    renderDestHome();
    return;
  }
  searchTimer = setTimeout(async () => {
    searchCtrl?.abort();
    const ctrl = (searchCtrl = new AbortController());
    try {
      const results = await searchPlaces(q, app.fix?.p, ctrl.signal);
      if (!ctrl.signal.aborted) renderResults(results);
    } catch {
      if (!ctrl.signal.aborted) $('destBody').innerHTML = '<p class="hint">Recherche indisponible. Vérifie la connexion.</p>';
    }
  }, now ? 0 : 300);
}

function openDest() {
  $('saveMenu').hidden = true;
  $('destInput').value = '';
  renderDestHome();
  $('destSheet').hidden = false;
  fitSheets();
  $('destInput').focus();
}

function closeSheets() {
  $('destInput').blur();
  $('destSheet').hidden = true;
  $('settingsSheet').hidden = true;
}

$('destPill').onclick = openDest;
$('btnSearch').onclick = openDest;
$('destClose').onclick = closeSheets;
$('destInput').addEventListener('input', () => runSearch());
$('destInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runSearch(true);
    $('destInput').blur();
  }
});
$('destBody').onclick = (e) => {
  const row = e.target.closest('.place');
  if (row) return chooseDestination(listed[+row.dataset.i]);
  const chip = e.target.closest('.chip');
  if (!chip) return;
  const fav = store.favOf(chip.dataset.kind);
  if (fav) return chooseDestination(fav);
  const label = chip.dataset.kind === 'home' ? 'Maison' : 'Travail';
  hud.toast(`Choisis un lieu, puis touche l’étoile pour l’enregistrer comme ${label}.`, 4500);
};

// Avec le clavier ouvert, le panneau se cale sur la partie visible de l'écran.
function fitSheets() {
  const vv = window.visualViewport;
  if (!vv) return;
  for (const id of ['destSheet', 'settingsSheet']) {
    $(id).style.height = `${vv.height / ui.scale}px`;
    $(id).style.top = `${vv.offsetTop / ui.scale}px`;
  }
}
window.visualViewport?.addEventListener('resize', fitSheets);
window.visualViewport?.addEventListener('scroll', fitSheets);

// ---------- Réglages ----------

function renderFavList() {
  const icon = { home: 'home', work: 'work', fav: 'star' };
  const order = { home: 0, work: 1, fav: 2 };
  const favs = [...store.favs].sort((a, b) => order[a.kind] - order[b.kind]);
  $('favList').innerHTML = favs.length
    ? favs.map((f) =>
        `<li><div class="place"><span class="ico">${uiIcon(icon[f.kind])}</span>` +
        `<span><b>${esc(f.kind === 'home' ? 'Maison' : f.kind === 'work' ? 'Travail' : f.name)}</b>` +
        `<small>${esc(f.kind === 'fav' ? f.detail : [f.name, f.detail].filter(Boolean).join(', '))}</small></span>` +
        `<button class="del" type="button" data-id="${f.id}" aria-label="Supprimer">${uiIcon('trash')}</button></div></li>`,
      ).join('')
    : '<li class="hint">Aucun lieu enregistré pour l’instant.</li>';
}

function syncSettingsUi() {
  $('setDemo').checked = demoOn();
  $('setBuildings').checked = !!store.settings.buildings;
  $('setLabels').checked = !!store.settings.labels;
  $('setMini').checked = store.settings.showMini !== false;
  $('setChrono').checked = store.settings.showChrono !== false;
  $('setG').checked = store.settings.showG !== false;
  $('setView').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === store.settings.view));
  $('setSigns').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.signs === store.settings.signs));
  $('setTheme').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.theme === store.settings.theme));
  $('demoBadge').hidden = !demoOn() || app.mode === 'start' || app.mode === 'preview';
}

$('btnSettings').onclick = () => {
  $('saveMenu').hidden = true;
  syncSettingsUi();
  renderFavList();
  $('settingsSheet').hidden = false;
  fitSheets();
};
$('settingsClose').onclick = closeSheets;
$('favList').onclick = (e) => {
  const del = e.target.closest('.del');
  if (!del) return;
  store.removeFav(del.dataset.id);
  renderFavList();
};
$('setDemo').onchange = (e) => {
  store.setSetting('demo', e.target.checked);
  if (app.mode === 'nav') stopNav({ quiet: true });
  else if (app.mode === 'preview') setText($('routeGo'), demoOn() ? 'Lancer la démo' : 'Départ');
  if (demoOn() && !app.fix) useVirtualOrigin();
  if (!demoOn()) {
    // Retour à la vraie position : on oublie le point virtuel.
    if (app.fix?.demo) {
      app.fix = null;
      app.target = null;
      app.veh = null;
      hud.setGpsState('Recherche du signal GPS…');
    }
    real.start();
  }
  syncSettingsUi();
};
$('setBuildings').onchange = (e) => {
  store.setSetting('buildings', e.target.checked);
  map.setBuildings3d(e.target.checked);
};
$('setLabels').onchange = (e) => {
  store.setSetting('labels', e.target.checked);
  map.setLabels(e.target.checked);
};
$('setView').onclick = (e) => {
  const view = e.target.closest('button')?.dataset.view;
  if (!view) return;
  store.setSetting('view', view);
  map.setView(view);
  syncSettingsUi();
};
for (const [id, key] of [['setMini', 'showMini'], ['setChrono', 'showChrono'], ['setG', 'showG']]) {
  $(id).onchange = (e) => {
    store.setSetting(key, e.target.checked);
    applyBlocks();
  };
}
$('setSigns').onclick = (e) => {
  const value = e.target.closest('button')?.dataset.signs;
  if (!value) return;
  store.setSetting('signs', value);
  updateSigns();
  syncSettingsUi();
};
$('setTheme').onclick = (e) => {
  const theme = e.target.closest('button')?.dataset.theme;
  if (!theme) return;
  store.setSetting('theme', theme);
  applyTheme();
  syncSettingsUi();
};
$('setReset').onclick = () => {
  resetTrip();
  updateFreeStats();
  hud.toast('Trajet remis à zéro');
};
$('demoRate').onclick = () => {
  const next = DEMO_RATES[(DEMO_RATES.indexOf(demo.rate) + 1) % DEMO_RATES.length];
  demo.rate = next;
  setText($('demoRate'), `×${next}`);
};

// ---------- Démarrage ----------

$('startBtn').onclick = () => start({ asDemo: false });
$('startDemo').onclick = () => start({ asDemo: true });

window.addEventListener('resize', () => {
  map.resize(fitScreen());
  hud.resize();
  fitSheets();
});
map.resize(ui.scale);

if (new URLSearchParams(location.search).has('demo')) store.setSetting('demo', true);
syncSettingsUi();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Poignée de diagnostic, utile pour les essais automatisés.
window.__sillage = { app, map, hud, gmeter, demo, onFix, road, signs, chooseDestination, applyTheme };
