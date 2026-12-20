"""
Downloads the village's Poly Haven textures and models (CC0) into a cache folder,
skipping files already there.

    python fetch.py <cache_dir>

Layout of the cache:
    textures/<polyhaven id>/<id>_{diff,nor_dx,arm,disp}_2k.{jpg,png}
    models/<polyhaven id>/<id>_2k.gltf, its .bin and textures/
Standard library only, so any Python runs it (Blender's included).
"""

import json
import os
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assets import MODELS, TEXTURES  # noqa: E402

API = "https://api.polyhaven.com/files/"
HEADERS = {"User-Agent": "fpv-missions-village-fetch"}
RES = "2k"


def get(url, attempts=4):
    for i in range(attempts):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120) as r:
                return r.read()
        except Exception as e:  # network hiccups: try again a few times
            if i == attempts - 1:
                raise
            print(f"  retry {url}: {e}")
            time.sleep(2 + 3 * i)


def download(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    with open(path + ".part", "wb") as f:
        f.write(data)
    os.replace(path + ".part", path)
    return True


def fetch_texture(ph_id, root):
    files = json.loads(get(API + ph_id))
    folder = os.path.join(root, "textures", ph_id)
    got = 0
    for key, fmt in (("Diffuse", "jpg"), ("nor_dx", "jpg"), ("arm", "jpg"), ("Displacement", "png")):
        entry = files.get(key, {}).get(RES, {}).get(fmt)
        if not entry:
            print(f"  {ph_id}: no {key} {RES} {fmt}")
            continue
        url = entry["url"]
        got += download(url, os.path.join(folder, url.rsplit("/", 1)[1]))
    print(f"texture {ph_id}: {got} new files")


def fetch_model(ph_id, root):
    files = json.loads(get(API + ph_id))
    entry = files["gltf"][RES]["gltf"]
    folder = os.path.join(root, "models", ph_id)
    got = download(entry["url"], os.path.join(folder, entry["url"].rsplit("/", 1)[1]))
    for rel, inc in entry.get("include", {}).items():
        got += download(inc["url"], os.path.join(folder, rel))
    print(f"model {ph_id}: {got} new files")


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    root = os.path.abspath(args[0] if args else "polyhaven")
    for ph_id, _size in TEXTURES.values():
        fetch_texture(ph_id, root)
    for ph_id in MODELS.values():
        fetch_model(ph_id, root)
    print("FETCH done")


if __name__ == "__main__":
    main()
