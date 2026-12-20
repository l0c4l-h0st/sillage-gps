// Styles de carte de Sillage. Les tuiles viennent d'OpenFreeMap (schéma OpenMapTiles).
// « day »   : carte de jour, îlots bleu nuit, routes claires, bâtiments pervenche, parcs verts.
// « night » : carte de nuit, routes lilas sur fond d'encre.

const ACCENT = '#ff2bd6';

export const PALETTES = {
  day: {
    land: '#1f2459',
    zone: '#232a63',
    wood: '#3a8460',
    grass: '#4f9c78',
    sand: '#b3a27c',
    water: '#7b83e4',
    waterLine: '#7b83e4',
    building: '#9dafea', // bâtiments bas
    buildingTall: '#7385d0', // bâtiments hauts : un ton plus soutenu
    buildingSide: '#6a7bc4',
    buildingOpacity: 0.9,
    casing: null, // pas de contour : les routes sont des aplats nets
    casingAdd: 0,
    path: null, // pas de sentiers en pointillés
    pedestrian: '#c6bda6', // rues piétonnes et places
    service: '#c9c1ab',
    minor: '#e2e1dc',
    tertiary: '#e4e3de',
    secondary: '#e8e7e1',
    primary: '#ebeae3',
    trunk: '#efede4',
    motorway: '#f1eee2',
    lane: '#d3ccb4', // filets de voies sur les grands axes
    roadScale: 1.45,
    tunnelOpacity: 0.45,
    rail: '#8c99d6',
    railDash: null,
    boundary: '#8f97c9',
    label: '#2a2f66',
    halo: '#efeee9',
    place: '#ffffff',
    placeDim: '#cdd3f7',
    placeHalo: '#161a47',
    sky: '#aab4ec',
    horizon: '#d3d7f6',
    fog: '#4d549b',
    accent: ACCENT,
    accentSoft: '#ffe3f9',
    routeCasing: '#9c0f84',
    glowOpacity: 0.3,
    done: '#a798b9',
  },
  night: {
    land: '#0b0a13',
    zone: '#0d0c17',
    wood: '#0c1318',
    grass: '#0d1419',
    sand: '#12111c',
    water: '#0e1936',
    waterLine: '#132250',
    building: '#151325',
    buildingTall: null,
    buildingSide: '#1c1933',
    buildingOpacity: 0.5,
    casing: '#05040a',
    casingAdd: 2.2,
    path: '#22203a',
    pedestrian: null,
    service: '#262339',
    minor: '#2d2a47',
    tertiary: '#3a3659',
    secondary: '#46416c',
    primary: '#565084',
    trunk: '#645d9b',
    motorway: '#7169b0',
    lane: null,
    roadScale: 1,
    tunnelOpacity: 0.38,
    rail: '#2a2738',
    railDash: [4, 2.5],
    boundary: '#3b3560',
    label: '#aaa4cc',
    halo: '#0b0a13',
    place: '#e9e4ff',
    placeDim: '#8983ab',
    placeHalo: '#0b0a13',
    sky: '#07060d',
    horizon: '#2b1140',
    fog: '#0b0a13',
    accent: ACCENT,
    accentSoft: '#ffc4f3',
    routeCasing: '#2a0623',
    glowOpacity: 0.5,
    done: '#5b4a6e',
  },
};

export const paletteOf = (theme) => PALETTES[theme] || PALETTES.day;

// Largeur d'une route selon sa classe, à un niveau de zoom donné.
const widthAt = (motorway, primary, secondary, minor, service) => [
  'match', ['get', 'class'],
  'motorway', motorway,
  'trunk', primary,
  'primary', primary,
  'secondary', secondary,
  'tertiary', secondary,
  'minor', minor,
  service,
];

