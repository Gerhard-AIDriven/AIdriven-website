import { chromium } from 'playwright';

const url = process.argv[2] || 'https://diligence.aidriven.biz/frontend/index.html';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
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
    iframes: document.querySelectorAll('iframe').length,
  };
});

console.log(JSON.stringify(info, null, 2));
await browser.close();
