// Carte plein écran : création, tracé d'itinéraire, repères, caméra qui suit le véhicule.

import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { buildStyle, routeLayers, progressGradient, paletteOf, LABEL_LAYERS } from './mapstyle.js';
import { clamp, lerp, lerpAngle } from './geo.js';
import { signIcon } from './icons.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const CLEAR = 'rgba(0,0,0,0)';

function vehicleElement() {
  const el = document.createElement('div');
  el.className = 'veh';
  el.innerHTML =
    '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<circle cx="32" cy="32" r="27" class="veh-halo"/>' +
    '<path d="M32 14 46 47 32 40 18 47z" class="veh-body"/>' +
    '<path d="M32 14 32 40 18 47z" class="veh-shade"/>' +
    '</svg>';
  return el;
}

function beaconElement(ghost) {
  const el = document.createElement('div');
  el.className = `beacon${ghost ? ' beacon-ghost' : ''}`;
  el.innerHTML =
    '<span class="beacon-ring"></span>' +
    '<svg viewBox="0 0 40 52" aria-hidden="true">' +
    '<path d="M20 50 7 30a15.500 15.500 0 1 1 26 0z" class="beacon-body"/>' +
    '<path d="M20 12l8 8-8 8-8-8z" class="beacon-gem"/>' +
    '</svg>';
  return el;
}

export class MapView {
  constructor(container, { buildings3d, view, theme, labels }) {
    this.view = view; // '2d' (vue de dessus, à plat) ou '3d' (inclinée) ; toujours dans le sens de la marche
    this.labels = labels;
    this.theme = theme; // 'day' (carte de jour) ou 'night' (carte de nuit)
    this.buildings3d = buildings3d;
    this.routeData = EMPTY;
    this.follow = true;
    this.cam = { zoom: 16.4 };
    this.lastJump = null;
    this.hasRoute = false;

    this.map = new maplibregl.Map({
      container,
      style: buildStyle({ theme, buildings3d, labels }),
      center: [2.3522, 48.8566],
      zoom: 12,
      pitch: 0,
      maxPitch: 62,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      fadeDuration: 150,
      renderWorldCopies: false,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard?.disable();

    this.ready = new Promise((resolve) => this.map.once('load', resolve));
    this.ready.then(() => this.#addRouteLayers());

    this.vehicle = new maplibregl.Marker({
      element: vehicleElement(),
      rotationAlignment: 'map',
      pitchAlignment: 'map',
    });
    this.vehicleOn = false;
    this.dest = new maplibregl.Marker({ element: beaconElement(false), anchor: 'bottom' });
    this.ghost = new maplibregl.Marker({ element: beaconElement(true), anchor: 'bottom' });

    // Dès que l'utilisateur déplace la carte au doigt, la caméra arrête de suivre.
    const release = (e) => {
      if (e.originalEvent && this.follow) {
        this.follow = false;
        this.onFollowChange?.(false);
      }
    };
    this.map.on('dragstart', release);
    this.map.on('zoomstart', release);
  }

  #addRouteLayers() {
    const map = this.map;
    if (map.getSource('route')) return;
    map.addSource('route', { type: 'geojson', lineMetrics: true, data: this.routeData });
    const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    for (const layer of routeLayers(this.theme)) map.addLayer(layer, firstLabel);
    this.lastProgress = null;
    if (this.hasRoute) this.setProgress(this.progress || 0);
  }

  /** Change de carte (jour ou nuit) en gardant l'itinéraire affiché. */
  setTheme(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    this.ready = this.ready.then(
      () =>
        new Promise((resolve) => {
          this.map.once('style.load', () => {
            this.#addRouteLayers();
            resolve();
          });
          this.map.setStyle(buildStyle({ theme, buildings3d: this.buildings3d, labels: this.labels }), { diff: false });
        }),
    );
  }

  onTap(handler) {
    this.map.on('click', (e) => handler([e.lngLat.lng, e.lngLat.lat]));
  }

  setBuildings3d(on) {
    this.buildings3d = on;
    this.ready.then(() => {
      this.map.setLayoutProperty('building-3d', 'visibility', on ? 'visible' : 'none');
      this.map.setLayoutProperty('building-flat', 'visibility', on ? 'none' : 'visible');
    });
  }

  setLabels(on) {
    this.labels = on;
    this.ready.then(() => {
      for (const id of LABEL_LAYERS) {
        if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      }
    });
  }

  setView(view) {
    this.view = view;
    this.lastJump = null;
  }

  // ---------- Itinéraire ----------

  async showRoute(route) {
    await this.ready;
    this.hasRoute = true;
    this.routeData = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: route.coords },
    };
    this.map.getSource('route').setData(this.routeData);
    this.lastProgress = null;
    this.setProgress(0);
    this.dest.setLngLat(route.coords[route.coords.length - 1]).addTo(this.map);
  }

  async clearRoute() {
    await this.ready;
    this.hasRoute = false;
    this.routeData = EMPTY;
    this.map.getSource('route').setData(EMPTY);
    this.dest.remove();
  }

  /** Éteint la partie du tracé déjà parcourue. `fraction` : part parcourue en projection carte. */
  setProgress(fraction) {
    this.progress = fraction;
    if (!this.hasRoute || !this.map.getLayer('route-core')) return;
    const f = Math.round(fraction * 5000) / 5000;
    if (f === this.lastProgress) return;
    this.lastProgress = f;
    const P = paletteOf(this.theme);
    this.map.setPaintProperty('route-glow', 'line-gradient', progressGradient(f, CLEAR, P.accent));
    this.map.setPaintProperty('route-casing', 'line-gradient', progressGradient(f, CLEAR, P.routeCasing));
    this.map.setPaintProperty('route-core', 'line-gradient', progressGradient(f, P.done, P.accent));
    this.map.setPaintProperty('route-light', 'line-gradient', progressGradient(f, CLEAR, P.accentSoft));
  }

