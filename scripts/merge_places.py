"""Merge new places from research notes (research4/*.md, one ```json block each) into data/places.json.

Usage: python scripts/merge_places.py <research4 folder>
Closed or dangerous places are dropped. Estimated coordinates are marked approx (no Directions button).
Existing slugs are never overwritten.
"""
import json, re, sys, pathlib

TERRAINS = {'dune', 'desert', 'beach', 'mountain', 'lake', 'island', 'wetland', 'trail'}
src = pathlib.Path(sys.argv[1])
path = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'places.json'
data = json.loads(path.read_text(encoding='utf-8'))
have = {p['slug'] for p in data['places']}
added, dropped = [], []
for f in sorted(src.glob('*.md')):
    rows = json.loads(re.findall(r"```json\s*(.*?)```", f.read_text(encoding='utf-8'), re.S)[-1])
    for r in rows:
        if r.get('status') not in ('ok', 'check') or r.get('lat') is None or r['slug'] in have:
            dropped.append(f"{r.get('slug')} ({r.get('status')}: {r.get('closed_reason') or 'duplicate or no coords'})")
            continue
        kind = r.get('kind') if r.get('kind') in ('camp', 'trail', 'spot') else 'spot'
        p = {
            'slug': r['slug'], 'name': r['name'], 'emirate': r['emirate'], 'kind': kind,
            'terrain': r.get('terrain') if r.get('terrain') in TERRAINS else 'desert',
            'lat': float(r['lat']), 'lng': float(r['lng']),
            'approx': bool(re.search(r'approx|inferred|estimat', r.get('coords_source') or 'approx', re.I)),
            'status': r['status'], 'designated': bool(r.get('designated')) and kind == 'camp',
            'rules': r.get('rules') or '', 'facilities': r.get('facilities') or '', 'season': r.get('season') or '',
            'note': r.get('note') or '', 'source': r['source_url'],
        }
        if kind == 'trail':
            p['length_km'] = r.get('length_km'); p['difficulty'] = r.get('difficulty') or ''
        data['places'].append(p); have.add(p['slug']); added.append(p['slug'])
path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'added {len(added)}, dropped {len(dropped)}, total {len(data["places"])}')
for d in dropped: print('  dropped', d)
