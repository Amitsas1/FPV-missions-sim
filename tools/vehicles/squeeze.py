"""Makes a models file small before it is zipped, without losing anything: corners in the order the triangles first use
them, each number stored as its step from the one before, high and low bytes apart. readModels (src/render/models.ts) undoes it.
Used by `build.py pack`."""
import json
import struct
import zlib

import numpy as np


def steps(a):
    return np.diff(a, axis=0, prepend=0)


def planes(a):
    return (a >> 8).astype(np.uint8).T.tobytes() + (a & 255).astype(np.uint8).T.tobytes()


def signless(a):
    """Small steps up or down as small whole numbers: 0, -1, 1, -2, 2..."""
    a = ((a + 32768) & 65535) - 32768
    return ((a << 1) ^ (a >> 15)) & 65535


def squeeze(raw):
    size = struct.unpack('<I', raw[:4])[0]
    head = json.loads(raw[4 : 4 + size])
    start, body = 4 + size, b''
    for e in head['shapes']:
        n, corners = e['count'], e['triangles'] * 3
        read = lambda at, kind, k: np.frombuffer(raw, kind, n * k, start + at).reshape(n, k).astype(np.int32)
        index = np.frombuffer(raw, np.uint32 if e['wide'] else np.uint16, corners, start + e['corners']).astype(np.int64)
        order = index[np.sort(np.unique(index, return_index=True)[1])]
        new = np.full(n, -1)
        new[order] = np.arange(len(order))
        index = new[index]
        # a corner is written as how far back it is from the next new one (0: it is the new one)
        fresh = np.maximum.accumulate(np.concatenate([[-1], index[:-1]])) + 1
        assert (fresh - index).max() < 65536
        body_at = len(body)
        body += planes(signless(steps(read(e['place'], np.uint16, 3)[order])))
        body += (steps(read(e['way'], np.int8, 2)[order]) & 255).astype(np.uint8).T.tobytes()
        body += (steps(read(e['side'], np.uint8, 4)[order]) & 255).astype(np.uint8).T.tobytes()
        body += planes(signless(steps(read(e['picture'], np.uint16, 2)[order])))
        body += planes((fresh - index)[None].T)
        for k in ('place', 'way', 'side', 'picture', 'corners', 'wide'):
            del e[k]
        e['data'], e['count'] = body_at, len(order)
    text = json.dumps(head, separators=(',', ':')).encode()
    return zlib.compress(struct.pack('<I', len(text)) + text + body, 9)
