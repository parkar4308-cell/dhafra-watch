"""Add an openly licensed photo to each place in data/places.json from Wikimedia Commons.

Usage: python scripts/add_photos.py            (only places without a photo)
       python scripts/add_photos.py --refresh  (redo all)

How it picks: Commons files geotagged within 3 km (then 10 km) of the place, scored by how many words
of the place name appear in the file title, then by distance. Only CC0, public domain, CC BY and
CC BY-SA files are used, and the author and licence are stored so the app can credit them.
No match means no photo; the card keeps its line drawing.
"""
import json, re, sys, time, html, pathlib, urllib.error, urllib.parse, urllib.request

API = 'https://commons.wikimedia.org/w/api.php'
UA = {'User-Agent': 'HimaPlaces/1.0 (student project; places photo lookup)'}
OK_LICENCE = re.compile(r'^(cc0|public domain|pd|cc by(-sa)? ?\d(\.\d)?)', re.I)
STOP = {'the', 'al', 'el', 'of', 'and', 'beach', 'camp', 'trail', 'park', 'wadi', 'jebel', 'jabal', 'mountain', 'uae', 'dubai', 'abu', 'dhabi', 'sharjah'}

def get(params):
    q = urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(f'{API}?{q}', headers=UA), timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            time.sleep(int(e.headers.get('Retry-After') or 0) or 5 * (attempt + 1))

def strip(s):
    return html.unescape(re.sub(r'<[^>]+>', '', s or '')).strip()

def words(name):
    return {w for w in re.findall(r'[a-z]{3,}', name.lower()) if w not in STOP}

def candidates(lat, lng, radius):
    d = get({'action': 'query', 'generator': 'geosearch', 'ggscoord': f'{lat}|{lng}', 'ggsradius': radius,
             'ggslimit': 40, 'ggsnamespace': 6, 'prop': 'imageinfo|coordinates', 'iiprop': 'url|extmetadata|mime',
             'iiurlwidth': 640})
    return d.get('query', {}).get('pages', [])

def pick(place):
    want = words(place['name'])
    for radius in (3000, 10000):
        best = None
        for p in candidates(place['lat'], place['lng'], radius):
            ii = (p.get('imageinfo') or [{}])[0]
            if ii.get('mime') not in ('image/jpeg', 'image/png'):
                continue
            meta = ii.get('extmetadata', {})
            lic = strip(meta.get('LicenseShortName', {}).get('value'))
            if not OK_LICENCE.match(lic):
                continue
            title = p['title'].lower()
            if re.search(r'map|logo|flag|sign|plan|diagram|selfie|portrait|mosque|masjid|bazaar|souq|souk|coffee|shop|home|house|cent(er|re)|mall|hotel|road|street|building|tower|office|school|hospital|airport|car|station|tamm|restaurant|cafe|villa|apartment|interior|construct', title):
                continue
            score = len(want & words(title))
            nature = bool(re.search(r'desert|dune|sand|beach|sea|coast|shore|mountain|jebel|jabal|peak|summit|wadi|lake|mangrove|sunset|sunrise|view|camp|oasis|trail|rock|cliff|canyon|valley|dam|island|bay|lagoon|palm|tree|ghaf|flamingo|bird|nature|reserve|park|hill|cave|pool|spring|landscape', title))
            if score == 0 and not nature:
                continue
            dist = (p.get('coordinates') or [{}])[0].get('dist', radius)
            key = (score, -dist)
            if not best or key > best[0]:
                best = (key, {
                    'url': ii.get('thumburl') or ii['url'],
                    'page': ii.get('descriptionurl'),
                    'author': strip(meta.get('Artist', {}).get('value'))[:80] or 'Unknown',
                    'license': lic,
                })
        if best:
            return best[1]
        time.sleep(1.5)
    return None

def main():
    path = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'places.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    refresh = '--refresh' in sys.argv
    found = 0
    for place in data['places']:
        if place.get('photo') and not refresh:
            found += 1
            continue
        try:
            photo = pick(place)
        except Exception as e:  # network hiccup: leave the line drawing
            print('skip', place['slug'], e)
            photo = None
        if photo:
            place['photo'] = photo
            found += 1
        else:
            place.pop('photo', None)
        print(('PHOTO ' if photo else 'none  ') + place['slug'])
        time.sleep(1.5)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{found}/{len(data["places"])} places have a photo')

if __name__ == '__main__':
    main()
