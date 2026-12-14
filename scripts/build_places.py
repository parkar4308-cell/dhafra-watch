"""Build data/places.json (camping spots + hiking trails) from the research notes.

Usage: python scripts/build_places.py <research3 folder>
Rules: prohibited, closed and dangerous places are dropped so the app never recommends them;
coordinates not taken from a source page are flagged approx (no Directions button in the app).
"""
import json, re, sys, pathlib

src = pathlib.Path(sys.argv[1])

def load(name):
    text = (src / name).read_text(encoding='utf-8')
    return json.loads(re.findall(r"```json\s*(.*?)```", text, re.S)[-1])

# Corrections checked by hand on Dec 14, 2026.
OVERRIDES = {
    # Inside the protected Al Marmoom reserve; sources conflict (2017 ban vs later guides).
    'al-qudra-lakes': {'status': 'check'},
    # Use the app's own Mirfa site centre, placed from GPS at the beach.
    'mirfa-beach': {'lat': 24.1225, 'lng': 53.4415, 'approx': False},
    # Island reserve: walks only through the resort, reached by boat.
    'sir-bani-yas-nature-walks': {'status': 'check'},
    'al-rabi-mountain': {'terrain': 'mountain'},
}

places = []
for c in load('uae_camping_spots.md'):
    status = {'allowed': 'ok', 'designated': 'ok', 'unclear': 'check'}.get(c['camping'])
    if not status or c['lat'] is None:
        continue
    places.append({
        'slug': c['slug'], 'name': c['name'], 'emirate': c['emirate'], 'kind': 'camp',
        'terrain': c['type'], 'lat': c['lat'], 'lng': c['lng'],
        'approx': 'approx' in (c.get('coords_source') or '').lower() or 'inferred' in (c.get('coords_source') or '').lower(),
        'status': status, 'designated': c['camping'] == 'designated',
        'rules': c.get('rules') or '', 'facilities': c.get('facilities') or '', 'season': c.get('season') or '',
        'note': c.get('nature_note') or '', 'source': c['source_url'],
    })
for t in load('uae_hiking_trails.md'):
    status = {'official': 'ok', 'unofficial': 'check'}.get(t['status'])
    if not status or t['lat'] is None:
        continue
    places.append({
        'slug': t['slug'], 'name': t['name'], 'emirate': t['emirate'], 'kind': 'trail',
        'terrain': 'mountain' if t['emirate'] in ('Ras Al Khaimah', 'Fujairah', 'Dubai (Hatta)', 'Dubai') or 'Hafeet' in t['name'] else 'trail',
        'lat': t['lat'], 'lng': t['lng'],
        'approx': 'approx' in (t.get('coords_source') or '').lower() or 'inferred' in (t.get('coords_source') or '').lower(),
        'status': status, 'length_km': t.get('length_km'), 'difficulty': t.get('difficulty') or '',
        'rules': t.get('rules') or '', 'facilities': t.get('facilities') or '', 'season': t.get('season') or '',
        'note': t.get('nature_note') or '', 'source': t['source_url'],
    })
for p in places:
    p.update(OVERRIDES.get(p['slug'], {}))

out = pathlib.Path('data/places.json')
out.write_text(json.dumps({'checked': '2026-12-14', 'places': places}, ensure_ascii=False, indent=1), encoding='utf-8')
print(len(places), 'places:', sum(p['kind'] == 'camp' for p in places), 'camping,', sum(p['kind'] == 'trail' for p in places), 'trails,',
      sum(p['approx'] for p in places), 'approx,', sum(p['status'] == 'check' for p in places), 'check-rules')
