# Sillage

Sillage est un GPS pour le téléphone, à poser sur un support dans la voiture.
C'est une application web : rien à télécharger sur un store, elle s'ouvre dans le navigateur
et s'installe sur l'écran d'accueil.

- Carte plein écran vue de dessus : îlots bleu nuit, routes claires, bâtiments bleus, parcs verts (ou carte sombre pour la nuit), avec les noms de rues, qui tourne dans le sens de la marche
- Tracé de l'itinéraire en magenta, guidage visuel virage par virage
- Compteur de vitesse avec la limitation de la route quand elle est connue
- Mini-carte du trajet, chrono, distance restante et heure d'arrivée
- G-mètre (accélérations, freinages, virages)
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

- **CarPlay** : un site web ne peut pas s'afficher sur l'écran CarPlay. Apple n'y accepte que des
  applications natives approuvées. Sillage s'utilise donc sur le téléphone lui-même.
- **Connexion** : la carte, les itinéraires et la recherche ont besoin d'Internet.
  L'application elle-même reste disponible hors ligne une fois installée.
- **Guidage** : visuel uniquement, sans voix. Pas d'info trafic.
- **Limitations de vitesse** : elles viennent d'OpenStreetMap et peuvent manquer ou être
  périmées. Les panneaux sur la route font foi.
- Tes favoris et destinations récentes restent sur ton téléphone ; rien n'est envoyé à un serveur
  à nous. Les recherches et itinéraires passent par les services publics listés ci-dessous.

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
- Limitations de vitesse via l'API Overpass
- Affichage de la carte [MapLibre GL JS](https://maplibre.org) (licence BSD 3 clauses, voir `vendor/`)
- Police [Barlow](https://github.com/jpt/barlow) (licence OFL, voir `fonts/`)

Ces services sont gratuits et communautaires : ils conviennent à un usage personnel,
sans garantie de disponibilité.
