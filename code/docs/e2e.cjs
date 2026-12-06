const assert = require('node:assert/strict'),
  { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs'),
  { join } = require('node:path'),
  { tmpdir } = require('node:os'),
  { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const { makeServer } = await import('../server.mjs'),
    temp = mkdtempSync(join(tmpdir(), 'stroyzakaz-e2e-')),
    server = process.env.STROY_E2E_URL ? null : makeServer(join(temp, 'qa.sqlite'));
  let browser, page;
  const checks = [],
    errors = [],
    measurements = [];
  try {
    if (server) await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = process.env.STROY_E2E_URL || 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.message));
    const ready = async () => {
      await page.getByRole('heading', { name: 'Реестр заказов', exact: true }).waitFor();
      await page.locator('.orders-table tbody tr:visible, .order-cards .order-card:visible').first().waitFor();
    };
    const settled = () =>
      page.waitForFunction(() => !document.querySelector('#main').hasAttribute('aria-busy'));
    const filterTrigger = page.getByRole('button', { name: 'Фильтры', exact: true });
    const registryDialog = page.locator('.registry-dialog');
    const openFilters = async () => {
      await filterTrigger.click();
      await registryDialog.waitFor();
      return registryDialog;
    };
    const nav = async (text) => {
      await page
        .getByRole('navigation', { name: 'Разделы', exact: true })
        .getByRole('link', { name: text, exact: true })
        .click();
      await settled();
    };
    const enter = async (role) => {
      await page.goto(base + '/login');
      await page.getByRole('button', { name: role, exact: true }).click();
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await ready();
    };
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Подтвердить', exact: true })
        .click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await settled();
    };
    const why = async (text) =>
      page.getByRole('dialog').getByLabel('Причина / запись *', { exact: true }).fill(text);
    await page.goto(base + '/login');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.getByText('Заполните логин и пароль.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Диспетчер', exact: true }).click();
    await page.getByRole('button', { name: 'Показать пароль', exact: true }).click();
    assert.equal(await page.getByLabel('Пароль', { exact: true }).getAttribute('type'), 'text');
    await page.getByRole('button', { name: 'Скрыть пароль', exact: true }).click();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await ready();
    assert.equal(
      await page
        .getByRole('navigation', { name: 'Разделы', exact: true })
        .getByRole('link', { name: 'Сводка', exact: true })
        .count(),
      0,
    );
    await page.getByRole('button', { name: 'Далее →', exact: true }).click();
    assert.equal(new URL(page.url()).searchParams.get('page'), '2');
    await page.getByRole('button', { name: '← Назад', exact: true }).click();
    await page.getByLabel('Поиск', { exact: true }).fill('ОТДЕЛКА');
    await page.getByLabel('Поиск', { exact: true }).press('Enter');
    await settled();
    assert.ok((await page.locator('.order-title').count()) > 0);
    assert.ok(
      (await page.locator('.order-title').allTextContents()).every((x) => x.includes('Отделка')),
    );
    await page.reload();
    await ready();
    assert.equal(await page.getByLabel('Поиск', { exact: true }).inputValue(), 'ОТДЕЛКА');
    const returnPath = new URL(page.url()).pathname + new URL(page.url()).search;
    await page.locator('.orders-table .order-title').first().click();
    await page.getByRole('heading', { name: 'Этапы работ', exact: true }).waitFor();
    await page.getByRole('link', { name: '← Вернуться к списку', exact: true }).click();
    await ready();
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, returnPath);
    await page.getByLabel('Поиск', { exact: true }).fill('Несуществующий объект');
    await page.getByRole('button', { name: 'Найти', exact: true }).click();
    await page.getByRole('heading', { name: 'Ничего не найдено', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click();
    await ready();
    const filters = await openFilters();
    await filters.getByLabel('Статус', { exact: true }).selectOption('new');
    await filters.getByLabel('Ответственный', { exact: true }).selectOption('1');
    await filters.getByLabel('Порядок', { exact: true }).selectOption('priority');
    await filters.getByLabel('На странице', { exact: true }).selectOption('20');
    await filters.getByRole('button', { name: 'Применить', exact: true }).click();
    await filters.waitFor({ state: 'hidden' });
    await settled();
    assert.equal(await filterTrigger.evaluate((button) => button === document.activeElement), true);
    assert.equal(new URL(page.url()).searchParams.get('assignee'), '1');
    assert.ok(
      (await page.locator('.orders-table td:nth-child(3)').allTextContents()).every(
        (x) => x === 'Новый',
      ),
    );
    await openFilters();
    await filters.getByRole('button', { name: 'Сбросить', exact: true }).click();
    await ready();
    checks.push(
      'Login validation/password, dispatcher role navigation; pagination, Unicode search/Enter, URL/reload, return context, empty/reset and combined filters.',
    );
    await page.getByRole('link', { name: '+ Новый заказ', exact: true }).click();
    await page.getByRole('button', { name: 'Создать заказ', exact: true }).click();
    await page.getByText('Проверьте выделенные поля.', { exact: true }).waitFor();
    await page.getByLabel('Название работ *', { exact: true }).fill('Проверочный объект E2E');
    await page.getByLabel('Демо-заказчик *', { exact: true }).selectOption('1');
    await page
      .getByLabel('Адрес объекта *', { exact: true })
      .fill('Учебный город, тестовый участок 77');
    await page
      .getByLabel('Основание заказа *', { exact: true })
      .fill('Учебное основание нового заказа');
    await nav('Сроки');
    await page.getByRole('link', { name: '+ Новый заказ', exact: true }).click();
    assert.equal(
      await page.getByLabel('Название работ *', { exact: true }).inputValue(),
      'Проверочный объект E2E',
    );
    await page.reload();
    await page.getByLabel('Название работ *', { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel('Название работ *', { exact: true }).inputValue(),
      'Проверочный объект E2E',
    );
    let posts = 0;
    await page.route('**/api/orders', (r) => {
      if (r.request().method() === 'POST') posts++;
      return r.continue();
    });
    await page.locator('form.editor').evaluate((f) => {
      f.requestSubmit();
      f.requestSubmit();
    });
    await page.getByRole('heading', { name: 'Проверочный объект E2E', exact: true }).waitFor();
    await settled();
    assert.equal(posts, 1);
    await page.unroute('**/api/orders');
    const id = Number(new URL(page.url()).pathname.split('/')[2]);
    await page.getByRole('link', { name: 'Изменить заказ', exact: true }).click();
    await page.getByLabel('Название работ *', { exact: true }).fill('Объект E2E после изменения');
    await page
      .getByLabel('Причина изменения *', { exact: true })
      .fill('Уточнение учебного названия объекта');
    await page.getByRole('button', { name: 'Сохранить изменения', exact: true }).click();
    await page.getByRole('heading', { name: 'Объект E2E после изменения', exact: true }).waitFor();
    for (const state of ['planned', 'active']) {
      await page.getByRole('button', { name: 'Изменить статус', exact: true }).click();
      await page
        .getByRole('dialog')
        .getByLabel('Новый статус', { exact: true })
        .selectOption(state);
      await why('Плановая смена состояния заказа');
      await confirm();
    }
    await page.getByRole('button', { name: '+ Этап', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByLabel('Название этапа', { exact: true })
      .fill('Дополнительный этап');
    await why('Проверка добавления этапа работ');
    await confirm();
    assert.equal(await page.locator('.stage').count(), 4);
    await page
      .getByRole('button', { name: 'Удалить этап Дополнительный этап', exact: true })
      .click();
    await why('Отмена не начатого дополнительного этапа');
    await confirm();
    assert.equal(await page.locator('.stage').count(), 3);
    await page.getByRole('button', { name: 'Изменить этап Основные работы', exact: true }).click();
    assert.equal(await page.getByRole('dialog').locator('option[value=doing]').isDisabled(), true);
    await page.getByRole('dialog').getByRole('button', { name: 'Отмена', exact: true }).click();
    for (const title of ['Подготовка площадки', 'Основные работы', 'Приёмка результата'])
      for (const status of ['doing', 'done']) {
        await page.getByRole('button', { name: 'Изменить этап ' + title, exact: true }).click();
        await page
          .getByRole('dialog')
          .getByLabel('Выполнение', { exact: true })
          .selectOption(status);
        await why('Учебное выполнение выбранного этапа');
        await confirm();
      }
    await page.getByRole('button', { name: '+ Запись', exact: true }).click();
    await why('Причина сохраняется при конфликте версии');
    const session = await page.request.get(base + '/api/session').then((r) => r.json()),
      current = await page.request.get(base + '/api/orders/' + id).then((r) => r.json());
    assert.equal(
      (
        await page.request.post(base + '/api/orders/' + id + '/notes', {
          headers: { 'X-CSRF-Token': session.csrf },
          data: { version: current.version, reason: 'Изменение из параллельной вкладки' },
        })
      ).status(),
      200,
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Подтвердить', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByText(/Заказ изменён в другой вкладке/)
      .waitFor();
    assert.equal(
      await page.getByRole('dialog').getByLabel('Причина / запись *', { exact: true }).inputValue(),
      'Причина сохраняется при конфликте версии',
    );
    await page.getByRole('dialog').getByRole('button', { name: 'Отмена', exact: true }).click();
    await page.reload();
    await page.getByRole('heading', { name: 'Этапы работ', exact: true }).waitFor();
    await page.getByRole('button', { name: '+ Запись', exact: true }).click();
    assert.equal(
      await page.getByRole('dialog').getByLabel('Причина / запись *', { exact: true }).inputValue(),
      'Причина сохраняется при конфликте версии',
    );
    await confirm();
    await page.getByRole('button', { name: 'Изменить статус', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByLabel('Новый статус', { exact: true })
      .selectOption('completed');
    await why('Все работы выполнены и приняты');
    await confirm();
    assert.equal(
      await page.getByRole('button', { name: 'Изменить статус', exact: true }).count(),
      0,
    );
    checks.push(
      'Required fields, drafts/navigation/reload, duplicate create1, edit, lifecycle, stage add/delete/sequence/finish, conflict409 retains reason across refresh, order completion.',
    );
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await enter('Руководитель');
    await nav('Сводка');
    await page.getByRole('heading', { name: 'Нагрузка диспетчеров', exact: true }).waitFor();
    await nav('Журнал');
    await page.getByLabel('Тип события', { exact: true }).selectOption('stage_removed');
    await page.getByRole('button', { name: 'Применить', exact: true }).click();
    await settled();
    assert.ok((await page.locator('.audit-table tbody tr').count()) > 0);
    await page.goto(base + '/orders/' + id);
    await page.getByRole('button', { name: 'Архивировать', exact: true }).click();
    await why('Сохранение завершённого заказа в архиве');
    await confirm();
    await nav('Архив');
    await page.getByLabel('Поиск', { exact: true }).fill('Объект E2E после изменения');
    await page.getByRole('button', { name: 'Найти', exact: true }).click();
    await settled();
    await page.locator('.orders-table .order-title').first().click();
    await page.getByRole('button', { name: 'Восстановить', exact: true }).click();
    await why('Возврат завершённого заказа из архива');
    await confirm();
    assert.equal(await page.getByRole('button', { name: 'Архивировать', exact: true }).count(), 1);
    await page.goto(base + '/orders/1/edit');
    await page.getByLabel('Ответственный', { exact: true }).selectOption('2');
    await page
      .getByLabel('Причина изменения *', { exact: true })
      .fill('Перераспределение нагрузки на второго диспетчера');
    await page.getByRole('button', { name: 'Сохранить изменения', exact: true }).click();
    await page.getByText('Диспетчер 02', { exact: true }).waitFor();
    checks.push(
      'Manager summary/audit, archive/search/restore with history, reassignment; server role restrictions covered by integration suite.',
    );
    await page.goto(base + '/orders');
    await ready();
    await page.route('**/api/orders?**', (r) =>
      r.fulfill({ status: 503, contentType: 'text/plain', body: 'Unavailable' }),
    );
    await page.getByRole('button', { name: 'Найти', exact: true }).click();
    await page.getByRole('heading', { name: 'Не удалось загрузить данные', exact: true }).waitFor();
    await page.unroute('**/api/orders?**');
    await page.getByRole('button', { name: 'Повторить', exact: true }).click();
    await ready();
    checks.push('Plaintext503 error and actual retry recovery.');
    for (const width of [1600, 1024, 768, 390, 360]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
      for (const path of [
        '/orders',
        '/archive',
        '/audit',
        '/orders/1',
        '/orders/new',
        '/overview',
      ]) {
        await page.goto(base + path);
        await settled();
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
          JSON.stringify({ width, path }),
        );
        if (path === '/orders' || path === '/archive') {
          await openFilters();
          const boxes = await filters
            .locator('button:visible')
            .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().height));
          assert.ok(boxes.length >= 3 && boxes.every((h) => h >= 44));
          await page.keyboard.press('Escape');
          await filters.waitFor({ state: 'hidden' });
          measurements.push({ width, path, buttonHeights: boxes });
        }
      }
      await page.goto(base + '/orders/3');
      await page.getByRole('button', { name: 'Изменить статус', exact: true }).click();
      const box = await page.getByRole('dialog').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      await page.getByRole('dialog').getByLabel('Причина / запись *', { exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.ok(await page.getByRole('dialog').evaluate((d) => d.contains(document.activeElement)));
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('dialog').isVisible(), false);
    }
    checks.push(
      '1600/1024/768/390/360 widths: registry/archive/audit/detail/form/summary without overflow; filter buttons44px; dialog bounds, Tab containment and Escape.',
    );
    assert.deepEqual(errors, []);
    mkdirSync(join(__dirname, 'results'), { recursive: true });
    const result = {
      passed: true,
      browser: await browser.version(),
      checks,
      measurements,
      errors,
      productionDatabaseTouched: false,
    };
    writeFileSync(join(__dirname, 'results', 'e2e.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    if (page) {
      mkdirSync(join(__dirname, 'results'), { recursive: true });
      await page.screenshot({ path: join(__dirname, 'results', 'failure.png') }).catch(() => {});
    }
    throw e;
  } finally {
    await browser?.close();
    if (server) await new Promise((r) => server.close(r));
    if (!temp.startsWith(join(tmpdir(), 'stroyzakaz-e2e-'))) throw Error('Unexpected temp path');
    rmSync(temp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
