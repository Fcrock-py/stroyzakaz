const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'),
  { mkdirSync, writeFileSync, readFileSync } = require('node:fs'),
  { join } = require('node:path'),
  assert = require('node:assert/strict');
(async () => {
  const { makeServer } = await import('../server.mjs');
  const server = process.env.STROY_QA_URL ? null : makeServer(':memory:');
  if (server) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = process.env.STROY_QA_URL || 'http://127.0.0.1:' + server.address().port;
  const out = process.env.STROY_SCREEN_DIR || join(__dirname, '..', '..', 'screenshots');
  const shots = [], errors = [];
  let b;
  mkdirSync(out, { recursive: true });
  try {
    b = await chromium.launch({ headless: true });
    const c = await b.newContext({ viewport: { width: 1600, height: 1000 } }),
      p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    const shot = async (page, name, label) => {
      await page.waitForFunction(() => !document.querySelector('#main').hasAttribute('aria-busy'));
      await page.evaluate(() => scrollTo(0, 0));
      await page.mouse.move(0, 0);
      await page.screenshot({ path: join(out, name) });
      shots.push({ name, label, url: page.url(), viewport: page.viewportSize() });
    };
    const login = async (page, role, firstOrder) => {
      await page.goto(base + '/login');
      await page.getByRole('button', { name: role, exact: true }).click();
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await page.locator(firstOrder).first().waitFor();
    };
    await p.goto(base + '/login');
    await p.getByRole('heading', { name: 'Вход', exact: true }).waitFor();
    const cover = await p.request.head(base + '/site-login.webp');
    assert.equal(cover.status(), 200);
    assert.equal(cover.headers()['content-type'], 'image/webp');
    await shot(p, '01-login.png', 'Отдельный вход и выбор демонстрационной роли');
    await login(p, 'Диспетчер', '.orders-table tbody tr');
    await shot(p, '02-registry.png', 'Реестр диспетчера: фильтры, сроки и этапы');
    await p.getByRole('button', { name: 'Выйти', exact: true }).click();
    await login(p, 'Руководитель', '.orders-table tbody tr');
    await p.goto(base + '/orders/3');
    await p.getByRole('heading', { name: 'Этапы работ', exact: true }).waitFor();
    await shot(p, '03-card.png', 'Карточка активного заказа и история');
    await p.setViewportSize({ width: 1440, height: 1400 });
    await p.goto(base + '/orders/new');
    await p
      .getByLabel('Название работ *', { exact: true })
      .fill('Отделка учебного кабинета · демо-объект');
    await p.getByLabel('Демо-заказчик *', { exact: true }).selectOption('4');
    await p
      .getByLabel('Адрес объекта *', { exact: true })
      .fill('Учебный город, Тестовая улица, участок 42');
    await p.getByLabel('Ответственный', { exact: true }).selectOption('1');
    await p
      .getByLabel('Основание заказа *', { exact: true })
      .fill('Вымышленное учебное задание на внутреннюю отделку.');
    await shot(p, '04-form.png', 'Создание заказа: обязательные поля и этапы, без отправки');
    await p.setViewportSize({ width: 1600, height: 1000 });
    await p.goto(base + '/overview');
    await p.getByRole('heading', { name: 'Нагрузка диспетчеров', exact: true }).waitFor();
    await shot(p, '05-overview.png', 'Сводка руководителя и просроченные заказы');
    await p.goto(base + '/deadlines');
    await p.getByRole('heading', { name: 'Сроки под контролем', exact: true }).waitFor();
    await p.locator('.orders-table tbody tr').first().waitFor();
    await shot(p, '06-deadlines.png', 'Выделенная очередь просроченных работ');
    await p.goto(base + '/stage-deadlines');
    await p.getByRole('heading', { name: 'Сроки этапов', exact: true }).waitFor();
    await p.locator('.stage-due-list li').first().waitFor();
    await shot(p, '09-stage-deadlines.png', 'Просроченные незавершённые этапы по открытым заказам');
    await p.setViewportSize({ width: 1024, height: 1000 });
    await p.goto(base + '/orders');
    await p.locator('.orders-table tbody tr').nth(9).waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 1024);
    await shot(p, '07-tablet.png', 'Планшетная ширина:1024px');
    const mobile = await b.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      }),
      m = await mobile.newPage();
    m.on('pageerror', (e) => errors.push(e.message));
    await login(m, 'Диспетчер', '.order-cards .order-card');
    await m.evaluate(() => scrollTo(0, 0));
    const mobileBounds = await m.evaluate(() => {
      const [first, second] = document.querySelectorAll('.order-cards .order-card');
      return {
        firstBottom: first.getBoundingClientRect().bottom,
        secondTop: second.getBoundingClientRect().top,
        navTop: document.querySelector('#mobile-nav').getBoundingClientRect().top,
      };
    });
    assert.ok(mobileBounds.firstBottom <= mobileBounds.navTop, JSON.stringify(mobileBounds));
    assert.ok(mobileBounds.secondTop < mobileBounds.navTop, JSON.stringify(mobileBounds));
    assert.equal(await m.getByRole('link', { name: /Новый заказ/ }).count(), 1);
    await shot(m, '08-mobile.png', 'Мобильный реестр 390×844, отдельные карточки заказов');
    await m.evaluate(() => scrollTo(0, document.body.scrollHeight));
    assert.ok(
      await m.evaluate(
        () =>
          document.querySelector('.order-cards .order-card:last-child').getBoundingClientRect().bottom <=
          document.querySelector('#mobile-nav').getBoundingClientRect().top,
      ),
    );
    const er = await b.newPage({ viewport: { width: 1160, height: 680 } });
    await er.setContent(readFileSync(join(__dirname, 'ER.svg'), 'utf8'));
    await er.locator('svg').screenshot({ path: join(__dirname, 'ER.png') });
    assert.deepEqual(errors, []);
    mkdirSync(join(__dirname, 'results'), { recursive: true });
    const result = {
      passed: true,
      browser: await b.version(),
      shots,
      errors,
      data: 'Only fictional seeded data. No order or stage mutations; login/logout audit events are expected.',
    };
    writeFileSync(join(__dirname, 'results', 'screens.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await b?.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