const roadWidth = (k = 1, add = 0) => [
  'interpolate', ['exponential', 1.6], ['zoom'],
  6, ['+', ['*', widthAt(1.1, 0.7, 0.3, 0.2, 0.1), k], add],
  10, ['+', ['*', widthAt(2.4, 1.7, 0.9, 0.4, 0.2), k], add],
  13, ['+', ['*', widthAt(5, 4, 2.8, 1.6, 0.7), k], add],
  16, ['+', ['*', widthAt(15, 13, 10, 7.5, 3.5), k], add],
  19, ['+', ['*', widthAt(46, 40, 32, 24, 11), k], add],
];

const sortKey = [
  'match', ['get', 'class'],
  'motorway', 7, 'trunk', 6, 'primary', 5, 'secondary', 4, 'tertiary', 3, 'minor', 2, 1,
];

const DRIVABLE = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track'];
const isRoad = ['all', ['==', ['geometry-type'], 'LineString'], ['in', ['get', 'class'], ['literal', DRIVABLE]]];
const isHighway = [
  'all',
  ['==', ['geometry-type'], 'LineString'],
  ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
  ['!=', ['get', 'ramp'], 1],
];
const notTunnel = ['!=', ['get', 'brunnel'], 'tunnel'];
const isTunnel = ['==', ['get', 'brunnel'], 'tunnel'];
const isBridge = ['==', ['get', 'brunnel'], 'bridge'];
const flat = ['all', notTunnel, ['!=', ['get', 'brunnel'], 'bridge']];

const lineLayout = (cap = 'round') => ({ 'line-cap': cap, 'line-join': 'round', 'line-sort-key': sortKey });

const placeName = ['coalesce', ['get', 'name:fr'], ['get', 'name:latin'], ['get', 'name']];

