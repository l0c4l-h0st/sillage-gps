#!/usr/bin/env python3
"""Fabrique un pack de données routières pour Sillage à partir d'un extrait OpenStreetMap.

Le pack contient, découpé en petites cases géographiques :
  - les limitations de vitesse, route par route ;
  - les panneaux et équipements utiles en conduite : stops, cédez-le-passage, feux,
    ralentisseurs et passages à niveau, avec le sens de circulation concerné.

Usage :
    pip install osmium
    python3 tools/build-road-data.py bouches_du_rhone-latest.osm.pbf data/fr-13 \
        --id fr-13 --name "Bouches-du-Rhône"

Les extraits par département sont publiés par OpenStreetMap France :
https://download.openstreetmap.fr/extracts/europe/france/
"""

import argparse
import collections
import datetime
import json
import math
import os
import re
import shutil

import osmium

# Taille d'une case, en degrés (environ 4,8 km sur 5 km à nos latitudes).
CELL_LON = 0.06
CELL_LAT = 0.045

# Routes ouvertes aux voitures, avec leur rang d'importance.
ROADS = {
    'motorway': 7, 'trunk': 6, 'primary': 5, 'secondary': 4, 'tertiary': 3,
    'unclassified': 2, 'residential': 2, 'road': 2, 'living_street': 1, 'service': 1,
    'motorway_link': 6.5, 'trunk_link': 5.5, 'primary_link': 4.5, 'secondary_link': 3.5,
    'tertiary_link': 2.5,
}

IMPLICIT = {
    'fr:urban': 50, 'fr:rural': 80, 'fr:motorway': 130,
    'fr:zone30': 30, 'fr:zone20': 20, 'fr:living_street': 20,
}
BUMPS = {'bump', 'hump', 'table', 'cushion', 'rumble_strip', 'yes'}

# Types de panneaux dans le pack.
STOP, GIVE_WAY, LIGHTS, BUMP, RAIL = 's', 'g', 'f', 'r', 'p'


def parse_speed(raw):
    """Valeur OSM « maxspeed » en km/h, ou None si elle n'est pas exploitable."""
    if not raw:
        return None
    v = raw.strip().lower()
    if v in IMPLICIT:
        return IMPLICIT[v]
    m = re.fullmatch(r'(?:fr:)?(\d{1,3})(?:\s*(?:km/h|kmh|kph))?', v)
    if not m:
        return None
    n = int(m.group(1))
    return n if 5 <= n <= 130 else None


def way_limits(tags):
    """Limites (sens du tracé, sens inverse) d'une route, ou (None, None)."""
    both = parse_speed(tags.get('maxspeed'))
    fwd = parse_speed(tags.get('maxspeed:forward')) or both
    back = parse_speed(tags.get('maxspeed:backward')) or both
    if fwd is None and back is None:
        for key in ('maxspeed:type', 'source:maxspeed', 'zone:maxspeed', 'zone:traffic'):
            both = IMPLICIT.get((tags.get(key) or '').strip().lower())
            if both:
                break
        if both is None and tags.get('highway') == 'living_street':
            both = 20  # zone de rencontre
        fwd = back = both
    return fwd, back


def way_oneway(tags):
    """+1 si la route se parcourt dans le sens du tracé, -1 dans l'autre, 0 dans les deux."""
    v = tags.get('oneway')
    if v in ('yes', '1', 'true'):
        return 1
    if v in ('-1', 'reverse'):
        return -1
    if v == 'no':
        return 0
    if tags.get('junction') in ('roundabout', 'circular'):
        return 1
    if tags.get('highway') in ('motorway', 'motorway_link'):
        return 1
    return 0


def dist(a, b):
    """Distance en mètres entre deux points (lon, lat) proches."""
    kx = math.cos(math.radians((a[1] + b[1]) / 2)) * 111320
    return math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * 110540)


