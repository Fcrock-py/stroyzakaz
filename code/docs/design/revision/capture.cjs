const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const screens = [
  ['orders', '01-orders', 1440, 960],
  ['card', '02-order-detail', 1440, 960],
  ['login', '03-login', 1440, 960],
  ['stages', '04-stage-mobile', 390, 844],
  ['orders', '05-orders-mobile', 390, 844],
  ['manager', '06-manager', 1440, 960],
  ['card', '07-card-mobile', 390, 844],
  ['orders', '08-filters-mobile', 390, 844, true],
];

async function capture() {
  const browser = await chromium.launch();
  try {
    for (const [section, file, width, height, revealFilters] of screens) {
      const page = await browser.newPage({ viewport: { width, height } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(pathToFileURL(join(__dirname, 'index.html')).href + '#' + section);
      await page.locator('#' + section + ' h1').waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      if (section === 'orders' && width <= 390) {
        const cards = page.locator('.order-card');
        const [first, second, date, title, navigation] = await Promise.all([
          cards.nth(0).boundingBox(),
          cards.nth(1).boundingBox(),
          cards.nth(0).locator('.card-date').boundingBox(),
          cards.nth(0).locator('.order-title').boundingBox(),
          page.locator('.bottom-nav').boundingBox(),
        ]);
        assert.ok(date.x + date.width <= title.x, 'Дата вынесена в левую колонку');
        assert.ok(first.y + first.height <= navigation.y, 'Первый заказ целиком над меню');
        assert.ok(second.y + second.height <= navigation.y, 'Второй заказ целиком над меню');
      }
      if (revealFilters) await page.locator('.filter-toggle summary').click();
      await page.screenshot({ path: join(__dirname, file + '.png') });
      assert.deepEqual(errors, [], 'Ошибки макета ' + section);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1; });
