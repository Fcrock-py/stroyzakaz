import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeServer } from '../server.mjs';
import { day } from '../rules.mjs';
let server, base, dispatcher, other, manager;
async function request(path, method = 'GET', data, who, headers = {}) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: {
      ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(who ? { Cookie: who.cookie, 'X-CSRF-Token': who.csrf } : {}),
      ...headers,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  return {
    status: response.status,
    data: response.status === 204 ? null : await response.json(),
    headers: response.headers,
  };
}
async function login(name) {
  const x = await request('/login', 'POST', {
    login: name + '@prorab.test',
    password: 'Prorab-demo-2026!',
  });
  assert.equal(x.status, 200);
  return {
    cookie: x.headers.get('set-cookie').split(';')[0],
    csrf: x.data.csrf,
    user: x.data.user,
  };
}
const payload = (overrides = {}) => ({
  title: 'Проверочный учебный объект',
  address: 'Учебный город, тестовый участок 99',
  client_id: 1,
  start_date: day(0),
  due_date: day(10),
  priority: 'normal',
  stages: ['Подготовка', 'Приёмка'],
  reason: 'Создание вымышленного заказа',
  ...overrides,
});
async function create(who = dispatcher, x = {}) {
  const r = await request('/orders', 'POST', payload(x), who);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}
