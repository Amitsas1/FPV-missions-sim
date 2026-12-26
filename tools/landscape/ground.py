"""Prepares the ground photos (Poly Haven scans): python3 ground.py <folder of 1k scans> <out>.

Each colour picture is stored as "how much brighter than average": sqrt(ratio / 4),
so a half means average and the game multiplies its own ground colour by it.
The -n pictures hold the bumps (red, green) and the height (blue).
"""
import sys, cv2, numpy as np
from PIL import Image
SRC, OUT = sys.argv[1], sys.argv[2]
def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def wrapblur(a, s): b = np.tile(a, (3, 3, 1)); h, w = a.shape[:2]; k = 4; b = cv2.resize(b, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA); b = cv2.GaussianBlur(b, (0, 0), s / k); return cv2.resize(b, (w * 3, h * 3))[h:2 * h, w:2 * w]
for src, name, chroma, even in (('leafy_grass', 'grass', .75, 90), ('rocky_trail', 'soil', .8, 160), ('stone_wall', 'wall', 1, 300)):
    a = lin(cv2.imread(f'{SRC}/{src}.jpg')[..., ::-1].astype(np.float32) / 255).astype(np.float32); a = a / wrapblur(a, even); g = a.mean(2, keepdims=True); a = g + (a - g) * chroma; a /= a.mean((0, 1))
    c = (np.sqrt(a.clip(0, 4) / 4) * 255 + .5).astype(np.uint8); Image.fromarray(c).save(f'{OUT}/ground-{name}.webp', quality=84, method=6); Image.fromarray(cv2.resize(c, (512, 512), interpolation=cv2.INTER_AREA)).save(f'{OUT}/ground-{name}-low.webp', quality=80, method=6)
    n = cv2.imread(f'{SRC}/{src}_nor_gl.jpg')[..., ::-1]; h = cv2.imread(f'{SRC}/{src}_disp.jpg').mean(2); h = (h - h.mean()) / (h.std() * 5) + .5
    Image.fromarray(np.dstack([n[..., 0], n[..., 1], (h.clip(0, 1) * 255).astype(np.uint8)])).save(f'{OUT}/ground-{name}-n.webp', quality=86, method=6)
    print(name, 'average', (lin(cv2.imread(f'{SRC}/{src}.jpg')[..., ::-1] / 255.).mean((0, 1))).round(3))
