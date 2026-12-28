import { chromium } from 'playwright';

const url =
  process.argv[2] ||
  'https://diligence.aidriven.biz/frontend/terrain_3d.html?rid=NZ-176.919949--39.482712';

console.log('[login] opening a visible browser - log in with your beta credentials.');
console.log('[login] once signed in, the session is saved to tools/auth.json and the browser closes.');
console.log('[login] there is no timeout - take as long as you need.');

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

const signedIn = () =>
  page.evaluate(
    () =>
      !location.pathname.includes('customer_management') &&
      !document.title.includes('User Management')
  );

// Wait indefinitely. Require the signed-in page twice, 3 s apart, so the
// initial client-side redirect to the login screen cannot race us.
let waited = 0;
for (;;) {
  if ((await signedIn()) && (await page.waitForTimeout(3000).then(signedIn))) break;
  await page.waitForTimeout(3000);
  waited += 6;
  if (waited % 30 === 0) console.log('[login] still waiting for you to sign in...');
}

await page.waitForTimeout(4000); // let the post-login app settle
await context.storageState({ path: 'tools/auth.json' });
console.log('[login] session saved to tools/auth.json - do not commit that file.');
await browser.close();