export function buildStyle({ theme = 'day', buildings3d = false, labels = true } = {}) {
  const P = paletteOf(theme);
  const K = P.roadScale;
  const labelVisibility = labels ? 'visible' : 'none';
  const roadColor = [
    'match', ['get', 'class'],
    'motorway', P.motorway,
    'trunk', P.trunk,
    'primary', P.primary,
    'secondary', P.secondary,
    'tertiary', P.tertiary,
    'minor', P.minor,
    P.service,
  ];
  // Les bâtiments hauts prennent un ton plus soutenu : les îlots gagnent en relief sans contour.
  const buildingColor = P.buildingTall
    ? ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 4, P.building, 45, P.buildingTall]
    : P.building;
  const laneWidth = ['interpolate', ['exponential', 1.6], ['zoom'], 13, 0.3, 16, 1, 19, 2.6];

  const style = {
    version: 8,
    name: `Sillage ${theme}`,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution: '© OpenStreetMap · OpenMapTiles · OpenFreeMap',
      },
    },
    sky: {
      'sky-color': P.sky,
      'horizon-color': P.horizon,
      'fog-color': P.fog,
      'fog-ground-blend': 0.55,
      'horizon-fog-blend': 0.75,
      'sky-horizon-blend': 0.85,
      'atmosphere-blend': 0,
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': P.land } },
      {
        id: 'landuse-zone', type: 'fill', source: 'omt', 'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['industrial', 'railway', 'commercial', 'retail']]],
        paint: { 'fill-color': P.zone },
      },
      {
        id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'farmland', 'wetland']]],
        paint: {
          'fill-color': ['match', ['get', 'class'], 'wood', P.wood, P.grass],
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.55, 12, 1],
        },
      },
      {
        id: 'sand', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'sand'],
        paint: { 'fill-color': P.sand },
      },
      {
        id: 'landuse-green', type: 'fill', source: 'omt', 'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['cemetery', 'pitch', 'stadium', 'playground', 'track']]],
        paint: { 'fill-color': P.grass },
      },
      {
        id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: { 'fill-color': P.water },
      },
      {
        id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: {
          'line-color': P.waterLine,
          'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 9, 0.6, 16, 4],
        },
      },
      {
        id: 'aeroway', type: 'line', source: 'omt', 'source-layer': 'aeroway', minzoom: 11,
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['in', ['get', 'class'], ['literal', ['runway', 'taxiway']]]],
        paint: {
          'line-color': P.service,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, ['match', ['get', 'class'], 'runway', 3, 1], 16, ['match', ['get', 'class'], 'runway', 40, 8]],
        },
      },
      {
        id: 'building-flat', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13.5,
        layout: { visibility: buildings3d ? 'none' : 'visible' },
        paint: {
          'fill-color': buildingColor,
          'fill-outline-color': P.buildingSide,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 15, 1],
        },
      },
      {
        id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11,
        filter: ['all', ['==', ['get', 'class'], 'rail'], notTunnel],
        paint: {
          'line-color': P.rail,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 17, 2.2],
          ...(P.railDash ? { 'line-dasharray': P.railDash } : {}),
        },
      },
      {
        // Places, parvis et quais : des aplats, comme les rues piétonnes.
        id: 'plaza', type: 'fill', source: 'omt', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['in', ['get', 'class'], ['literal', ['path', 'pier']]]],
        paint: { 'fill-color': P.pedestrian || P.land },
      },
      {
        id: 'pedestrian', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 14,
        filter: [
          'all',
          ['==', ['geometry-type'], 'LineString'],
          ['==', ['get', 'class'], 'path'],
          ['==', ['get', 'subclass'], 'pedestrian'],
          notTunnel,
        ],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': P.pedestrian || P.land,
          'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 14, 1, 16, 4.5, 19, 15],
        },
      },
      {
        id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 15,
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'class'], 'path'], notTunnel],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': P.path || P.land,
          'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.7, 19, 3],
          'line-dasharray': [1.5, 1.8],
        },
      },
      {
        id: 'tunnel', type: 'line', source: 'omt', 'source-layer': 'transportation',
        filter: ['all', isRoad, isTunnel],
        layout: lineLayout('butt'),
        paint: { 'line-color': roadColor, 'line-width': roadWidth(K), 'line-opacity': P.tunnelOpacity },
      },
      {
        id: 'road-casing', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11,
        filter: ['all', isRoad, flat],
        layout: lineLayout(),
        paint: { 'line-color': P.casing || P.land, 'line-width': roadWidth(K, P.casingAdd) },
      },
      {
        id: 'road', type: 'line', source: 'omt', 'source-layer': 'transportation',
        filter: ['all', isRoad, flat],
        layout: lineLayout(),
        paint: { 'line-color': roadColor, 'line-width': roadWidth(K) },
      },
      {
        // Deux filets parallèles qui découpent les grands axes en voies.
        id: 'road-lane', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', isHighway, flat],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': P.lane || P.land, 'line-width': laneWidth, 'line-gap-width': roadWidth(K / 3) },
      },
      {
        id: 'bridge-casing', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11,
        filter: ['all', isRoad, isBridge],
        layout: lineLayout('butt'),
        paint: { 'line-color': P.casing || P.land, 'line-width': roadWidth(K, P.casingAdd + 0.8) },
      },
      {
        id: 'bridge', type: 'line', source: 'omt', 'source-layer': 'transportation',
        filter: ['all', isRoad, isBridge],
        layout: lineLayout(),
        paint: { 'line-color': roadColor, 'line-width': roadWidth(K) },
      },
      {
        id: 'bridge-lane', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 13,
        filter: ['all', isHighway, isBridge],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': P.lane || P.land, 'line-width': laneWidth, 'line-gap-width': roadWidth(K / 3) },
      },
      {
        id: 'boundary', type: 'line', source: 'omt', 'source-layer': 'boundary',
        filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': P.boundary, 'line-width': 1, 'line-dasharray': [3, 3] },
      },
      {
        id: 'building-3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14.5,
        layout: { visibility: buildings3d ? 'visible' : 'none' },
        paint: {
          'fill-extrusion-color': buildingColor,
          'fill-extrusion-height': [
            'interpolate', ['linear'], ['zoom'],
            14.5, 0,
            15.5, ['coalesce', ['get', 'render_height'], 6],
          ],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': P.buildingOpacity,
        },
      },
      {
        id: 'road-label', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13.5,
        filter: ['in', ['get', 'class'], ['literal', DRIVABLE]],
        layout: {
          visibility: labelVisibility,
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 9, 16, 10.5, 18, 13],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.07,
          'symbol-spacing': 340,
          'text-max-angle': 35,
        },
        paint: { 'text-color': P.label, 'text-halo-color': P.halo, 'text-halo-width': 1.4 },
      },
      {
        id: 'place-small', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11,
        filter: ['in', ['get', 'class'], ['literal', ['suburb', 'quarter', 'neighbourhood', 'hamlet']]],
        layout: {
          visibility: labelVisibility,
          'text-field': placeName,
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.14,
          'text-max-width': 8,
        },
        paint: { 'text-color': P.placeDim, 'text-halo-color': P.placeHalo, 'text-halo-width': 1.4 },
      },
      {
        id: 'place-town', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 7,
        filter: ['in', ['get', 'class'], ['literal', ['town', 'village']]],
        layout: {
          visibility: labelVisibility,
          'text-field': placeName,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 14, 15],
          'text-max-width': 8,
        },
        paint: { 'text-color': P.place, 'text-halo-color': P.placeHalo, 'text-halo-width': 1.6, 'text-opacity': 0.9 },
      },
      {
        id: 'place-city', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 3,
        filter: ['==', ['get', 'class'], 'city'],
        layout: {
          visibility: labelVisibility,
          'text-field': placeName,
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 12, 19],
          'text-max-width': 8,
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 10],
        },
        paint: { 'text-color': P.place, 'text-halo-color': P.placeHalo, 'text-halo-width': 1.8 },
      },
    ],
  };
  const skip = new Set();
  if (!P.casing) skip.add('road-casing').add('bridge-casing');
  if (!P.path) skip.add('path');
  if (!P.pedestrian) skip.add('plaza').add('pedestrian');
  if (!P.lane) skip.add('road-lane').add('bridge-lane');
  style.layers = style.layers.filter((l) => !skip.has(l.id));
  return style;
}

