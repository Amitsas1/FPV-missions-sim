// Run after npm run build with Playwright installed. No external services.
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { preview } from 'vite';
import { mkdir } from 'node:fs/promises';

await mkdir('captures', { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: true } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error); });
  page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 500)); });
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  const target = process.argv[2];
  if (target === 'offline') {
    page.on('request', req => { if (/^https?:/.test(req.url())) errors.push('External resource ' + req.url()); });
    await page.goto(pathToFileURL('dist/FPV-Market.html').href + '?webgl=1&view=pickup&stats&quality=ultra');
    await page.locator('body > output').filter({ hasText: /frames/ }).waitFor({ timeout: 360000 });
    console.log('Offline render', await page.locator('body > output').textContent());
    await page.keyboard.press('h');
    const shot = await page.screenshot({ path: 'captures/ultra.jpg', quality: 90 });
    console.log('::group::Standalone Ultra JPEG');
    for (const chunk of shot.toString('base64').match(/.{1,6000}/g)) console.log('frame-offline ' + chunk);
    console.log('::endgroup::');
    await page.keyboard.press('Enter');
    await page.getByText(/Enter to arm/i).first().waitFor({ timeout: 120000 });
    console.log('Offline flight ready');
  }
  for (const view of ['overview', 'market', 'homes', 'fields', 'shops', 'yards', 'parked']) {
    if (target && target !== view && !(target === 'homes' && view === 'yards') && !(target === 'market' && view === 'parked')) continue;
    await page.goto('http://127.0.0.1:4173/?webgl=1&stats&view=' + view);
    await page.locator('body > output').filter({ hasText: /\b[1-6]\d frames/ }).waitFor({ timeout: 220000 });
    console.log(await page.locator('body > output').textContent());
    await page.keyboard.press('h');
    const still = await page.screenshot({ path: 'captures/' + view + '.jpg', quality: 90 });
    // The read-only review client can read job logs but cannot unpack artifact archives.
    console.log('::group::Review JPEG ' + view);
    for (const chunk of still.toString('base64').match(/.{1,6000}/g)) console.log('frame-' + view + ' ' + chunk);
    console.log('::endgroup::');
  }
  if (!target || target === 'flight') {
  await page.goto('http://127.0.0.1:4173/?debug=0&webgl=1');
  await page.getByText(/Enter to arm/i).first().waitFor({ timeout: 120000 });
  await page.keyboard.press('h');
  await page.keyboard.press('Enter');
  await page.getByText(/Enter to arm/i).first().waitFor({ state: 'hidden' });
  await page.keyboard.down('w');
  await page.locator('.osd-tl').filter({ hasText: /ALT\s*(?:[1-9]\d+)\./i }).waitFor({ timeout: 180000 });
  await page.keyboard.up('w');
  const flight = await page.screenshot({ path: 'captures/flight.jpg', quality: 90 });
  console.log('::group::Flight JPEG');
  for (const chunk of flight.toString('base64').match(/.{1,6000}/g)) console.log('frame-flight ' + chunk);
  console.log('::endgroup::');
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser.close();
  server.httpServer.close();
}
