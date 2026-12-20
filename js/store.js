// Favoris, destinations récentes et réglages, gardés sur le téléphone (localStorage).

const KEY = 'sillage.v1';

const DEFAULTS = {
  favs: [], // { id, kind: 'home' | 'work' | 'fav', name, detail, p: [lng, lat] }
  recents: [], // { name, detail, p }
  settings: { demo: false, view: '2d', buildings: false, theme: 'day', labels: true, signs: 'prio',
    showMini: true, showChrono: true, showG: true, // blocs de l'affichage tête haute
  },
};

// Les premières versions nommaient les cartes « light » et « dark ».
const OLD_THEMES = { light: 'day', dark: 'night' };
function withKnownTheme(settings) {
  const theme = OLD_THEMES[settings.theme] || settings.theme;
  return { ...settings, theme: theme === 'night' ? 'night' : 'day' };
}

let state = load();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        favs: Array.isArray(raw.favs) ? raw.favs : [],
        recents: Array.isArray(raw.recents) ? raw.recents : [],
        settings: withKnownTheme({ ...DEFAULTS.settings, ...(raw.settings || {}) }),
      };
    }
  } catch {
    // stockage indisponible ou illisible : on repart de zéro
  }
  return structuredClone(DEFAULTS);
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // navigation privée ou stockage plein : les données restent en mémoire
  }
}

const samePlace = (a, b) => Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5;

export const store = {
  get settings() {
    return state.settings;
  },
  setSetting(key, value) {
    state.settings[key] = value;
    save();
  },

  get favs() {
    return state.favs;
  },
  favOf(kind) {
    return state.favs.find((f) => f.kind === kind) || null;
  },
  isFav(p) {
    return state.favs.some((f) => f.kind === 'fav' && samePlace(f.p, p));
  },
  /** Enregistre un lieu. « home » et « work » sont uniques : le nouveau remplace l'ancien. */
  saveFav(kind, place) {
    if (kind !== 'fav') state.favs = state.favs.filter((f) => f.kind !== kind);
    else state.favs = state.favs.filter((f) => !(f.kind === 'fav' && samePlace(f.p, place.p)));
    state.favs.push({
      id: `${Date.now()}-${Math.round(Math.random() * 1e6)}`,
      kind,
      name: place.name,
      detail: place.detail || '',
      p: place.p,
    });
    save();
  },
  removeFav(id) {
    state.favs = state.favs.filter((f) => f.id !== id);
    save();
  },
  removeFavAt(p) {
    state.favs = state.favs.filter((f) => !(f.kind === 'fav' && samePlace(f.p, p)));
    save();
  },

  get recents() {
    return state.recents;
  },
  addRecent(place) {
    state.recents = [
      { name: place.name, detail: place.detail || '', p: place.p },
      ...state.recents.filter((r) => !samePlace(r.p, place.p)),
    ].slice(0, 8);
    save();
  },
};