/** Calques du tracé d'itinéraire, à glisser sous les étiquettes. */
export function routeLayers(theme = 'day') {
  const P = paletteOf(theme);
  const w = (a, b, c) => ['interpolate', ['exponential', 1.5], ['zoom'], 8, a, 14, b, 19, c];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  return [
    {
      id: 'route-glow', type: 'line', source: 'route', layout: round,
      paint: { 'line-width': w(10, 20, 54), 'line-blur': 14, 'line-opacity': P.glowOpacity, 'line-color': P.accent },
    },
    {
      id: 'route-casing', type: 'line', source: 'route', layout: round,
      paint: { 'line-width': w(5.5, 10, 30), 'line-color': P.routeCasing },
    },
    {
      id: 'route-core', type: 'line', source: 'route', layout: round,
      paint: { 'line-width': w(3.5, 7, 24), 'line-color': P.accent },
    },
    {
      id: 'route-light', type: 'line', source: 'route', layout: round,
      paint: { 'line-width': w(0.8, 1.6, 5), 'line-color': P.accentSoft, 'line-opacity': 0.8 },
    },
  ];
}

/** Dégradé du tracé : la partie déjà parcourue s'éteint. `f` = fraction parcourue (0 à 1). */
export function progressGradient(f, done, todo) {
  const stop = Math.min(0.9999, Math.max(0.0001, f));
  return ['step', ['line-progress'], done, stop, todo];
}

export const LABEL_LAYERS = ['road-label', 'place-small', 'place-town', 'place-city'];
