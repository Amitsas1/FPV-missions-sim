"""Gives the salon's chairs new covers and frames: burgundy damask and polished walnut, in place of grey cloth and black
wood; and the cabinet's black insides and top the same walnut (Poly Haven's ArmChair_01, Sofa_01 and painted_wooden_cabinet, CC0: see public/models/CREDITS.md). Works from the models as downloaded:

  git show <the commit before this file>:public/models/Sofa_01.glb > <folder>/Sofa_01.glb   (and the others)
  python3 tools/houses/restain.py <folder> public/models
"""
import io
import json
import struct
import sys

import cv2
import numpy as np
from PIL import Image

SIZE = 512


def damask(repeat):
    """Leaf-shaped cells that hook into each other, a flower in each."""
    y, x = np.mgrid[0:SIZE, 0:SIZE] / SIZE * repeat
    y = y * 0.7
    m = np.zeros((SIZE, SIZE), np.float32)
    for n in (0, 1):
        d = (x - n / 2 - (0.25 - 0.5 * n) * np.cos(2 * np.pi * y) + 0.5) % 1 - 0.5
        m = np.maximum(m, (np.abs(d) < 0.022 + 0.02 * np.sin(2 * np.pi * y) ** 2) * 1.0)
        u, v = (x - 0.25 - n / 2 + 0.5) % 1 - 0.5, ((y - 0.5 + n / 2 + 0.5) % 1 - 0.5) / 0.7
        r, a = np.hypot(u, v), np.arctan2(v, u)
        m = np.maximum(m, ((r < 0.13 + 0.05 * np.cos(6 * a)) & (r > 0.045)) * 1.0)
        for side in (-1, 1):
            m = np.maximum(m, ((u / 0.045) ** 2 + ((v - side * 0.32) / 0.1) ** 2 < 1) * 0.9)
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.6)


def cover(a, dark, repeat, strong):
    grey = a.mean(2)
    y = np.mgrid[0:SIZE, 0:SIZE][0] / SIZE
    wood = np.clip((dark + 0.07 - cv2.GaussianBlur(grey, (0, 0), 0.8)) / 0.10, 0, 1)[..., None]
    rel = grey / max(np.median(grey[wood[..., 0] < 0.1]), 1e-3)
    cloth = np.array([0.43, 0.185, 0.17]) * (np.clip(rel, 0.4, 1.2) ** 1.2)[..., None]
    cloth = cloth * (1 + 0.20 * damask(repeat) - 0.04)[..., None] + np.array([0.035, 0.03, 0.012]) * damask(repeat)[..., None]
    own = np.clip(grey / dark, 0, 1)
    grain = strong * np.sin(y * 900 + 6 * cv2.GaussianBlur(np.random.default_rng(1).normal(size=grey.shape), (0, 0), 14) * 14)
    walnut = np.array([0.47, 0.30, 0.185]) * (0.62 + 0.75 * own + grain)[..., None]
    return (cloth if repeat else a) * (1 - wood) + walnut * wood


# (the armchair's own wood already has a grain: a second one across it looks woven)
for name, dark, repeat, strong in (('ArmChair_01', 0.40, 8, 0), ('Sofa_01', 0.27, 8, 0.05), ('painted_wooden_cabinet', 0.30, 0, 0.05)):
    b = open(f'{sys.argv[1]}/{name}.glb', 'rb').read()
    n = struct.unpack_from('<I', b, 12)[0]
    j, data = json.loads(b[20 : 20 + n]), b[28 + n :]
    pick = j['images'][next(i for i, im in enumerate(j['images']) if im['name'].endswith('_diff'))]['bufferView']
    # (a compressed mesh says itself where its bytes are)
    where = [v.get('extensions', {}).get('EXT_meshopt_compression', v) for v in j['bufferViews']]
    parts = []
    for i, v in enumerate(where):
        q = data[v.get('byteOffset', 0) : v.get('byteOffset', 0) + v['byteLength']]
        if i == pick:
            a = np.asarray(Image.open(io.BytesIO(q)).convert('RGB').resize((SIZE, SIZE))) / 255.0
            out = io.BytesIO()
            Image.fromarray((np.clip(cover(a, dark, repeat, strong), 0, 1) * 255 + 0.5).astype('u1')).save(out, 'WEBP', quality=86, method=6)
            q = out.getvalue()
        parts.append(q)
    at = 0
    for v, q in zip(where, parts):
        v['byteOffset'], v['byteLength'] = at, len(q)
        at += len(q) + (-len(q) % 4)
    body = b''.join(q + b'\0' * (-len(q) % 4) for q in parts)
    j['buffers'][0]['byteLength'] = len(body)
    head = json.dumps(j, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    whole = struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(body)) + struct.pack('<I4s', len(head), b'JSON') + head + struct.pack('<I4s', len(body), b'BIN\0') + body
    open(f'{sys.argv[2]}/{name}.glb', 'wb').write(whole)
    print(name, len(b), '->', len(whole))
