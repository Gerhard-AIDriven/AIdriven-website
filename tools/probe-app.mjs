import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] || 'https://diligence.aidriven.biz/frontend/terrain_3d.html';

// Reuse the saved login session (tools/auth.json) when present, so rid-gated
// pages are probed as the logged-in user instead of the logged-out redirect.
const authFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'auth.json');
const authState = fs.existsSync(authFile) ? authFile : undefined;
if (authState) console.log('[session] using tools/auth.json');

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1280, height: 720 },
  ...(authState ? { storageState: authState } : {}),
});
page.on('pageerror', (err) => console.log('[pageerror]', String(err).slice(0, 200)));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('[console.error]', msg.text().slice(0, 200));
});

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);

const info = await page.evaluate(() => {
  const win = window;
  const interesting = Object.keys(win).filter((k) =>
    /viewer|cesium|globe|scene|map|libre|leaflet|deck|three|terra|resium/i.test(k)
  );
  const canvases = Array.from(document.querySelectorAll('canvas')).map((c) => ({
    w: c.width,
    h: c.height,
    cssW: c.clientWidth,
    cssH: c.clientHeight,
  }));
  const overlays = Array.from(document.body.querySelectorAll('*'))
    .filter((el) => {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
      const r = el.getBoundingClientRect();
      return r.width >= 20 && r.height >= 10 && r.top < 140 && r.left < 320 && r.width < 600;
    })
    .slice(0, 20)
    .map((el) => ({
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      cls: typeof el.className === 'string' ? el.className.slice(0, 80) : null,
      w: el.offsetWidth,
      h: el.offsetHeight,
    }));
  return {
    url: location.href,
    title: document.title,
    h1: (document.querySelector('h1') || {}).textContent || null,
    viewerType: typeof win.viewer,
    cesiumType: typeof win.Cesium,
    cesiumVersion: win.Cesium ? win.Cesium.VERSION || null : null,
    hasCamera: !!(win.viewer && win.viewer.camera),
    requestRenderMode: !!(win.viewer && win.viewer.scene && win.viewer.scene.requestRenderMode),
    interestingGlobals: interesting.slice(0, 40),
    canvases,
    overlays,
    iframes: document.querySelectorAll('iframe').length,
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
