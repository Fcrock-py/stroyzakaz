const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function check() {
  const { makeServer } = await import('../server.mjs');
  const server = makeServer(':memory:');
  let browser;
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const ready = () => page.locator('#main[aria-busy="true"]').waitFor({ state: 'hidden' });

    await page.goto(base + '/stage-deadlines?due=week');
    await page.getByRole('button', { name: 'Диспетчер', exact: true }).click();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.waitForURL('**/stage-deadlines?due=week');
    await page.getByRole('heading', { name: 'Сроки этапов', exact: true }).waitFor();
    await page.goto(base + '/orders?sort=updated');
    const own = page.getByRole('button', { name: 'Мои заказы', exact: true });
    await own.click();
    await page.waitForURL(/assignee=/);
    await ready();
    const { user } = await (await page.request.get(base + '/api/session')).json();
    const filtered = new URL(page.url()).searchParams;
    assert.equal(filtered.get('assignee'), String(user.id));
    assert.equal(filtered.get('page'), '1');
    assert.equal(filtered.get('sort'), 'updated');
    assert.equal(await own.evaluate((button) => button === document.activeElement), true);
    const assignees = await page.locator('.orders-table tbody td:nth-child(6)').allTextContents();
    assert.ok(assignees.length > 0);
    assert.ok(assignees.every((text) => text.includes(user.name)));
    await page.reload();
    await own.waitFor();
    assert.equal(await own.getAttribute('aria-pressed'), 'true');
    await own.click();
    await ready();
    assert.equal(new URL(page.url()).searchParams.has('assignee'), false);

    await page
      .getByRole('navigation', { name: 'Разделы', exact: true })
      .getByRole('link', { name: 'Этапы', exact: true })
      .click();
    await page.getByRole('heading', { name: 'Сроки этапов', exact: true }).waitFor();
    const first = page.locator('.stage-due-list li a').first();
    await first.waitFor();
    assert.ok(await page.locator('.agenda-day h2 time[datetime]').count() > 0);
    const href = await first.getAttribute('href');
    await first.click();
    await ready();
    const detailUrl = new URL(page.url());
    assert.equal(detailUrl.pathname + detailUrl.hash, href);
    assert.equal(
      await page.locator(detailUrl.hash).evaluate((stage) => stage === document.activeElement),
      true,
    );
    assert.equal(
      await page.locator(detailUrl.hash).evaluate((stage) => getComputedStyle(stage).backgroundColor),
      'rgb(228, 238, 251)',
    );
    const historyPanel = page.locator('details.history-panel');
    assert.equal(await historyPanel.evaluate((details) => details.open), true);
    await page.getByRole('link', { name: '← Вернуться к списку', exact: true }).click();
    await page.waitForURL('**/stage-deadlines*');
    const week = page.getByRole('button', { name: 'Ближайшие 7 дней', exact: true });
    await week.click();
    await page.waitForURL('**/stage-deadlines?due=week');
    await ready();
    assert.equal(await week.evaluate((button) => button === document.activeElement), true);
    await page.reload();
    await week.waitFor();
    assert.equal(await week.getAttribute('aria-pressed'), 'true');

    for (const width of [360, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const bounds = await week.boundingBox();
      assert.ok(bounds && bounds.height >= 44);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + detailUrl.pathname);
    await historyPanel.waitFor();
    assert.equal(await historyPanel.evaluate((details) => details.open), false);
    await historyPanel.locator('summary').press('Enter');
    assert.equal(await historyPanel.evaluate((details) => details.open), true);
    assert.deepEqual(errors, []);
    console.log('Мои заказы, группы сроков, история и четыре ширины экрана проверены.');
  } finally {
    await browser?.close();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