def bearing(a, b):
    """Cap en degrés (0 = nord) pour aller de a vers b."""
    kx = math.cos(math.radians((a[1] + b[1]) / 2)) * 111320
    return round(math.degrees(math.atan2((b[0] - a[0]) * kx, (b[1] - a[1]) * 110540))) % 360


def simplify(coords, tol=1.5):
    """Allège un tracé (Douglas-Peucker) sans s'écarter de plus de `tol` mètres."""
    if len(coords) < 3:
        return coords
    lat0 = coords[0][1]
    kx = math.cos(math.radians(lat0)) * 111320
    pts = [((x - coords[0][0]) * kx, (y - lat0) * 110540) for x, y in coords]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        seg = dx * dx + dy * dy
        worst, at = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if seg == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg))
                d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > worst:
                worst, at = d, i
        if worst > tol:
            keep[at] = True
            stack.append((a, at))
            stack.append((at, b))
    return [c for c, k in zip(coords, keep) if k]


def encode_polyline(coords):
    """Tracé compact au format « polyline » (précision 1e-5), comme celui de Google."""
    out = []
    prev_lat = prev_lon = 0
    for lon, lat in coords:
        ilat, ilon = round(lat * 1e5), round(lon * 1e5)
        for delta in (ilat - prev_lat, ilon - prev_lon):
            v = ~(delta << 1) if delta < 0 else delta << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        prev_lat, prev_lon = ilat, ilon
    return ''.join(out)


def cell_of(lon, lat):
    return math.floor(lon / CELL_LON), math.floor(lat / CELL_LAT)


