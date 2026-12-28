#!/usr/bin/env node
/**
 * hero-capture.mjs — generate the brochure-site hero assets from the
 * diligence product's live 3D view.
 *
 * Route B (headless browser automation): Playwright drives the deployed
 * frontend in headless Chromium, positions the camera, waits for the terrain
 * and imagery tiles, then screenshots. One run can produce:
 *
 *   1. assets/hero-background.png       — a single ultrawide still (~3:1)
 *   2. tools/frames/hero-frame-%04d.png — heading-stepped frames for the pan
 *                                         video (tools/make-hero-video.sh
 *                                         stitches them with ffmpeg)
 *
 * Default target: frontend/terrain_3d.html — the page that owns
 * window.viewer / the Cesium globe. The marketing index.html (or any page
 * without WebGL) must never be the capture target: rotating and
 * screenshotting it just yields identical frames of a static page.
 *
 * Engine-agnostic by design:
 *   - CesiumJS (window.viewer.camera): driven directly per heading.
 *   - Other engines: positioned only via ?lat&lon&height&pitch query params
 *     if the app supports them; tile waits degrade to a settle timeout.
 *
 * Run from the brochure-site repo root.
 *
 * Examples:
 *
 *   Hero still only (uses whatever view the app opens with):
 *     node tools/hero-capture.mjs
 *
 *   Hero still over an explicit location (e.g. Napier Bluff):
 *     node tools/hero-capture.mjs --lat=-39.505 --lon=176.913 --height=1200 --pitch=-25
 *
 *   Full-360 pan, 240 frames @ 1.5 deg = a seamless 10 s loop at 24 fps:
 *     node tools/hero-capture.mjs --no-still --headingSteps=240 --headingDelta=1.5
 */

import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    'url':          { type: 'string',  default: 'https://diligence.aidriven.biz/frontend/terrain_3d.html' },
    'lat':          { type: 'string',  default: '' },
    'lon':          { type: 'string',  default: '' },
    'height':       { type: 'string',  default: '1500' },
    'pitch':        { type: 'string',  default: '-30' },
    'heading':      { type: 'string',  default: '0' },
    'headingSteps': { type: 'string',  default: '1' },
    'headingDelta': { type: 'string',  default: '10' },
    'stillW':       { type: 'string',  default: '1600' },
    'stillH':       { type: 'string',  default: '520' },
    'frameW':       { type: 'string',  default: '1280' },
    'frameH':       { type: 'string',  default: '720' },
    'settleMs':     { type: 'string',  default: '6000' },
    'stillOut':     { type: 'string',  default: 'assets/hero-background.png' },
    'frameDir':     { type: 'string',  default: 'tools/frames' },
    'no-still':     { type: 'boolean', default: false },
    'no-frames':    { type: 'boolean', default: false },
    'hide':         { type: 'string',  default: '' },
  },
});

const int = (key) => Number(values[key]);

/** App URL, tacking on capture/camera hints for apps that support query params. */
function appUrl(hints = {}) {
  const base = new URL(values.url);
  const params = new URLSearchParams(base.search);
  for (const [key, value] of Object.entries(hints)) {
    if (value !== '' && value !== undefined) params.set(key, value);
  }
  params.set('capture', '1');
  base.search = params.toString();
  return base.toString();
}

/**
 * Drive the camera. CesiumJS first (window.viewer is the default name Cesium
 * apps expose); other engines are left alone here and rely on the
 * query-param path above or the app's initial view.
 */
async function setCamera(page, { lat, lon, height, pitch, heading }) {
  return page.evaluate(async ({ lat, lon, height, pitch, heading }) => {
    const rad = window.Cesium?.Math?.toRadians ?? ((d) => (d * Math.PI) / 180);
    const viewer = window.viewer;
    if (viewer?.camera && window.Cesium) {
      const destination =
        lat !== null && lon !== null
          ? Cesium.Cartesian3.fromDegrees(Number(lon), Number(lat), Number(height))
          : viewer.camera.position;
      viewer.camera.setView({
        destination,
        orientation: {
          heading: rad(Number(heading)),
          pitch: rad(Number(pitch)),
          roll: 0,
        },
      });
      return 'cesium';
    }
    return 'unknown-engine';
  }, { lat, lon, height, pitch, heading });
}

