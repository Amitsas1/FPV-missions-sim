"""Makes the cloth of awnings and table covers (needs numpy, Pillow, OpenCV): a
coarse weave, soft creases and a few water stains. Grey: the game adds the colour.

  python3 make-canvas.py <public/textures>
"""
import sys
import cv2
import numpy as np
from PIL import Image

OUT, N = sys.argv[1], 1024
rng = np.random.default_rng(5)

def noise(sx, sy, power=1.0):
    """Smooth noise that repeats at the edges, about sx by sy pixels per blob."""
    f = np.fft.fft2(rng.normal(size=(N, N)))
    y, x = np.meshgrid(np.fft.fftfreq(N), np.fft.fftfreq(N), indexing='ij')
    a = np.real(np.fft.ifft2(f * np.exp(-2 * np.pi ** 2 * ((x * sx) ** 2 + (y * sy) ** 2))))
    return a / a.std()

y, x = np.mgrid[0:N, 0:N]
thread = 2 * np.pi * 128 / N
over = np.where(((x * 128 // N) + (y * 128 // N)) % 2 == 0, np.abs(np.sin(thread * x / 2)), np.abs(np.sin(thread * y / 2)))
threads = noise(1.2, 60) * .5 + noise(60, 1.2) * .5
creases = noise(14, 90) * .6 + noise(70, 12) * .4 + noise(40, 40)
stains = np.clip(noise(70, 70) - .6, 0, None)
rings = np.exp(-((noise(60, 60) - 1.1) / .05) ** 2)
tone = 1 + (over - .64) * .16 + threads * .035 + creases * .035 - stains * .10 - rings * .05
c = (tone / tone.mean() * float(sys.argv[2]) if len(sys.argv) > 2 else tone * 186).clip(0, 255).astype(np.uint8)
Image.fromarray(c).convert('RGB').save(f'{OUT}/canvas.webp', quality=84, method=6)
Image.fromarray(cv2.resize(c, (512, 512), interpolation=cv2.INTER_AREA)).convert('RGB').save(f'{OUT}/canvas-512.webp', quality=80, method=6)
h = over * .5 + threads * .25 + creases * 3.2
gx = np.roll(h, 1, 1) - np.roll(h, -1, 1)
gy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
n = np.dstack([gx * .55, gy * .55, np.ones_like(h)])
n /= np.linalg.norm(n, axis=2, keepdims=True)
Image.fromarray(((n * .5 + .5) * 255 + .5).astype(np.uint8)).save(f'{OUT}/canvas-n.webp', quality=80, method=6)
