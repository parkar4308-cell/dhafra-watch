"""python scripts/seed_osm_waste.py   (writes data/osm_waste_uae.json)

Downloads mapped bins, recycling points, recycling centres and waste skips from OpenStreetMap
(Overpass API) for the UAE areas the app is tested in, and writes a compact JSON file the app ships with (no database table needed).
Data (c) OpenStreetMap contributors, ODbL. Run rarely: public Overpass servers are shared and free.
"""
import json
import sys
import time
import urllib.parse
import urllib.request

SERVERS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
AREAS = {  # south, west, north, east
    "Abu Dhabi city": (24.20, 54.25, 24.65, 54.75),
    "Al Dhafra coast and Mirfa": (23.85, 52.50, 24.25, 53.85),
    "Ruwais": (24.05, 52.65, 24.20, 52.85),
    "Liwa and Tal Moreeb": (22.90, 53.30, 23.30, 54.40),
    "Al Ain": (24.05, 55.60, 24.35, 55.90),
    "Dubai": (24.95, 55.05, 25.35, 55.45),
    "Sharjah and Ajman": (25.25, 55.35, 25.45, 55.60),
}


def query(bbox):
    s, w, n, e = bbox
    return (f'[out:json][timeout:90][bbox:{s},{w},{n},{e}];('
            'node["amenity"~"^(waste_basket|recycling|waste_disposal)$"];'
            'way["amenity"~"^(recycling|waste_disposal)$"];'
            ');out center tags;')


def fetch(bbox):
    data = urllib.parse.urlencode({"data": query(bbox)}).encode()
    for url in SERVERS:
        req = urllib.request.Request(url, data=data, headers={"User-Agent": "dhafra-watch-seed (hackathon prototype)"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)["elements"]
        except Exception as exc:  # try the next server
            print(f"-- {url} failed: {exc}", file=sys.stderr)
    return []


def kind_of(t):
    if t.get("amenity") == "recycling":
        return "centre" if t.get("recycling_type") == "centre" else "recycling"
    if t.get("amenity") == "waste_disposal":
        return "disposal"
    return "bin"


seen, points = set(), []
for name, bbox in AREAS.items():
    els = fetch(bbox)
    print(f"-- {name}: {len(els)} elements", file=sys.stderr)
    for e in els:
        lat = e.get("lat", (e.get("center") or {}).get("lat"))
        lng = e.get("lon", (e.get("center") or {}).get("lon"))
        key = f'{e["type"]}/{e["id"]}'
        if lat is None or lng is None or key in seen:
            continue
        seen.add(key)
        t = e.get("tags", {})
        p = {"id": key, "k": kind_of(t), "lat": round(lat, 6), "lng": round(lng, 6)}
        osm_name = t.get("name") or t.get("operator")
        accepts = ", ".join(k[10:].replace("_", " ") for k, v in t.items() if k.startswith("recycling:") and v == "yes")
        if osm_name: p["n"] = osm_name
        if accepts: p["a"] = accepts
        if t.get("opening_hours"): p["h"] = t["opening_hours"]
        points.append(p)
    time.sleep(5)

out = {"source": "OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
       "fetched": time.strftime("%Y-%m-%d"), "areas": list(AREAS), "boxes": [list(b) for b in AREAS.values()], "points": points}
with open("data/osm_waste_uae.json", "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"{len(points)} points written to data/osm_waste_uae.json", file=sys.stderr)
