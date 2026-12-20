# Données routières

Limitations de vitesse et panneaux tirés d'[OpenStreetMap](https://www.openstreetmap.org/copyright),
© les contributeurs d'OpenStreetMap, distribués sous licence
[ODbL](https://opendatacommons.org/licenses/odbl/).

Chaque dossier est un pack fabriqué par `tools/build-road-data.py` à partir d'un extrait
d'[OpenStreetMap France](https://download.openstreetmap.fr/extracts/europe/france/) :

- `index.json` : nom, date de l'extrait, taille des cases et liste des cases présentes ;
- `c<x>_<y>.json` : une case, avec ses routes à limitation connue (`w`) et ses panneaux (`s`).

`fr-13` : Bouches-du-Rhône, extrait du 15 décembre 2026.
