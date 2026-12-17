"""
Makes the patterned floor-tile texture (public/textures/tiles*.webp):
old Lebanese cement tiles, 20 cm square, each with quarter medallions in
its corners (four tiles together make a full one), a small flower in the
middle and a thin border, slightly worn and uneven. 4 x 4 tiles = 0.8 m.

Like the other textures, the colour is stored as half its linear value
(the material doubles it), so it is multiplied by a near-white vertex colour.

Run: python3 tools/make-tiles.py public/textures
"""
import sys

import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/textures'
N = 1024  # pixels for 4 x 4 tiles
TILES = 4
rng = np.random.default_rng(7)


def hex_rgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], dtype=np.float64) / 255


CREAM = hex_rgb(0xE6DCC5)
RED = hex_rgb(0xA4452F)
DARK = hex_rgb(0x2E3940)
BLUE = hex_rgb(0x4E6F82)
OCHRE = hex_rgb(0xC38A3C)
GROUT = hex_rgb(0x8C8274)

px = (np.arange(N) + 0.5) / N * TILES
X, Y = np.meshgrid(px, px)
tx = np.floor(X).astype(int)
ty = np.floor(Y).astype(int)
x = X - tx - 0.5  # -0.5 .. 0.5 inside each tile
y = Y - ty - 0.5

img = np.tile(CREAM, (N, N, 1))
height = np.ones((N, N))


def paint(mask, colour):
    img[mask] = colour


# corner medallions: an eight-pointed star in a ring, dark centre
cx = 0.5 - np.abs(x)
cy = 0.5 - np.abs(y)
dc = np.hypot(cx, cy)
ang = np.arctan2(cy, cx)
star = 0.2 + 0.07 * np.abs(np.cos(4 * ang))
paint((dc > 0.3) & (dc < 0.335), BLUE)
paint(dc < star, RED)
paint(dc < 0.1, DARK)
paint((dc > 0.045) & (dc < 0.06), CREAM)

# leaves across the middle of each edge (two tiles make one)
for ex, ey in ((np.abs(x), 0.5 - np.abs(y)), (np.abs(y), 0.5 - np.abs(x))):
    leaf = (ex / 0.15) ** 2 + (ey / 0.075) ** 2 < 1
    paint(leaf & (dc > 0.34), BLUE)

# the flower in the middle: a diamond with four petals and a dark heart
d1 = np.abs(x) + np.abs(y)
petal = np.minimum((np.abs(x) / 0.05) ** 2 + (np.abs(y) / 0.14) ** 2, (np.abs(x) / 0.14) ** 2 + (np.abs(y) / 0.05) ** 2) < 1
paint(petal, OCHRE)
paint(d1 < 0.06, DARK)
# a thin square line round the flower
sq = np.maximum(np.abs(x), np.abs(y))
paint((sq > 0.2) & (sq < 0.212) & (dc > 0.36), DARK)

# grout lines between the tiles, a little lower
edge = 0.5 - np.maximum(np.abs(x), np.abs(y))
grout = edge < 0.006
paint(grout, GROUT)
height[grout] = 0.0
height[(edge >= 0.006) & (edge < 0.012)] = 0.6

# wear: each tile a little lighter or darker, fine mottling, worn patches
tile_shade = rng.uniform(0.93, 1.05, size=(TILES, TILES))
img *= tile_shade[ty % TILES, tx % TILES][..., None]
fine = rng.normal(0, 1, size=(N // 4, N // 4))
fine = np.kron(fine, np.ones((4, 4)))
img *= (1 + 0.025 * fine)[..., None]
blot = rng.normal(0, 1, size=(16, 16))
blot = np.array(Image.fromarray(((blot - blot.min()) / np.ptp(blot) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC)) / 255
img = img * (0.94 + 0.1 * blot[..., None])
img = np.clip(img, 0, 1)

# stored as half the linear colour (see the file comment)
lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
out = np.clip(np.round(lin / 2 * 255), 0, 255).astype(np.uint8)
im = Image.fromarray(out, 'RGB')
im.save(f'{OUT}/tiles.webp', quality=90)
im.resize((512, 512), Image.LANCZOS).save(f'{OUT}/tiles-512.webp', quality=90)

# bump map from the height: OpenGL convention, 512 px
h = np.array(Image.fromarray((height * 255).astype(np.uint8)).resize((512, 512), Image.BILINEAR), dtype=np.float64) / 255
gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 1.5
gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 1.5
n = np.dstack([-gx, gy, np.ones_like(h)])
n /= np.linalg.norm(n, axis=2, keepdims=True)
Image.fromarray(np.round((n * 0.5 + 0.5) * 255).astype(np.uint8), 'RGB').save(f'{OUT}/tiles-n.webp', quality=90)
print('tiles written to', OUT)
