# Sillage

Sillage est un GPS pour le téléphone, à poser sur un support dans la voiture.
C'est une application web : rien à télécharger sur un store, elle s'ouvre dans le navigateur
et s'installe sur l'écran d'accueil.

- Carte plein écran vue de dessus : îlots bleu nuit, routes claires, bâtiments bleus, parcs verts, avec les noms de rues, qui tourne dans le sens de la marche
- Carte sombre pour la nuit, qui prend le relais toute seule du coucher au lever du soleil (calculés sur le téléphone d'après la position ; « Jour » ou « Nuit » peuvent aussi être imposés dans les réglages)
- Tracé de l'itinéraire en magenta, guidage visuel virage par virage
- Compteur de vitesse avec la limitation de la route quand elle est connue
- Annonce discrète des panneaux à venir : stops et cédez-le-passage (feux, ralentisseurs et
  passages à niveau en option), dans les Bouches-du-Rhône
- Mini-carte du trajet, chrono, distance restante et heure d'arrivée
- G-mètre (accélérations, freinages, virages)
- Affichage au choix : mini-carte, chrono et G-mètre se masquent un par un dans les réglages
- Destination par recherche d'adresse, favoris (Maison, Travail…) ou appui sur la carte
- Mode démo pour essayer l'interface sans conduire

## Installer sur le téléphone

1. Ouvre l'adresse du site dans **Safari** (iPhone) ou **Chrome** (Android).
2. iPhone : bouton **Partager**, puis **Sur l'écran d'accueil**.
   Android : menu **⋮**, puis **Installer l'application**.
3. Lance Sillage depuis son icône, tourne le téléphone à l'horizontale et touche **Démarrer**.
4. Accepte l'accès à la **position** et aux **capteurs de mouvement** (pour le G-mètre).

L'écran reste allumé tant que Sillage est au premier plan. Règle ta destination à l'arrêt.

## À savoir

- **CarPlay** : un site web ne peut pas s'afficher dans CarPlay lui-même. Voir plus bas
  « Sur l'écran de la voiture » pour la façon d'y arriver quand même.
- **Connexion** : la carte, les itinéraires et la recherche ont besoin d'Internet.
  L'application elle-même reste disponible hors ligne une fois installée.
- **Guidage** : visuel uniquement, sans voix. Pas d'info trafic.
- **Limitations de vitesse et panneaux** : ils viennent d'OpenStreetMap et peuvent manquer ou
  être périmés. Les panneaux sur la route font foi.
- Tes favoris et destinations récentes restent sur ton téléphone ; rien n'est envoyé à un serveur
  à nous. Les recherches et itinéraires passent par les services publics listés ci-dessous.

## Limitations et panneaux

Dans les Bouches-du-Rhône, les limitations de vitesse et les panneaux sont embarqués dans le
site (dossier `data/fr-13`, 1,4 Mo découpés en petites cases) : rien à interroger en roulant,
seules les cases autour de la voiture sont chargées. Ailleurs, les limitations sont demandées
en direct à l'API Overpass et les panneaux ne sont pas annoncés.

Ce que contient le pack du 15 décembre 2026 :

| | |
|---|---|
| Stops | 3 381 |
| Cédez-le-passage | 4 998 |
| Feux | 3 635 |
| Ralentisseurs | 3 357 |
| Passages à niveau | 783 |
| Limitation connue | 88 % des autoroutes, 79 % des nationales, 66 % des départementales, 42 % des routes communales principales, 14 % des rues résidentielles |

Un panneau n'est annoncé que s'il se trouve devant la voiture, sur sa route, et s'il concerne
son sens de circulation. Le réglage « Panneaux annoncés » choisit lesquels.

Pour mettre le pack à jour ou ajouter un département, on télécharge son extrait chez
[OpenStreetMap France](https://download.openstreetmap.fr/extracts/europe/france/) puis :

```bash
pip install osmium
```

```bash
python3 tools/build-road-data.py bouches_du_rhone-latest.osm.pbf data/fr-13 --id fr-13 --name "Bouches-du-Rhône"
```

## Sur l'écran de la voiture

CarPlay n'affiche que des applications natives approuvées par Apple ; un site web n'y a pas
accès, et la demande d'agrément pour une application de navigation est longue et incertaine.

La voie praticable est un **boîtier Android pour prise CarPlay** (vendu sous le nom de
« CarPlay AI box ») : il se branche sur la prise USB CarPlay de la voiture, se fait passer pour
un téléphone et affiche un Android complet sur l'écran de bord. On y ouvre Sillage dans Chrome
et on l'installe comme sur un téléphone. Il faut une voiture avec CarPlay filaire d'origine, et
une connexion (partage du téléphone ou carte SIM du boîtier).

Sillage s'adapte à ces écrans : sur un grand écran tactile, toute l'interface et la carte
s'agrandissent d'un même facteur pour rester lisibles à distance.

## Mettre en ligne (GitHub Pages)

Le site est fait de fichiers statiques, sans étape de construction.
GitHub Pages publie le contenu de la branche `gh-pages` à l'adresse
<https://l0c4l-h0st.github.io/sillage-gps/>, en HTTPS, ce qui est indispensable
pour la géolocalisation.

Le travail se fait sur `main`. Pour publier une mise à jour, on recopie `main` dans `gh-pages` :

```bash
git push origin main:gh-pages
```

Pour publier directement `main` à la place : **Settings → Pages → Deploy from a branch →
`main` / racine**, puis supprimer la branche `gh-pages`.

Pour l'essayer sur un ordinateur :

```bash
python3 -m http.server 8000
```

puis ouvrir `http://localhost:8000/?demo`.

## Services et crédits

- Données cartographiques © les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright)
- Tuiles vectorielles [OpenFreeMap](https://openfreemap.org), schéma [OpenMapTiles](https://openmaptiles.org)
- Itinéraires [OSRM](https://project-osrm.org), serveurs de la [FOSSGIS](https://routing.openstreetmap.de)
- Recherche d'adresses [Photon](https://photon.komoot.io) (komoot), secours Nominatim
- Limitations de vitesse et panneaux : données OpenStreetMap sous licence
  [ODbL](https://opendatacommons.org/licenses/odbl/), extraits d'OpenStreetMap France ;
  API Overpass hors des départements embarqués
- Affichage de la carte [MapLibre GL JS](https://maplibre.org) (licence BSD 3 clauses, voir `vendor/`)
- Police [Barlow](https://github.com/jpt/barlow) (licence OFL, voir `fonts/`)

Ces services sont gratuits et communautaires : ils conviennent à un usage personnel,
sans garantie de disponibilité.
