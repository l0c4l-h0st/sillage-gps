// Recherche d'adresses. Photon (komoot) pour la saisie au fil de l'eau,
// Nominatim en secours quand Photon ne répond pas. Les deux reposent sur OpenStreetMap.

const PHOTON = 'https://photon.komoot.io';
const NOMINATIM = 'https://nominatim.openstreetmap.org';

async function getJson(url, signal, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function fromPhoton(f) {
  const pr = f.properties || {};
  const street = [pr.housenumber, pr.street].filter(Boolean).join(' ');
  const town = pr.city || pr.town || pr.village || pr.district || pr.county || '';
  const name = pr.name || street || town || pr.state || pr.country || 'Lieu';
  const parts = [];
  if (pr.name && street) parts.push(street);
  const locality = [pr.postcode, town].filter(Boolean).join(' ');
  if (locality && locality !== name) parts.push(locality);
  if (pr.country && pr.country !== 'France') parts.push(pr.country);
  return { name, detail: parts.join(', '), p: f.geometry.coordinates.slice(0, 2) };
}

function fromNominatim(r) {
  const a = r.address || {};
  const street = [a.house_number, a.road].filter(Boolean).join(' ');
  const town = a.city || a.town || a.village || a.municipality || a.county || '';
  const name = r.name || street || town || (r.display_name || 'Lieu').split(',')[0];
  const parts = [];
  if (r.name && street && street !== r.name) parts.push(street);
  const locality = [a.postcode, town].filter(Boolean).join(' ');
  if (locality && locality !== name) parts.push(locality);
  if (a.country && a.country !== 'France') parts.push(a.country);
  return { name, detail: parts.join(', '), p: [parseFloat(r.lon), parseFloat(r.lat)] };
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((x) => {
    const key = `${x.name}|${x.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Cherche des lieux. `near` ([lng, lat]) favorise les résultats proches. */
export async function searchPlaces(query, near, signal) {
  const q = query.trim();
  if (q.length < 2) return [];
  const bias = near ? `&lat=${near[1].toFixed(4)}&lon=${near[0].toFixed(4)}` : '';
  try {
    const data = await getJson(`${PHOTON}/api/?q=${encodeURIComponent(q)}&limit=8&lang=fr${bias}`, signal);
    return dedupe((data.features || []).filter((f) => f.geometry?.coordinates).map(fromPhoton));
  } catch (err) {
    if (signal?.aborted) throw err;
    const data = await getJson(
      `${NOMINATIM}/search?format=jsonv2&addressdetails=1&limit=8&accept-language=fr&q=${encodeURIComponent(q)}`,
      signal,
    );
    return dedupe((Array.isArray(data) ? data : []).map(fromNominatim));
  }
}

/** Donne un nom au point touché sur la carte. Renvoie null si rien n'est trouvé. */
export async function reverseGeocode(p, signal) {
  try {
    const data = await getJson(
      `${PHOTON}/reverse?lon=${p[0].toFixed(6)}&lat=${p[1].toFixed(6)}&lang=fr&limit=1`,
      signal,
      6000,
    );
    const f = (data.features || [])[0];
    if (!f) return null;
    const place = fromPhoton(f);
    return { name: place.name, detail: place.detail };
  } catch {
    return null;
  }
}
