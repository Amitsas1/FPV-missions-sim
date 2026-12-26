"""Turns Poly Haven scans into the town's detail maps: python3 town-surfaces.py <scans> <public/textures>.

Unlike the grey maps from bake-textures.sh these keep the scan's colour differences
(one tile more orange than the next). The average is one half, so the game's own
colour, doubled, still decides the overall tint.
"""
import sys, cv2, numpy as np
from PIL import Image
SRC, OUT = sys.argv[1], sys.argv[2]
def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def wrapblur(a, s): b = np.tile(a, (3, 3, 1)); h, w = a.shape[:2]; b = cv2.resize(b, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA); b = cv2.GaussianBlur(b, (0, 0), s / 4); return cv2.resize(b, (w * 3, h * 3))[h:2 * h, w:2 * w]
for src, name, chroma, contrast in (('clay_roof_tiles_02', 'roof', .85, .85), ('cobblestone_floor_04', 'paving', .6, .9), ('white_sandstone_blocks_02', 'stone', .8, 1.05), ('large_sandstone_blocks_01', 'sandstone', .7, .85)):
    a = lin(cv2.imread(f'{SRC}/{src}.jpg')[..., ::-1].astype(np.float32) / 255).astype(np.float32); a = a / wrapblur(a, dict(roof=110, paving=45, stone=140, sandstone=200)[name]); a = np.clip(a, .02, 4) ** contrast
    g = a.mean(2, keepdims=True); a = g + (a - g) * chroma
    for _ in range(4): a = np.clip(a / a.mean((0, 1)), 0, 2)
    c = (a * 127.5 + .5).clip(0, 255).astype(np.uint8); Image.fromarray(c).save(f'{OUT}/{name}.webp', quality=86, method=6); Image.fromarray(cv2.resize(c, (512, 512), interpolation=cv2.INTER_AREA)).save(f'{OUT}/{name}-512.webp', quality=82, method=6)
    n = cv2.resize(cv2.imread(f'{SRC}/{src}_nor_gl.jpg')[..., ::-1], (1024, 1024)); Image.fromarray(n.copy()).save(f'{OUT}/{name}-n.webp', quality=80, method=6)
