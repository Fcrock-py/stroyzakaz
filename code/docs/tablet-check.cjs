const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'),
  assert = require('node:assert/strict'),
  { join } = require('node:path'),
  { mkdirSync, writeFileSync } = require('node:fs');
(async () => {
  const base = process.env.STROY_QA_URL;
  if (!base) throw Error('Set STROY_QA_URL to isolated test app');
  const b = await chromium.launch({ headless: true }),
    p = await b.newPage({ viewport: { width: 834, height: 1194 } }),
    errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.goto(base + '/login');
    await p.getByRole('button', { name: 'Руководитель', exact: true }).click();
    await p.getByRole('button', { name: 'Войти', exact: true }).click();
    await p.locator('.orders-table tbody tr').first().waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 834);
    assert.equal(
      await p
        .locator('.filter-fields')
        .evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length),
      3,
    );
    assert.equal(
      await p
        .locator('.kpis')
        .evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length),
      4,
    );
    assert.equal(await p.locator('#nav').isVisible(), true);
    assert.equal(await p.locator('.orders-table th[scope="col"]').count(), 6);
    const results = join(__dirname, 'results');
    mkdirSync(results, { recursive: true });
    await p.screenshot({ path: join(results, 'tablet-834.png') });
    await p.getByRole('button', { name: 'Просроченные', exact: true }).click();
    await p.waitForFunction(() => !document.querySelector('#main').hasAttribute('aria-busy'));
    assert.equal(new URL(p.url()).searchParams.get('due'), 'overdue');
    assert.deepEqual(errors, []);
    const result = {
      passed: true,
      base,
      browser: await b.version(),
      viewport: { width: 834, height: 1194 },
      checks: [
        'Horizontal navigation retained',
        'Four metrics in one strip',
        '3-column filter grid matches tablet mockup',
        'Six registry columns with named headings',
        'No horizontal overflow',
        'Server deadline quick filter works',
      ],
      screenshot: 'tablet-834.png',
      errors,
    };
    writeFileSync(join(results, 'tablet-check.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