before(async () => {
  server = makeServer(':memory:');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  dispatcher = await login('dispatcher');
  other = await login('dispatcher2');
  manager = await login('manager');
});
after(() => new Promise((r) => server.close(r)));
test('health, direct routes and strict static file boundary', async () => {
  assert.equal((await request('/health')).data.app, 'stroyzakaz');
  for (const path of ['/login', '/orders/1', '/orders/new', '/overview'])
    assert.equal((await fetch(base + path)).status, 200);
  for (const path of ['/server.mjs', '/data/prorab.sqlite', '/db/001.sql'])
    assert.equal((await fetch(base + path)).status, 404);
});
test('authentication cookie, invalid login and unauthenticated protection', async () => {
  assert.equal((await request('/orders')).status, 401);
  assert.equal(
    (await request('/login', 'POST', { login: 'dispatcher@prorab.test', password: 'incorrect' }))
      .status,
    401,
  );
  const r = await request('/session', 'GET', undefined, dispatcher);
  assert.equal(r.data.user.role, 'dispatcher');
  assert.equal(r.data.csrf, dispatcher.csrf);
});
test('CSRF and foreign Origin are enforced before writes', async () => {
  assert.equal(
    (await request('/orders', 'POST', payload(), { ...dispatcher, csrf: 'bad' })).status,
    403,
  );
  assert.equal(
    (await request('/orders', 'POST', payload(), dispatcher, { Origin: 'https://foreign.example' }))
      .status,
    403,
  );
});
test('server manager role protects overview, audit and archive', async () => {
  for (const p of ['/overview', '/events', '/orders?archived=1'])
    assert.equal((await request(p, 'GET', undefined, dispatcher)).status, 403);
  assert.equal((await request('/overview', 'GET', undefined, manager)).status, 200);
  const refs = await request('/refs', 'GET', undefined, dispatcher);
  assert.ok(refs.data.clients.every((x) => x.code.startsWith('DEMO-')));
  assert.ok(refs.data.users.every((x) => !x.password_hash));
});
test('registry Unicode search, filters, stable order and clamped pagination', async () => {
  const a = await request('/orders?size=10&page=1', 'GET', undefined, dispatcher),
    b = await request('/orders?size=10&page=2', 'GET', undefined, dispatcher);
  assert.equal(a.data.items.length, 10);
  assert.ok(a.data.items.every((x) => !b.data.items.some((y) => x.id === y.id)));
  const search = await request(
    '/orders?q=' + encodeURIComponent('ОТДЕЛКА'),
    'GET',
    undefined,
    dispatcher,
  );
  assert.ok(search.data.total > 0);
  const limit = await request('/orders?page=9999', 'GET', undefined, dispatcher);
  assert.equal(limit.data.page, limit.data.pages);
  assert.equal((await request('/orders?sort=unsafe', 'GET', undefined, dispatcher)).status, 400);
  assert.equal((await request('/orders?due=unknown', 'GET', undefined, dispatcher)).status, 400);
});
test('invalid creation produces no order or event', async () => {
  const n = server.repo.get('SELECT COUNT(*) n FROM orders').n,
    e = server.repo.get('SELECT COUNT(*) n FROM events').n;
  assert.equal((await request('/orders', 'POST', payload({ title: 'x' }), dispatcher)).status, 400);
  assert.equal(server.repo.get('SELECT COUNT(*) n FROM orders').n, n);
  assert.equal(server.repo.get('SELECT COUNT(*) n FROM events').n, e);
});
test('create, edit, sequential stage execution and completion', async () => {
  let o = await create();
  assert.equal(o.assignee_id, dispatcher.user.id);
  o = (
    await request(
      '/orders/' + o.id,
      'PUT',
      { ...o, title: 'Обновлённый учебный объект', reason: 'Уточнение учебного названия' },
      dispatcher,
    )
  ).data;
  for (const status of ['planned', 'active']) {
    const r = await request(
      '/orders/' + o.id + '/status',
      'POST',
      { version: o.version, status, reason: 'Плановое изменение состояния' },
      dispatcher,
    );
    assert.equal(r.status, 200);
    o = r.data;
  }
  assert.equal(
    (
      await request(
        '/orders/' + o.id + '/status',
        'POST',
        { version: o.version, status: 'completed', reason: 'Проверка запрета завершения' },
        dispatcher,
      )
    ).status,
    409,
  );
  const second = o.stages[1];
  assert.equal(
    (
      await request(
        '/orders/' + o.id + '/stages/' + second.id,
        'PUT',
        { ...second, status: 'doing', version: o.version, reason: 'Попытка пропустить этап' },
        dispatcher,
      )
    ).status,
    409,
  );
  for (let i = 0; i < 2; i++)
    for (const status of ['doing', 'done']) {
      const st = o.stages[i],
        r = await request(
          '/orders/' + o.id + '/stages/' + st.id,
          'PUT',
          { ...st, status, version: o.version, reason: 'Учебное выполнение этапа' },
          dispatcher,
        );
      assert.equal(r.status, 200, JSON.stringify(r.data));
      o = r.data;
    }
  o = (
    await request(
      '/orders/' + o.id + '/status',
      'POST',
      { status: 'completed', version: o.version, reason: 'Все этапы проверены и приняты' },
      dispatcher,
    )
  ).data;
  assert.equal(o.status, 'completed');
  assert.equal(o.stage_done, 2);
  assert.ok(o.events.some((x) => x.action === 'status'));
});
test('ownership and assignment are enforced on server', async () => {
  let o = await create();
  assert.equal(
    (
      await request(
        '/orders/' + o.id,
        'PUT',
        { ...o, title: 'Чужая попытка изменения', reason: 'Проверка чужой карточки' },
        other,
      )
    ).status,
    403,
  );
  const r = await request(
    '/orders/' + o.id,
    'PUT',
    { ...o, assignee_id: other.user.id, reason: 'Распределение нагрузки руководителем' },
    manager,
  );
  assert.equal(r.status, 200);
  o = r.data;
  assert.equal(o.assignee_id, other.user.id);
  assert.equal(
    (await request('/orders/' + o.id, 'GET', undefined, dispatcher)).data.permissions.edit,
    false,
  );
});
test('optimistic version conflict does not append audit or overwrite fields', async () => {
  const o = await create();
  await request(
    '/orders/' + o.id + '/notes',
    'POST',
    { version: o.version, reason: 'Новая заметка для проверки версии' },
    dispatcher,
  );
  const count = server.repo.get('SELECT COUNT(*) n FROM events WHERE order_id=?', o.id).n;
  assert.equal(
    (
      await request(
        '/orders/' + o.id,
        'PUT',
        { ...o, title: 'Устаревшая версия заказа', reason: 'Попытка со старой версией' },
        dispatcher,
      )
    ).status,
    409,
  );
  assert.equal(server.repo.get('SELECT COUNT(*) n FROM events WHERE order_id=?', o.id).n, count);
});
test('archive is soft deletion and restore keeps status and stages', async () => {
  let o = await create();
  assert.equal(
    (
      await request(
        '/orders/' + o.id,
        'DELETE',
        { version: o.version, reason: 'Проверка ограничения архива' },
        manager,
      )
    ).status,
    403,
  );
  o = (
    await request(
      '/orders/' + o.id + '/status',
      'POST',
      { version: o.version, status: 'cancelled', reason: 'Учебная отмена руководителем' },
      manager,
    )
  ).data;
  o = (
    await request(
      '/orders/' + o.id,
      'DELETE',
      { version: o.version, reason: 'Перенос отменённого заказа в архив' },
      manager,
    )
  ).data;
  assert.ok(o.archived_at);
  assert.equal((await request('/orders/' + o.id, 'GET', undefined, dispatcher)).status, 403);
  o = (
    await request(
      '/orders/' + o.id + '/restore',
      'POST',
      { version: o.version, reason: 'Восстановление для проверки истории' },
      manager,
    )
  ).data;
  assert.equal(o.archived_at, null);
  assert.equal(o.status, 'cancelled');
  assert.equal(o.stages.length, 2);
});
test('stage add/delete and date boundaries enforce constraints', async () => {
  let o = await create();
  assert.equal(
    (
      await request(
        '/orders/' + o.id + '/stages',
        'POST',
        {
          title: 'Внешний срок',
          due_date: day(20),
          version: o.version,
          reason: 'Проверка границ этапа',
        },
        dispatcher,
      )
    ).status,
    400,
  );
  o = (
    await request(
      '/orders/' + o.id + '/stages',
      'POST',
      {
        title: 'Дополнительная проверка',
        due_date: day(8),
        version: o.version,
        reason: 'Добавление учебного этапа',
      },
      dispatcher,
    )
  ).data;
  assert.equal(o.stages.length, 3);
  o = (
    await request(
      '/orders/' + o.id + '/stages/' + o.stages[2].id,
      'DELETE',
      { version: o.version, reason: 'Удаление не начатого этапа' },
      dispatcher,
    )
  ).data;
  assert.equal(o.stages.length, 2);
});
test('foreign keys, unique logins and state CHECK protect SQLite', () => {
  assert.throws(() => server.repo.run("INSERT INTO clients VALUES(1,'BAD','x')"));
  assert.throws(() => server.repo.run('UPDATE orders SET client_id=999 WHERE id=1'));
  assert.throws(() => server.repo.run("UPDATE orders SET status='unknown' WHERE id=1"));
  assert.equal(server.repo.get('PRAGMA quick_check').quick_check, 'ok');
});
test('logout revokes session and CSRF token', async () => {
  const who = await login('dispatcher2');
  assert.equal((await request('/logout', 'POST', {}, who)).status, 204);
  assert.equal((await request('/orders', 'GET', undefined, who)).status, 401);
});