def cells_of_path(coords):
    """Toutes les cases traversées par un tracé."""
    cells = set()
    for a, b in zip(coords, coords[1:]):
        n = max(1, math.ceil(dist(a, b) / 150))
        for i in range(n + 1):
            t = i / n
            cells.add(cell_of(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return cells


def read(path):
    ways = []  # (classe, sens unique, étiquettes utiles, [réf. de nœud], [(lon, lat)])
    signs = {}  # réf. de nœud -> (type, lon, lat, sens indiqué)
    keys = osmium.filter.KeyFilter('highway', 'traffic_calming', 'railway')
    for o in osmium.FileProcessor(path).with_locations().with_filter(keys):
        t = o.tags
        if o.is_node():
            hw = t.get('highway')
            kind = None
            if hw == 'stop':
                kind = STOP
            elif hw == 'give_way':
                kind = GIVE_WAY
            elif hw == 'traffic_signals':
                kind = LIGHTS
            elif t.get('traffic_calming') in BUMPS:
                kind = BUMP
            elif t.get('railway') == 'level_crossing':
                kind = RAIL
            if kind:
                direction = t.get('direction') or t.get('traffic_signals:direction') or ''
                signs[o.id] = (kind, o.location.lon, o.location.lat, direction.strip().lower())
        elif o.is_way():
            hw = t.get('highway')
            if hw not in ROADS or t.get('area') == 'yes':
                continue
            refs, coords = [], []
            for n in o.nodes:
                if n.location.valid():
                    refs.append(n.ref)
                    coords.append((n.location.lon, n.location.lat))
            if len(coords) >= 2:
                ways.append((hw, way_oneway(t), way_limits(t), refs, coords))
    return ways, signs


def walk_to_junction(wi, pos, step, ways, degree, at_end, limit=120):
    """Distance à parcourir depuis un nœud, dans le sens `step`, jusqu'au prochain carrefour."""
    w, p, d = wi, pos, 0.0
    for _ in range(400):
        refs, coords = ways[w][3], ways[w][4]
        q = p + step
        if not 0 <= q < len(coords):
            # Bout du tronçon : on continue sur le suivant s'il n'y en a qu'un.
            nxt = [(w2, p2) for w2, p2 in at_end.get(refs[p], ()) if w2 != w]
            if len(nxt) != 1:
                return None
            w, p = nxt[0]
            step = 1 if p == 0 else -1
            continue
        d += dist(coords[p], coords[q])
        if d > limit:
            return None
        p = q
        if degree[refs[p]] >= 3:
            return d
    return None


def sign_bearings(ref, kind, direction, ways, degree, at_node, at_end):
    """Caps d'approche concernés par un panneau, et la façon dont ils ont été trouvés.

    [-1] signifie « tous les sens ». None : le panneau n'est pas sur une route.
    """
    spots = at_node.get(ref)
    if not spots:
        return None, 'hors route'

    def travel(wi, pos, step):
        """Cap de circulation au nœud `pos` quand on parcourt le tracé dans le sens `step`."""
        coords = ways[wi][4]
        a, b = pos - step, pos
        if not 0 <= a < len(coords):
            a, b = pos, pos + step
        return bearing(coords[a], coords[b])

    # De préférence un tronçon que le nœud ne termine pas.
    wi, pos = next(((w, p) for w, p in spots if 0 < p < len(ways[w][4]) - 1), spots[0])

    # 1. Le sens est écrit dans OpenStreetMap.
    if direction in ('forward', 'backward'):
        return [travel(wi, pos, 1 if direction == 'forward' else -1)], 'sens indiqué'
    if re.fullmatch(r'\d{1,3}', direction):
        return [(int(direction) + 180) % 360], 'sens indiqué'  # le panneau fait face à l'usager
    if kind in (BUMP, RAIL) or direction == 'both':
        return [-1], 'tous sens'

    if degree[ref] < 3:
        # 2. Route à sens unique : pas d'ambiguïté.
        oneway = ways[wi][1]
        if oneway:
            return [travel(wi, pos, oneway)], 'sens unique'
        # 3. Le panneau s'adresse à ceux qui roulent vers le carrefour le plus proche.
        found = []
        for step in (1, -1):
            d = walk_to_junction(wi, pos, step, ways, degree, at_end)
            if d is not None:
                found.append((d, step))
        if found:
            return [travel(wi, pos, min(found)[1])], 'carrefour proche'
        return [-1], 'tous sens'

    # 4. Le panneau est posé sur le carrefour lui-même.
    if kind == LIGHTS:
        return [-1], 'tous sens'
    # Un stop ou un cédez-le-passage concerne les routes les moins importantes qui y arrivent.
    arms, top = [], 0
    for w, p in spots:
        cls, oneway, _, _, coords = ways[w]
        for step in (1, -1):
            q = p - step  # nœud d'où l'on arrive en roulant dans le sens `step`
            if not 0 <= q < len(coords):
                continue
            top = max(top, ROADS[cls])
            if oneway and oneway != step:
                continue  # sens interdit : personne n'arrive par là
            arms.append((ROADS[cls], bearing(coords[q], coords[p])))
    minor = sorted({b for rank, b in arms if rank < top})
    if minor:
        return minor, 'route secondaire'
    return [-1], 'tous sens'


def extract_date(path):
    try:
        header = osmium.io.Reader(path).header()
        stamp = header.get('osmosis_replication_timestamp') or header.get('timestamp')
        if stamp:
            return stamp[:10]
    except Exception:
        pass
    return datetime.date.fromtimestamp(os.path.getmtime(path)).isoformat()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('pbf', help="extrait OpenStreetMap (.osm.pbf)")
    ap.add_argument('out', help="dossier du pack, par exemple data/fr-13")
    ap.add_argument('--id', default='fr-13')
    ap.add_argument('--name', default='Bouches-du-Rhône')
    args = ap.parse_args()

    ways, signs = read(args.pbf)

    degree = collections.Counter()  # nombre de branches à chaque nœud : 3 ou plus = carrefour
    at_node = collections.defaultdict(list)  # nœud de panneau -> [(tronçon, position)]
    at_end = collections.defaultdict(list)  # nœud de bout de tronçon -> [(tronçon, position)]
    for wi, (_, _, _, refs, _) in enumerate(ways):
        last = len(refs) - 1
        for p, ref in enumerate(refs):
            degree[ref] += 1 if p in (0, last) else 2
            if ref in signs:
                at_node[ref].append((wi, p))
        at_end[refs[0]].append((wi, 0))
        at_end[refs[last]].append((wi, last))

    cells = collections.defaultdict(lambda: {'w': [], 's': []})
    km_all = collections.Counter()
    km_known = collections.Counter()
    for cls, oneway, (fwd, back), _, coords in ways:
        group = cls.replace('_link', '')
        length = sum(dist(a, b) for a, b in zip(coords, coords[1:])) / 1000
        km_all[group] += length
        if fwd is None and back is None:
            continue
        km_known[group] += length
        line = simplify(coords)
        # [tracé, limite dans le sens du tracé, sens unique (0 non, 1 sens du tracé, 2 inverse), limite inverse]
        rec = [encode_polyline(line), fwd or 0, {0: 0, 1: 1, -1: 2}[oneway]]
        if back != fwd:
            rec.append(back or 0)
        for c in cells_of_path(line):
            cells[c]['w'].append(rec)

    kinds = collections.Counter()
    hows = collections.Counter()
    for ref, (kind, lon, lat, direction) in signs.items():
        bearings, how = sign_bearings(ref, kind, direction, ways, degree, at_node, at_end)
        hows[kind, how] += 1
        if bearings is None:
            continue
        kinds[kind] += 1
        for b in bearings:
            cells[cell_of(lon, lat)]['s'].append([kind, round(lon, 5), round(lat, 5), b])

    if os.path.isdir(args.out):
        shutil.rmtree(args.out)
    os.makedirs(args.out)
    total = 0
    for (cx, cy), content in cells.items():
        with open(os.path.join(args.out, f'c{cx}_{cy}.json'), 'w', encoding='utf-8') as f:
            json.dump(content, f, separators=(',', ':'), ensure_ascii=False)
        total += os.path.getsize(f.name)

    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    index = {
        'id': args.id,
        'name': args.name,
        'source': 'OpenStreetMap',
        'licence': 'ODbL',
        'date': extract_date(args.pbf),
        'cell': [CELL_LON, CELL_LAT],
        'bbox': [
            round(min(xs) * CELL_LON, 4), round(min(ys) * CELL_LAT, 4),
            round((max(xs) + 1) * CELL_LON, 4), round((max(ys) + 1) * CELL_LAT, 4),
        ],
        'cells': sorted(f'{cx}_{cy}' for cx, cy in cells),
        'counts': {
            'stops': kinds[STOP], 'giveWays': kinds[GIVE_WAY], 'lights': kinds[LIGHTS],
            'bumps': kinds[BUMP], 'railCrossings': kinds[RAIL],
            'kmWithLimit': round(sum(km_known.values())), 'kmTotal': round(sum(km_all.values())),
        },
    }
    with open(os.path.join(args.out, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, separators=(',', ':'), ensure_ascii=False)

    # La liste des packs, lue par l'application au démarrage.
    root = os.path.dirname(os.path.abspath(args.out))
    listing = os.path.join(root, 'index.json')
    packs = []
    if os.path.exists(listing):
        with open(listing, encoding='utf-8') as f:
            packs = json.load(f).get('packs', [])
    if args.id not in packs:
        packs.append(args.id)
    with open(listing, 'w', encoding='utf-8') as f:
        json.dump({'packs': sorted(packs)}, f, separators=(',', ':'))

    print(f"{args.name} — extrait du {index['date']}")
    print(f"{len(cells)} cases, {total / 1e6:.1f} Mo")
    print('Limitations connues, en km de route :')
    for group in sorted(km_all, key=lambda g: -ROADS[g]):
        share = 100 * km_known[group] / km_all[group] if km_all[group] else 0
        print(f"  {group:14s} {km_known[group]:8.0f} / {km_all[group]:8.0f} km  ({share:3.0f} %)")
    print('Panneaux :')
    for (kind, how), n in sorted(hows.items()):
        print(f'  {kind} {how:18s} {n}')


if __name__ == '__main__':
    main()
