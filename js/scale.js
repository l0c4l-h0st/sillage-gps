// Taille de l'affichage. L'interface est dessinée pour un téléphone ; sur un écran tactile
// plus grand (écran de voiture, tablette), tout est agrandi d'un même facteur pour rester
// lisible à distance : panneaux, textes et carte.

export const ui = { scale: 1 };

const PHONE_SHORT_SIDE = 430; // petit côté d'un grand téléphone, en pixels CSS

/** Calcule le facteur d'agrandissement et l'applique à la page. Renvoie ce facteur. */
export function fitScreen() {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const short = Math.min(window.innerWidth, window.innerHeight);
  let k = touch ? Math.min(2.2, short / PHONE_SHORT_SIDE) : 1;
  k = k < 1.08 ? 1 : Math.round(k * 100) / 100;
  ui.scale = k;
  const root = document.documentElement.style;
  root.setProperty('--ui', String(k));
  // Les tailles relatives à l'écran se calculent sur l'écran « vu par l'interface ».
  root.setProperty('--vw', `${window.innerWidth / k / 100}px`);
  root.setProperty('--vh', `${window.innerHeight / k / 100}px`);
  document.body.classList.toggle('scaled', k !== 1);
  return k;
}