/**
 * Wait until the current view's tiles have loaded. CesiumJS exposes
 * scene.globe.tilesLoaded; for other engines we resolve immediately and the
 * caller leans on the settle timeout instead.
 */
async function waitForTiles(page, timeoutMs = 45000) {
  return page
    .waitForFunction(
      () => {
        const globe = window.viewer?.scene?.globe;
        return globe ? globe.tilesLoaded === true : false;
      },
      { timeout: timeoutMs }
    )
    .then(() => 'tiles-loaded')
    .catch(() => 'settle-timeout');
}

const stills = !values['no-still'];
const frames = !values['no-frames'];
const cam = {
  lat: values.lat === '' ? null : values.lat,
  lon: values.lon === '' ? null : values.lon,
  height: values.height,
  pitch: values.pitch,
  heading: values.heading,
};

if (!stills && !frames) {
  console.error('[hero] nothing to do: pass captures or drop --no-still / --no-frames');
  process.exit(2);
}

// Saved login session (tools/auth.json, written by tools/login-save.mjs) is
// used automatically when present so rid-gated reports render; ignored otherwise.
const authFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'auth.json');
const authState = await fs
  .access(authFile)
  .then(() => authFile)
  .catch(() => undefined);

const browser = await chromium.launch();
try {
  if (authState) console.log('[hero] using saved session from tools/auth.json');
  const page = await browser.newPage({
    viewport: { width: int('stillW'), height: int('stillH') },
    ...(authState ? { storageState: authState } : {}),
  });

  const hints =
    cam.lat !== null
      ? { lat: cam.lat, lon: cam.lon, height: cam.height, pitch: cam.pitch }
      : {};
  console.log(`[hero] loading ${appUrl(hints)}`);
  await page.goto(appUrl(hints), { waitUntil: 'domcontentloaded', timeout: 60000 });

  // Hide app UI (e.g. --hide=".menu-panel,.brand-bar") so captures are pure terrain imagery.
  if (values.hide) {
    await page.addStyleTag({ content: `${values.hide} { display: none !important; }` });
  }

  await page.waitForTimeout(int('settleMs'));

  // The app redirects unauthenticated visitors to customer_management.html.
  // Bail BEFORE any capture: a silent login-page screenshot already overwrote
  // the live hero poster once.
  if (page.url().includes('customer_management') || (await page.title()).includes('User Management')) {
    console.error('[hero] bounced to the login page - tools/auth.json missing or stale. Run: node tools/login-save.mjs "<terrain-url-with-rid>"');
    process.exit(3);
  }

  // ---- 1. Hero still (ultrawide, single render) ----------------------------
  if (stills) {
    await setCamera(page, cam);
    console.log(`[hero] still: ${await waitForTiles(page)}`);
    await page.waitForTimeout(1500); // let imagery polish settle
    await page.screenshot({ path: values.stillOut });
    console.log(`[hero] wrote ${values.stillOut}`);
  }

  // ---- 2. Heading-stepped frames for the pan video -------------------------
  if (frames) {
    await page.setViewportSize({ width: int('frameW'), height: int('frameH') });
    await fs.mkdir(values.frameDir, { recursive: true });
    const steps = int('headingSteps');
    for (let i = 0; i < steps; i++) {
      const heading = Number(cam.heading) + i * int('headingDelta');
      await setCamera(page, { ...cam, heading });
      const why = await waitForTiles(page, 30000);
      await page.waitForTimeout(750); // let imagery polish settle
      const file = path.join(values.frameDir, `hero-frame-${String(i).padStart(4, '0')}.png`);
      await page.screenshot({ path: file });
      if (i % 10 === 0) console.log(`[hero] frame ${i}: ${why}`);
    }
    console.log(`[hero] wrote ${steps} frames to ${values.frameDir}`);
  }
} finally {
  await browser.close();
}
