"""Makes public/textures/wear.webp, the ageing of the village's plaster, one picture that tiles both ways:
red   dirty water run down from ledges (0 none, 1 a dark trail)
green where the plaster comes off: every value is equally common, so "over 0.9" is a tenth of a wall
blue  large faint blotches, equally common too

  python3 tools/make-wear.py public/textures
"""
import sys

import cv2
import numpy as np

N = 1024
rng = np.random.default_rng(7)


def cloud(power: float, low: float, high: float) -> np.ndarray:
    """Tiling noise with rough edges (between `low` and `high` waves across), as ranks from 0 to 1."""
    f = np.hypot(*np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N))
    a = np.where((f >= low) & (f <= high), np.maximum(f, 1) ** -power, 0)
    z = np.real(np.fft.ifft2(a * np.exp(2j * np.pi * rng.random((N, N)))))
    return (np.argsort(np.argsort(z.ravel())).reshape(N, N) + 0.5) / N**2


def trails() -> np.ndarray:
    """Runs of dirty water: each starts at a ledge or a crack, wanders a little and fades out."""
    out = np.zeros((N, N))
    for _ in range(420):
        x, y = rng.random() * N, int(rng.random() * N)
        long = int(60 + 420 * rng.random() ** 2)
        wide = 1.2 + 5 * rng.random() ** 2
        dark = 0.25 + 0.75 * rng.random()
        for i in range(long):
            x += rng.normal() * 0.12
            t = i / long
            row = (y + i) % N
            d = np.arange(-24, 25)
            drop = dark * min(1, i / 6) * (1 - t) ** 1.3 * np.exp(-((d + (int(x) - x)) ** 2) / (2 * (wide * (1 - 0.4 * t)) ** 2))
            cols = (int(x) + d) % N
            out[row, cols] = 1 - (1 - out[row, cols]) * (1 - drop)
    return out


wear = np.dstack([cloud(1.9, 1, 40), cloud(2.25, 2, 400), trails() * (0.55 + 0.45 * cloud(1.0, 4, 300))])  # blue, green, red
for name, size in (("wear", 1024), ("wear-512", 512)):
    small = cv2.resize((wear * 255).astype(np.uint8), (size, size), interpolation=cv2.INTER_AREA)
    cv2.imwrite(f"{sys.argv[1]}/{name}.webp", small, [cv2.IMWRITE_WEBP_QUALITY, 78])
