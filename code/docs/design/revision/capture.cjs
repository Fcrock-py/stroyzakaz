const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const screens = [
  ['orders', '01-orders', 1440, 960],
  ['card', '02-order-detail', 1440, 960],
  ['login', '03-login', 1440, 960],
  ['stages', '04-stage-mobile', 390, 844],
];

async function capture() {
  const browser = await chromium.launch();
  try {
    for (const [section, file, width, height] of screens) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.goto(pathToFileURL(join(__dirname, 'index.html')).href + '#' + section);
      await page.locator('#' + section + ' h1').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.screenshot({ path: join(__dirname, file + '.png') });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1; });
