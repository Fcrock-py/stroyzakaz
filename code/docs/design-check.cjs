const assert = require('node:assert/strict');
const { writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function check() {
  const { makeServer } = await import('../server.mjs');
  const server = process.env.STROY_QA_URL ? null : makeServer(':memory:');
  let browser;
  try {
    if (server) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = process.env.STROY_QA_URL || 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const errors = [];
    const checks = [];
    const mobile = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const ready = () => page.locator('#main[aria-busy="true"]').waitFor({ state: 'hidden' });
    const dialog = page.locator('.registry-dialog');
    const trigger = page.getByRole('button', { name: 'Фильтры', exact: true });
    const open = async () => {
      await trigger.press('Enter');
      await dialog.waitFor();
    };
    const close = async () => {
      await dialog.waitFor({ state: 'hidden' });
      await ready();
      assert.equal(await trigger.evaluate((button) => button === document.activeElement), true);
    };
    const tableOrder = page.locator('.orders-table tbody tr');
    const card = page.locator('.order-cards .order-card');

    await page.goto(base + '/login');
    await page.getByRole('button', { name: 'Диспетчер', exact: true }).click();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await tableOrder.first().waitFor();
    const overdue = page.getByRole('button', { name: 'Просроченные', exact: true });
    await overdue.click();
    await ready();
    assert.equal(new URL(page.url()).searchParams.get('due'), 'overdue');
    const due = await tableOrder.locator('td:nth-child(4)').allTextContents();
    assert.ok(due.length && due.every((text) => text.includes('Просрочен')));
    await page.reload();
    await overdue.waitFor();
    assert.equal(await overdue.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Все сроки', exact: true }).click();
    await ready();
    assert.equal(new URL(page.url()).searchParams.has('due'), false);
    checks.push('Overdue quick filter applies on the server, persists after reload, and can be cleared.');

    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base + '/orders?page=1');
      await card.nth(1).waitFor();
      assert.equal(await tableOrder.first().isVisible(), false);
      assert.equal(await page.getByRole('link', { name: /Новый заказ/ }).count(), 1);
      assert.equal(await page.getByLabel('Поиск', { exact: true }).isVisible(), true);
      assert.equal(await page.getByRole('button', { name: 'Найти', exact: true }).isVisible(), true);
      const bounds = await page.evaluate(() => {
        const [first, second] = document.querySelectorAll('.order-cards .order-card');
        return {
          viewport: document.documentElement.scrollWidth,
          firstBottom: first.getBoundingClientRect().bottom,
          secondTop: second.getBoundingClientRect().top,
          navTop: document.querySelector('#mobile-nav').getBoundingClientRect().top,
        };
      });
      assert.equal(bounds.viewport, width);
      assert.ok(bounds.firstBottom <= bounds.navTop, JSON.stringify({ width, ...bounds }));
      assert.ok(bounds.secondTop < bounds.navTop, JSON.stringify({ width, ...bounds }));
      mobile.push({ width, ...bounds });

      const priority = dialog.getByLabel('Приоритет', { exact: true });
      await open();
      await priority.selectOption('high');
      await page.keyboard.press('Escape');
      await close();
      assert.equal(new URL(page.url()).searchParams.has('priority'), false);
      await open();
      assert.equal(await priority.inputValue(), '');
      await priority.selectOption('high');
      await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
      await close();
      assert.equal(new URL(page.url()).searchParams.get('priority'), 'high');
      await page.reload();
      await trigger.waitFor();
      await open();
      assert.equal(await priority.inputValue(), 'high');
      await dialog.getByRole('button', { name: 'Сбросить', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      await ready();
      assert.equal(new URL(page.url()).searchParams.has('priority'), false);

      await page.setViewportSize({ width: 1024, height: 1000 });
      await tableOrder.first().waitFor();
      assert.equal(await card.first().isVisible(), false);
      await open();
      assert.equal(await priority.isVisible(), true);
      await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await close();
    }
    checks.push('360/390: separate cards, first full card and second card visible, one create action, and a compact search strip.');
    checks.push('Keyboard opens the filter dialog; Escape discards changes, apply returns focus, reload keeps filters, and reset clears them.');

    await page.goto(base + '/orders/new');
    await page.getByLabel('Название работ *', { exact: true }).waitFor();
    assert.equal(await page.locator('form.editor fieldset').count(), 3);
    assert.deepEqual(await page.locator('form.editor legend').allTextContents(), [
      '01 · Объект', '02 · План и ответственность', '03 · Этапы и основание',
    ]);
    await page.getByRole('button', { name: 'Создать заказ', exact: true }).click();
    await page.getByText('Проверьте выделенные поля.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'title');
    checks.push('Three semantic editor fieldsets; invalid submit focuses the first required field.');
    assert.deepEqual(errors, []);
    const result = {
      passed: true,
      browser: await browser.version(),
      base,
      checks,
      mobile,
      errors,
      productionDatabaseTouched: false,
    };
    const results = join(__dirname, 'results');
    mkdirSync(results, { recursive: true });
    writeFileSync(join(results, 'design-check.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await browser?.close();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
