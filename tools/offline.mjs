// npm install --prefix tools --no-save --package-lock=false esbuild@0.21.5
// node tools/offline.mjs  (run from repository root)
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';

const options = {
  bundle: true, write: false, minify: true, target: 'es2022', format: 'iife',
  legalComments: 'inline', define: { 'import.meta.env.BASE_URL': '"./"', 'import.meta.url': 'location.href' }
};
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const worker = (await build({ ...options, entryPoints: ['src/render/terrainWorker.ts'] })).outputFiles[0].text;
const mime = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const data = {};
const credits = [read(new URL('../LICENSE', import.meta.resolve('three')))];
for (const dir of ['models', 'textures', 'village', 'missions']) {
  for (const file of readdirSync('public/' + dir).sort()) {
    const key = dir + '/' + file;
    const type = mime[extname(file)];
    if (file === 'CREDITS.md') credits.push(read('public/' + key));
    if (type) data[key] = 'data:' + type + ';base64,' + readFileSync('public/' + key).toString('base64');
  }
}

const result = await build({
  ...options,
  stdin: {
    contents: `
      import { DefaultLoadingManager } from 'three/webgpu';
      import { run } from './src/main';
      const assets = ${JSON.stringify(data)};
      function localURL(path) {
        return assets[new URL(path, 'https://offline.local/').pathname.slice(1)] || path;
      }
      DefaultLoadingManager.setURLModifier(localURL);
      window.localURL = localURL;
      window.terrainURL = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' }));
      run();
    `, resolveDir: process.cwd()
  },
  plugins: [{
    name: 'inline-resources',
    setup(builder) {
      builder.onLoad({ filter: /[\\/](main|terrainView|raceMode|huntMode|tagMode)\.ts$/ }, ({ path }) => {
        const contents = read(path)
          .replace('start().catch', 'export const run = () => start().catch')
          .replace("new URL('./terrainWorker.ts', import.meta.url)", 'window.terrainURL')
          .replace(/fetch\(([^)]+)\)/g, 'fetch(window.localURL($1))');
        return { contents, loader: 'ts' };
      });
    }
  }]
});
const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = read('index.html')
  .replace(/<link [^>]+>/g, '')
  .replace('</head>', () => '<style>' + read('src/style.css') + '</style></head>')
  .replace(/<script.*?<\/script>/, () => '<script>' + js + '</script>')
  .replace('</body>', () => '<template id="credits">' + credits.join('\n').replaceAll('&','&amp;').replaceAll('<','&lt;') + '</template></body>');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/FPV-Market.html', html);
for (const [label, part] of Object.entries({ html, js, worker, credits: credits.join('\n'), data: JSON.stringify(data) })) {
  console.log('Build fingerprint', label, part.length, createHash('sha256').update(part).digest('hex'));
}
console.log('Standalone village with', Object.keys(data).length, 'embedded resources');