  /** Pose sur la carte les panneaux à venir : [{ kind, p }] (trois au plus). */
  setSigns(list) {
    this.signMarkers ||= [];
    list = list.slice(0, 3);
    list.forEach((sign, i) => {
      let m = this.signMarkers[i];
      if (!m) {
        const el = document.createElement('div');
        el.className = 'road-sign';
        m = this.signMarkers[i] = { marker: new maplibregl.Marker({ element: el }), el, kind: null, on: false };
      }
      if (m.kind !== sign.kind) {
        m.kind = sign.kind;
        m.el.innerHTML = signIcon(sign.kind);
      }
      m.marker.setLngLat(sign.p);
      if (!m.on) {
        m.marker.addTo(this.map);
        m.on = true;
      }
    });
    for (let i = list.length; i < this.signMarkers.length; i++) {
      const m = this.signMarkers[i];
      if (m.on) {
        m.marker.remove();
        m.on = false;
      }
    }
  }

  showGhost(p) {
    this.ghost.setLngLat(p).addTo(this.map);
  }

  hideGhost() {
    this.ghost.remove();
  }

  // ---------- Caméra ----------

  /** Hauteur prise par les blocs du bas de l'écran : le véhicule reste affiché au-dessus. */
  setBottomInset(px) {
    this.bottomInset = Math.max(0, px || 0);
  }

  #padding() {
    const h = this.map.getContainer().clientHeight;
    // Le véhicule est placé dans le bas de l'écran pour voir loin devant.
    const top = Math.round(h * (this.view === '3d' ? 0.4 : 0.3));
    // Il se trouve à mi-chemin entre les deux marges : on relève celle du bas tant qu'il passerait sous les blocs.
    const lowest = h - (this.bottomInset || 0) - 40;
    const bottom = this.bottomInset ? Math.min(Math.max(0, top + h - 2 * lowest), Math.max(0, h - top - 120)) : 0;
    return { top, bottom: Math.round(bottom), left: 0, right: 0 };
  }

  /** Vue d'ensemble de l'itinéraire, à plat et nord en haut. */
  overview(bounds, hudInsets) {
    this.follow = false;
    this.onFollowChange?.(false);
    // La marge de la vue de conduite s'ajouterait à celle demandée ici : on la remet à zéro.
    this.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    this.map.fitBounds(bounds, {
      padding: hudInsets,
      pitch: 0,
      bearing: 0,
      duration: 700,
      maxZoom: 16.5,
    });
  }

  /** Reprend le suivi du véhicule avec une transition douce. */
  resumeFollow(veh, speedKmh) {
    if (this.follow) return;
    this.cam.zoom = this.#targetZoom(speedKmh, false);
    this.lastJump = null;
    this.map.easeTo({
      center: veh.p,
      zoom: this.cam.zoom,
      bearing: veh.brg,
      pitch: this.view === '3d' ? 54 : 0,
      padding: this.#padding(),
      duration: 550,
    });
    this.map.once('moveend', () => {
      this.follow = true;
      this.onFollowChange?.(true);
    });
  }

  #targetZoom(speedKmh, nearManeuver) {
    const z = lerp(17.1, 15.1, clamp(speedKmh / 115, 0, 1));
    return nearManeuver ? Math.max(z, 16.6) : z;
  }

  /** À chaque image : déplace le repère du véhicule et, en mode suivi, la caméra. */
  frame(veh, { speedKmh, nearManeuver, dt }) {
    if (!this.vehicleOn) {
      this.vehicle.setLngLat(veh.p).addTo(this.map);
      this.vehicleOn = true;
    }
    this.vehicle.setLngLat(veh.p);
    this.vehicle.setRotation(veh.brg);

    if (!this.follow) return;
    const targetZoom = this.#targetZoom(speedKmh, nearManeuver);
    this.cam.zoom += (targetZoom - this.cam.zoom) * (1 - Math.exp(-dt / 1.4));
    const bearing = veh.brg;
    const pitch = this.view === '3d' ? 54 : 0;

    // Rien ne bouge : on laisse la carte au repos pour économiser la batterie.
    const j = this.lastJump;
    if (
      j &&
      Math.abs(j.lng - veh.p[0]) < 2e-7 &&
      Math.abs(j.lat - veh.p[1]) < 2e-7 &&
      Math.abs(j.bearing - bearing) < 0.03 &&
      Math.abs(j.zoom - this.cam.zoom) < 0.002 &&
      j.pitch === pitch
    ) return;

    this.lastJump = { lng: veh.p[0], lat: veh.p[1], bearing, zoom: this.cam.zoom, pitch };
    this.map.jumpTo({ center: veh.p, zoom: this.cam.zoom, bearing, pitch, padding: this.#padding() });
  }

  /** Première position connue : on y va directement. */
  snapTo(veh) {
    this.lastJump = null;
    this.map.jumpTo({
      center: veh.p,
      zoom: this.cam.zoom,
      bearing: veh.brg,
      pitch: this.view === '3d' ? 54 : 0,
      padding: this.#padding(),
    });
  }

  /** `scale` : agrandissement de l'interface ; la carte est alors dessinée plus finement. */
  resize(scale = 1) {
    const ratio = scale === 1 ? null : Math.min((window.devicePixelRatio || 1) * scale, 3);
    if (ratio !== this.ratio) {
      this.ratio = ratio;
      this.map.setPixelRatio(ratio); // redimensionne aussi la carte
    } else {
      this.map.resize();
    }
    this.lastJump = null;
  }
}

export { lerpAngle };