test('seven-day window includes today through day6, excludes day7', async () => {
  const inside = await create(dispatcher, { title: 'Граница семидневного окна', due_date: day(6) }),
    outside = await create(dispatcher, { title: 'Вне семидневного окна', due_date: day(7) });
  const r = await request('/orders?due=week&size=20', 'GET', undefined, dispatcher);
  assert.ok(r.data.items.some((x) => x.id === inside.id));
  assert.ok(!r.data.items.some((x) => x.id === outside.id));
});
test('stage deadlines use stage dates, exclude closed work and share registry read permissions', async () => {
  const fixtures = [
    { offset: -1 },
    { offset: 0, stageStatus: 'doing' },
    { offset: 6 },
    { offset: 7 },
    { offset: -1, stageStatus: 'done' },
    { offset: -1, orderStatus: 'completed' },
    { offset: 0, orderStatus: 'cancelled' },
    { offset: 0, archived: true },
  ];
  for (const [index, fixture] of fixtures.entries()) {
    const order = await create(manager, {
      title: 'Проверка срока этапа ' + (index + 1),
      assignee_id: other.user.id,
      start_date: day(-8),
      due_date: day(10),
      stages: ['Контрольный этап'],
    });
    fixture.id = order.stages[0].id;
    fixture.orderId = order.id;
    fixture.code = order.code;
    server.repo.run(
      'UPDATE stages SET due_date=?,status=?,completed_at=? WHERE id=?',
      day(fixture.offset),
      fixture.stageStatus || 'pending',
      fixture.stageStatus === 'done' ? Date.now() : null,
      fixture.id,
    );
    server.repo.run(
      'UPDATE orders SET status=?,archived_at=? WHERE id=?',
      fixture.orderStatus || 'active',
      fixture.archived ? Date.now() : null,
      order.id,
    );
  }
  const path = '/stage-deadlines';
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path + '?due=unknown', 'GET', undefined, dispatcher)).status, 400);
  assert.equal((await request(path + '?size=5', 'GET', undefined, dispatcher)).status, 400);
  const read = async (due, who) => {
    const base = path + '?due=' + due + '&size=10';
    const first = await request(base, 'GET', undefined, who);
    assert.equal(first.status, 200);
    const result = first.data;
    assert.equal(result.due, due);
    assert.equal(result.page, 1);
    const items = [...result.items];
    for (let page = 2; page <= result.pages; page++) {
      const next = await request(base + '&page=' + page, 'GET', undefined, who);
      assert.equal(next.status, 200);
      assert.equal(next.data.page, page);
      items.push(...next.data.items);
    }
    assert.equal(new Set(items.map((item) => item.id)).size, result.total);
    return items.filter((item) => fixtures.some((fixture) => fixture.id === item.id));
  };
  const overdue = await read('overdue', dispatcher);
  assert.deepEqual(
    overdue.map((item) => item.id),
    [fixtures[0].id],
  );
  assert.equal(overdue[0].overdue, true);
  assert.equal(overdue[0].order_id, fixtures[0].orderId);
  assert.equal(overdue[0].order_code, fixtures[0].code);
  assert.equal(overdue[0].assignee_id, other.user.id);
  assert.equal(overdue[0].assignee_name, other.user.name);
  const week = await read('week', dispatcher);
  assert.deepEqual(
    week.map((item) => item.id),
    [fixtures[1].id, fixtures[2].id],
  );
  assert.deepEqual(
    week.map((item) => item.status),
    ['doing', 'pending'],
  );
  assert.ok(week.every((item) => !item.overdue));
  assert.deepEqual(await read('week', manager), week);
});
test('UTF8 split across HTTP chunks preserves Cyrillic input', async () => {
  const { request: httpRequest } = await import('node:http');
  const x = payload({ title: 'Проверка кириллицы в потоке' }),
    buf = Buffer.from(JSON.stringify(x)),
    split = buf.indexOf(Buffer.from('П')) + 1;
  const result = await new Promise((resolve, reject) => {
    const req = httpRequest(
      base + '/api/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: dispatcher.cookie,
          'X-CSRF-Token': dispatcher.csrf,
        },
      },
      (res) => {
        const parts = [];
        res.on('data', (b) => parts.push(b));
        res.on('end', () =>
          resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(parts)) }),
        );
      },
    );
    req.on('error', reject);
    req.write(buf.subarray(0, split));
    setTimeout(() => req.end(buf.subarray(split)), 5);
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.title, x.title);
});
