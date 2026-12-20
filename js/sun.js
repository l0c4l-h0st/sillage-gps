// Hauteur du soleil, pour passer seule de la carte de jour à la carte de nuit.
// Formules d'astronomie courantes (position moyenne du soleil), justes à quelques minutes près.

const RAD = Math.PI / 180;
const DAY_MS = 86400000;

/** Hauteur du soleil au-dessus de l'horizon, en degrés, à un instant et en un lieu [lng, lat]. */
export function sunElevation(date, [lng, lat]) {
  const d = date.getTime() / DAY_MS - 10957.5; // jours depuis le 1er janvier 2000 à midi (UTC)
  const anomaly = RAD * (357.5291 + 0.98560028 * d);
  const centre = RAD * (1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly));
  const longitude = anomaly + centre + RAD * 102.9372 + Math.PI; // longitude écliptique
  const tilt = RAD * 23.4397; // inclinaison de l'axe de la Terre
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const ascension = Math.atan2(Math.sin(longitude) * Math.cos(tilt), Math.cos(longitude));
  const hourAngle = RAD * (280.16 + 360.9856235 * d + lng) - ascension;
  const phi = RAD * lat;
  return Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle)) / RAD;
}

const HORIZON = -0.83; // hauteur du centre du soleil à son lever et à son coucher
const MARGIN = 0.4; // évite d'hésiter entre les deux cartes autour de ce seuil

/** « day » ou « night » selon le soleil. `previous` est la carte déjà affichée, s'il y en a une. */
export function dayOrNight(date, p, previous) {
  const elevation = sunElevation(date, p);
  if (previous === 'night') return elevation > HORIZON + MARGIN ? 'day' : 'night';
  if (previous === 'day') return elevation < HORIZON - MARGIN ? 'night' : 'day';
  return elevation < HORIZON ? 'night' : 'day';
}
