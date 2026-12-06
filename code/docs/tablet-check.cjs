const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'),
  assert = require('node:assert/strict'),
  { join } = require('node:path'),
  { mkdirSync, writeFileSync } = require('node:fs');
(async () => {
  const { makeServer } = await import('../server.mjs');
  const server = process.env.STROY_QA_URL ? null : makeServer(':memory:');
  let b;
  try {
    if (server) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = process.env.STROY_QA_URL || 'http://127.0.0.1:' + server.address().port;
    b = await chromium.launch({ headless: true });
    const p = await b.newPage({ viewport: { width: 834, height: 1194 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/login');
    await p.getByRole('button', { name: 'Руководитель', exact: true }).click();
    await p.getByRole('button', { name: 'Войти', exact: true }).click();
    await p.locator('.orders-table tbody tr').first().waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 834);
    assert.equal(await p.locator('#nav').isVisible(), true);
    assert.equal(await p.locator('.orders-table th[scope="col"]').count(), 6);
    const filters = p.getByRole('button', { name: 'Фильтры', exact: true });
    await filters.click();
    const dialog = p.locator('.registry-dialog');
    await dialog.waitFor();
    assert.equal(await dialog.locator('select:visible').count(), 6);
    const bounds = await dialog.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 834);
    await p.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await filters.evaluate((button) => button === document.activeElement), true);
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
        'Filter dialog fits, contains all fields, and restores focus on Escape',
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
    await b?.close();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
