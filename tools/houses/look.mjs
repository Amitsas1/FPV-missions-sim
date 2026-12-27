// Pictures of pieces of furniture, in the light of a room:
//   node tools/houses/look.mjs <out.png> <file>/<piece>:<w>x<d>x<h>[:kind[:up]] ...
// Each gets three pictures: from standing height, near, and from the side. `up`: how high it hangs.
//   --eye x,z,y --at x,z,y [--fov 40]   one picture from there instead (metres, from the piece's back left corner on the floor)
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const { chromium } = createRequire('/')('playwright');
const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(`--${n}`);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const [eye, at, fov, size] = [flag('eye'), flag('at'), flag('fov'), flag('size') ?? '620x500'];
const [out, ...list] = args;
const [W, H] = size.split('x').map(Number);
// (its own server, so nobody else's edits reload the page half-way)
const vite = await createServer({ server: { port: 5300 + (process.pid % 400), hmr: false, watch: null }, logLevel: 'error' });
await vite.listen();
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H } });
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|WebGPU|powerPreference/i.test(m.text()) && console.log('  page:', m.text().slice(0, 300)));
p.on('pageerror', (e) => console.log('  page error:', e.message));
await p.goto(`${vite.resolvedUrls.local[0]}tools/houses/look.html`);
await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 });
const dir = mkdtempSync(`${tmpdir()}/look-`);
const pics = [];
for (const [i, q] of list.entries()) {
  const [name, box, kind = '0', up = '0'] = q.split(':');
  const [file, piece] = name.split('/');
  const [w, d, h] = box.split('x').map(Number);
  const r = Math.max(w, h * 1.15, d) * 1.0 + 0.55;
  const mid = [w / 2, d / 2, h * 0.48];
  const views = eye
    ? [{ eye: eye.split(',').map(Number), at: at.split(',').map(Number), fov: fov ? +fov : 40 }]
    : [
        { eye: [w / 2 - r * 0.62, d + r * 1.05, Math.max(1.35, h * 0.9)], at: mid },
        { eye: [w / 2 + r * 0.2, d + Math.max(0.55, r * 0.42), h * 0.75 + 0.25], at: [w / 2 + r * 0.05, d * 0.6, h * 0.6], fov: 48 },
        { eye: [w / 2 + r * 1.02, d / 2 + r * 0.62, h * 0.5 + 0.55], at: mid },
      ];
  try {
    const got = await p.evaluate(([...a]) => window.look(...a), [file, piece, [w, d, h], +kind, views, W, H, +up]);
    console.log(`${name} ${box}: ${got.triangles} triangles, ${got.spots} light spots, ${got.charts} charts, solid ${JSON.stringify(got.solids).slice(0, 260)}${got.out.length ? `  STICKS OUT ${got.out.join('; ')}` : ''}`);
    got.pictures.forEach((s, k) => {
      const f = `${dir}/${i}-${k}.png`;
      writeFileSync(f, Buffer.from(s.split(',')[1], 'base64'));
      pics.push(f);
    });
  } catch (e) {
    console.log(`${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`);
  }
}
await b.close();
await vite.close();
if (pics.length) execFileSync('montage', [...pics, '-tile', `${eye ? Math.min(3, pics.length) : 3}x`, '-geometry', '+3+3', out]);
rmSync(dir, { recursive: true });
