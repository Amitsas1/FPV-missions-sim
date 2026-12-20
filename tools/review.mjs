// Run after npm run build with Playwright installed. No external services.
import { chromium } from 'playwright';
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
  for (const view of ['overview', 'market', 'homes', 'fields']) {
    await page.goto('http://127.0.0.1:4173/?webgl=1&stats&view=' + view);
    await page.locator('output').filter({ hasText: '60 frames' }).waitFor({ timeout: 180000 });
    console.log(await page.locator('output').textContent());
    await page.keyboard.press('h');
    const still = await page.screenshot({ path: 'captures/' + view + '.jpg', quality: 90 });
    // The read-only review client can read job logs but cannot unpack artifact archives.
    console.log('::group::Review JPEG ' + view);
    for (const chunk of still.toString('base64').match(/.{1,6000}/g)) console.log('frame-' + view + ' ' + chunk);
    console.log('::endgroup::');
  }
  await page.goto('http://127.0.0.1:4173/?debug=0&webgl=1');
  await page.getByText(/Enter to arm/i).first().waitFor({ timeout: 60000 });
  await page.keyboard.press('h');
  await page.keyboard.press('Enter');
  await page.getByText(/Enter to arm/i).first().waitFor({ state: 'hidden' });
  await page.screenshot({ path: 'captures/launch.jpg', quality: 92 });
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser.close();
  server.httpServer.close();
}
