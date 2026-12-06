const $ = (s) => document.querySelector(s),
  main = $('#main'),
  dialog = $('#dialog');
const STATES = {
    new: 'Новый',
    planned: 'Запланирован',
    active: 'В работе',
    paused: 'Приостановлен',
    completed: 'Завершён',
    cancelled: 'Отменён',
  },
  STAGES = { pending: 'Не начат', doing: 'Выполняется', done: 'Выполнен' },
  ACTIONS = {
    created: 'Заказ создан',
    edited: 'Данные изменены',
    status: 'Смена статуса',
    stage_added: 'Этап добавлен',
    stage_changed: 'Этап изменён',
    stage_removed: 'Этап удалён',
    archived: 'Архивирование',
    restored: 'Восстановление',
    note: 'Запись в журнале',
    login: 'Вход',
    logout: 'Выход',
  };
const h = (tag, text = '', cls = '') => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
function link(text, url, cls = '') {
  const a = h('a', text, cls);
  a.href = url;
  return a;
}
function button(text, fn, cls = 'secondary') {
  const b = h('button', text, cls);
  b.type = 'button';
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    try {
      await fn();
    } catch (e) {
      toast(e.message);
    } finally {
      b.disabled = false;
      b.removeAttribute('aria-busy');
    }
  });
  return b;
}
let auth = { user: null, csrf: null },
  refs = null,
  sequence = 0,
  toastTimer,
  filterLayoutCleanup;
const key = (s) => 'prorab:' + auth.user?.id + ':' + s;
const read = (k, d) => {
    try {
      return JSON.parse(sessionStorage.getItem(key(k))) ?? d;
    } catch {
      return d;
    }
  },
  write = (k, v) => sessionStorage.setItem(key(k), JSON.stringify(v));
function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 5000);
}
async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(method === 'GET' ? {} : { 'X-CSRF-Token': auth.csrf || '' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return;
  let data;
  try {
    data = await res.json();
  } catch {
    throw Error('Сервис временно недоступен. Повторите запрос.');
  }
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') {
      auth = { user: null, csrf: null };
      sessionStorage.setItem('prorab-return', location.pathname + location.search);
      go('/login', true);
    }
    throw Object.assign(Error(data.error || 'Не удалось выполнить действие.'), {
      status: res.status,
      fields: data.fields || {},
    });
  }
  return data;
}
function go(url, replace = false, focusId) {
  if (!url.startsWith('/') || url.startsWith('//')) url = '/orders';
  history[replace ? 'replaceState' : 'pushState']({}, '', url);
  scrollTo(0, 0);
  render(focusId);
}
function date(s) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(s + 'T12:00:00Z'));
}
const localDay = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
function title(text, description, action) {
  const head = h('div', '', 'page-head'),
    copy = h('div');
  copy.append(h('h1', text));
  if (description) copy.append(h('p', description, 'lead'));
  head.append(copy);
  if (action) head.append(action);
  main.append(head);
  document.title = text + ' — СтройЗаказ';
}
function shell() {
  const user = auth.user;
  document.body.classList.toggle('logged-out', !user);
  $('#nav').replaceChildren();
  $('#mobile-nav').replaceChildren();
  $('#userbar').replaceChildren();
  if (!user) return;
  const navs = [
    ['/orders', 'Заказы'],
    ['/deadlines', 'Сроки'],
    ['/stage-deadlines', 'Этапы'],
    ...(user.role === 'manager'
      ? [
          ['/overview', 'Сводка'],
          ['/audit', 'Журнал'],
          ['/archive', 'Архив'],
        ]
      : []),
    ['/guide', 'Правила'],
  ];
  for (const [url, text] of navs) {
    const a = link(text, url);
    if (
      location.pathname === url ||
      (url === '/orders' && location.pathname.startsWith('/orders/'))
    )
      a.setAttribute('aria-current', 'page');
    $('#nav').append(a);
  }
  for (const [url, text, glyph] of [
    ['/orders', 'Заказы', 'orders'],
    ['/deadlines', 'Сроки', 'deadlines'],
    ['/stage-deadlines', 'Этапы', 'stages'],
    [
      user.role === 'manager' ? '/overview' : '/guide',
      user.role === 'manager' ? 'Сводка' : 'Правила',
      user.role === 'manager' ? 'overview' : 'guide',
    ],
  ]) {
    const a = link('', url);
    const symbol = h('span', '', 'nav-symbol nav-symbol-' + glyph);
    symbol.setAttribute('aria-hidden', 'true');
    a.append(symbol, text);
    if (
      location.pathname === url ||
      (url === '/orders' && /^\/orders\/(?:new|\d+(?:\/edit)?)\/?$/.test(location.pathname))
    )
      a.setAttribute('aria-current', 'page');
    $('#mobile-nav').append(a);
  }
  const who = h('div', '', 'identity');
  who.append(
    h('strong', user.name),
    h('span', user.role === 'manager' ? 'Руководитель' : 'Диспетчер'),
  );
  const out = button('Выйти', async () => {
    await api('/logout', 'POST', {});
    auth = { user: null, csrf: null };
    refs = null;
    go('/login');
  });
  out.className = 'logout';
  $('#userbar').append(who, out);
}
function field(label, name, type = 'text', value = '', options = []) {
  const wrapper = h('label', '', 'field');
  wrapper.htmlFor = name;
  const caption = h('span', label, 'field-name');
  caption.id = name + '-label';
  wrapper.append(caption);
  let input;
  if (type === 'select') {
    input = h('select');
    for (const [v, t] of options) {
      const o = h('option', t);
      o.value = v;
      input.append(o);
    }
  } else input = h(type === 'textarea' ? 'textarea' : 'input');
  input.id = name;
  input.name = name;
  if (!['select', 'textarea'].includes(type)) input.type = type;
  input.value = value ?? '';
  input.setAttribute('aria-labelledby', caption.id);
  const error = h('span', '', 'field-error');
  error.id = name + '-error';
  error.setAttribute('aria-live', 'polite');
  input.setAttribute('aria-describedby', error.id);
  input.addEventListener('input', () => {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
    const banner = wrapper.closest('form')?.querySelector('.form-error');
    if (banner) banner.textContent = '';
  });
  wrapper.append(input, error);
  return { wrapper, input, error };
}
function addField(f, label, name, type, value, options) {
  const item = field(label, name, type, value, options);
  f.append(item.wrapper);
  return item.input;
}
const values = (f) => Object.fromEntries(new FormData(f));
function showError(f, e) {
  f.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
  f.querySelectorAll('.field-error').forEach((x) => (x.textContent = ''));
  const box = f.querySelector('.form-error');
  if (box) box.textContent = e.message;
  let first;
  for (const [name, text] of Object.entries(e.fields || {})) {
    const input = f.elements.namedItem(name);
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      const error = f.querySelector('#' + name + '-error');
      if (error) error.textContent = text;
      first ||= input;
    }
  }
  (first || box)?.focus?.();
}
function submit(f, fn) {
  let busy = false;
  f.noValidate = true;
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const b = f.querySelector('[type=submit]');
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    f.inert = true;
    let error;
    try {
      await fn(values(f));
    } catch (e) {
      error = e;
    } finally {
      busy = false;
      f.inert = false;
      b.disabled = false;
      b.removeAttribute('aria-busy');
      if (error) showError(f, error);
    }
  });
}
function formError(f) {
  const e = h('p', '', 'form-error');
  e.setAttribute('role', 'alert');
  e.tabIndex = -1;
  f.append(e);
}
function empty(head, text, action) {
  const box = h('section', '', 'empty');
  box.append(h('span', '◇', 'empty-mark'), h('h2', head), h('p', text));
  if (action) box.append(action);
  return box;
}
function badge(status, stage = false) {
  return h('span', (stage ? STAGES : STATES)[status] || status, 'badge ' + status);
}
function kpis(data) {
  const strip = h('section', '', 'kpis');
  strip.setAttribute('aria-label', 'Показатели всего рабочего реестра');
  for (const [name, value, overdue] of [
    ['Активных заказов', data.active],
    ['Просрочено', data.overdue, true],
    ['В ближайшие 7 дней', data.week],
    ['Завершено', data.completed],
  ]) {
    const metric = h('article', '', overdue && value ? 'overdue-metric' : '');
    metric.append(h('strong', String(value)), h('p', name));
    strip.append(metric);
  }
  return strip;
}
function pageControls(data, change) {
  const bar = h('div', '', 'pagination'),
    prev = button('← Назад', () => change(data.page - 1)),
    next = button('Далее →', () => change(data.page + 1));
  prev.disabled = data.page <= 1;
  next.disabled = data.page >= data.pages;
  bar.append(
    h('p', 'Страница ' + data.page + ' из ' + data.pages + ' · Всего ' + data.total),
    prev,
    next,
  );
  return bar;
}
function errorPanel(e) {
  main.append(
    empty(
      e.status === 403 ? 'Нет доступа' : 'Не удалось загрузить данные',
      e.message,
      button('Повторить', render),
    ),
  );
  main.append(link('К заказам', '/orders', 'back'));
}
function queryURL(path, state) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(state))
    if (v !== '' && v !== null && v !== undefined) q.set(k, String(v));
  return path + (q.size ? '?' + q : '');
}
function listState(path) {
  const defaults = {
      q: '',
      status: '',
      priority: '',
      assignee: '',
      due: path === '/deadlines' ? 'overdue' : '',
      sort: 'due',
      size: '10',
      page: '1',
    },
    current = location.search
      ? Object.fromEntries(new URLSearchParams(location.search))
      : read('list:' + path, {});
  return Object.fromEntries(Object.keys(defaults).map((k) => [k, current[k] ?? defaults[k]]));
}
function ordersTable(items) {
  const table = h('table', '', 'orders-table'),
    head = h('thead'),
    r = h('tr');
  for (const text of ['Заказ / объект', 'Заказчик', 'Статус', 'Срок', 'Этапы', 'Ответственный']) {
    const heading = h('th', text);
    heading.scope = 'col';
    r.append(heading);
  }
  head.append(r);
  const body = h('tbody');
  for (const o of items) {
    const row = h('tr'),
      cells = Array.from({ length: 6 }, () => h('td'));
    ['Заказ', 'Заказчик', 'Статус', 'Срок', 'Этапы', 'Ответственный'].forEach(
      (t, i) => (cells[i].dataset.label = t),
    );
    const name = link(o.title, '/orders/' + o.id, 'order-title');
    cells[0].append(h('span', o.code, 'code'), name, h('span', o.address, 'sub'));
    if (o.priority === 'high') cells[0].append(h('span', 'Высокий приоритет', 'priority'));
    cells[1].append(h('strong', o.client_name), h('span', o.client_code, 'sub'));
    cells[2].append(badge(o.status));
    const due = h('time', o.due_date.split('-').reverse().join('.'), 'order-due-date');
    due.dateTime = o.due_date;
    due.title = date(o.due_date);
    cells[3].append(due);
    if (o.overdue) cells[3].append(h('span', 'Просрочен', 'sub danger'));
    const progress = h('progress');
    progress.max = o.stage_total;
    progress.value = o.stage_done;
    progress.setAttribute(
      'aria-label',
      'Выполнено этапов: ' + o.stage_done + ' из ' + o.stage_total,
    );
    cells[4].append(h('span', o.stage_done + ' / ' + o.stage_total), progress);
    cells[5].append(h('span', o.assignee_name || 'Не назначен', o.assignee_name ? '' : 'muted'));
    row.append(...cells);
    body.append(row);
  }
  table.append(head, body);
  return table;
}
function orderCards(items) {
  const list = h('ul', '', 'order-cards');
  const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'short', timeZone: 'UTC' });
  const currentYear = new Date().getUTCFullYear();
  for (const order of items) {
    const item = h('li', '', 'order-card' + (order.overdue ? ' order-card-overdue' : ''));
    const deadline = h('time', '', 'order-card-due');
    const day = Number(order.due_date.slice(-2));
    const month = monthFormat.format(new Date(order.due_date + 'T12:00:00Z'));
    deadline.dateTime = order.due_date;
    deadline.setAttribute('aria-label', date(order.due_date));
    deadline.append(h('strong', String(day)), h('span', month));
    const year = Number(order.due_date.slice(0, 4));
    if (year !== currentYear) deadline.append(h('small', String(year)));

    const body = h('div', '', 'order-card-body');
    const top = h('div', '', 'order-card-top');
    const id = h('span', order.code, 'order-card-code');
    top.append(id, badge(order.status));

    const name = link(order.title, '/orders/' + order.id, 'order-title');
    const address = h('p', order.address, 'order-card-address');
    body.append(top, name, address);
    if (order.overdue) body.append(h('p', 'Просрочен', 'order-card-late'));
    const stages = h('div', '', 'order-card-stages');
    const count = h('strong', order.stage_done + '/' + order.stage_total);
    const meter = h('progress');
    meter.max = order.stage_total;
    meter.value = order.stage_done;
    meter.setAttribute('aria-label', 'Этапы: ' + count.textContent);
    stages.append(h('span', 'Этапы'), count, meter);

    const footer = h('footer', '', 'order-card-footer');
    const people = h('div', '', 'order-card-people');
    people.append(h('strong', order.assignee_name || 'Не назначен'), h('span', order.client_name));
    footer.append(people, stages);
    body.append(footer);
    item.append(deadline, body);
    if (order.priority === 'high') id.append(h('small', 'Высокий приоритет', 'order-card-priority'));
    list.append(item);
  }
  return list;
}

function registryMetrics(data) {
  const strip = h('dl', '', 'registry-metrics');
  strip.setAttribute('aria-label', 'Показатели рабочего реестра');
  for (const [label, value, overdue] of [
    ['Активные', data.active, false],
    ['Просрочено', data.overdue, true],
    ['На 7 дней', data.week, false],
  ]) {
    const metric = h('div', '', overdue && value ? 'registry-metric-overdue' : '');
    metric.append(h('dt', label), h('dd', String(value)));
    strip.append(metric);
  }
  return strip;
}

async function registry(seq, path) {
  const archive = path === '/archive',
    deadlines = path === '/deadlines',
    state = listState(path);
  write('list:' + path, state);
  history.replaceState({}, '', queryURL(path, state));
  title(
    archive ? 'Архив заказов' : deadlines ? 'Сроки под контролем' : 'Реестр заказов',
    archive ? 'После восстановления заказ возвращается в реестр с прежним статусом.' : '',
    archive ? null : link('+ Новый заказ', '/orders/new', 'button primary'),
  );
  const data = await api(
    '/orders?' + new URLSearchParams({ ...state, archived: archive ? '1' : '0' }),
  );
  if (seq !== sequence) return;
  if (String(data.page) !== state.page) {
    state.page = String(data.page);
    history.replaceState({}, '', queryURL(path, state));
    write('list:' + path, state);
  }
  if (!archive) main.append(registryMetrics(data.kpi));
  const panel = h('section', '', 'registry-results');
  panel.setAttribute('aria-labelledby', 'registry-results-heading');
  const toolbar = h('section', '', 'registry-toolbar');
  toolbar.setAttribute('aria-label', 'Поиск и фильтры заказов');
  const quick = h('nav', '', 'registry-quick');
  const changeFilters = (changes, focusId) => {
    const next = { ...state, ...changes, page: '1' };
    write('list:' + path, next);
    go(queryURL(path, next), false, focusId);
  };
  if (!archive) {
    quick.setAttribute('aria-label', 'Быстрый отбор заказов');
    for (const [value, label, name] of [
      ['', 'Все', 'Все сроки'],
      ['overdue', 'Просроченные', 'Просроченные'],
      ['week', '7 дней', 'Ближайшие 7 дней'],
    ]) {
      const id = 'deadline-filter-' + (value || 'all');
      const tab = button(label, () => changeFilters({ due: value }, id), 'registry-filter-chip');
      tab.id = id;
      tab.setAttribute('aria-label', name);
      tab.setAttribute('aria-pressed', String(state.due === value));
      quick.append(tab);
    }
    if (auth.user.role === 'dispatcher') {
      const assignee = String(auth.user.id);
      const active = String(state.assignee) === assignee;
      const mine = button(
        'Мои',
        () => changeFilters({ assignee: active ? '' : assignee }, 'mine-filter'),
        'registry-filter-chip',
      );
      mine.id = 'mine-filter';
      mine.setAttribute('aria-label', 'Мои заказы');
      mine.setAttribute('aria-pressed', String(active));
      quick.append(mine);
    }
  }
  const search = h('form', '', 'registry-search');
  const q = addField(search, 'Поиск', 'q', 'search', state.q);
  q.placeholder = 'Номер, объект, адрес…';
  q.maxLength = 100;
  const find = h('button', 'Найти', 'registry-find');
  find.type = 'submit';
  search.append(find);
  search.addEventListener('submit', (e) => {
    e.preventDefault();
    changeFilters({ q: q.value.trim() }, 'q');
  });

  const sheet = h('dialog', '', 'registry-dialog');
  sheet.id = 'registry-filter-dialog';
  sheet.setAttribute('aria-labelledby', 'registry-filter-title');
  const f = h('form', '', 'registry-filter-form');
  addField(f, 'Статус', 'status', 'select', state.status, [
    ['', 'Все статусы'],
    ...Object.entries(STATES),
  ]);
  addField(f, 'Приоритет', 'priority', 'select', state.priority, [
    ['', 'Любой'],
    ['high', 'Высокий'],
    ['normal', 'Обычный'],
  ]);
  addField(f, 'Ответственный', 'assignee', 'select', state.assignee, [
    ['', 'Все диспетчеры'],
    ['none', 'Не назначен'],
    ...refs.users.filter((x) => x.role === 'dispatcher').map((x) => [x.id, x.name]),
  ]);
  addField(f, 'Срок', 'due', 'select', state.due, [
    ['', 'Все сроки'],
    ['overdue', 'Просроченные'],
    ['week', 'Ближайшие 7 дней'],
  ]);
  addField(f, 'Порядок', 'sort', 'select', state.sort, [
    ['due', 'Сначала по сроку'],
    ['priority', 'Сначала важные'],
    ['updated', 'Недавно изменённые'],
  ]);
  addField(f, 'На странице', 'size', 'select', state.size, [
    [10, '10 заказов'],
    [20, '20 заказов'],
  ]);
  const options = h('div', '', 'filter-fields');
  options.append(...f.children);
  const actions = h('div', '', 'registry-filter-actions'),
    apply = h('button', 'Применить', 'primary');
  apply.type = 'submit';
  actions.append(
    button('Сбросить', () => {
      sheet.close();
      write('list:' + path, {});
      go(path, false, 'registry-filters');
    }),
    apply,
  );
  const heading = h('h2', 'Фильтры');
  heading.id = 'registry-filter-title';
  const sheetHead = h('div', '', 'registry-filter-heading');
  sheetHead.append(heading, button('Закрыть', () => sheet.close(), 'text-button'));
  f.append(sheetHead, options, actions);
  sheet.append(f);

  const open = button('Фильтры', () => {
    for (const select of options.querySelectorAll('select')) select.value = state[select.name];
    sheet.showModal();
  }, 'registry-open-filters');
  open.id = 'registry-filters';
  open.setAttribute('aria-haspopup', 'dialog');
  open.setAttribute('aria-controls', sheet.id);
  open.setAttribute('aria-label', 'Фильтры');
  sheet.addEventListener('close', () => {
    if (open.isConnected) open.focus({ preventScroll: true });
  });
  const active = ['status', 'priority', 'assignee', 'due'].filter((key) => state[key]).length;
  if (active) {
    const indicator = h('span', String(active), 'registry-filter-count');
    indicator.setAttribute('aria-hidden', 'true');
    open.append(indicator);
    open.title = 'Активных условий: ' + active;
  }
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    sheet.close();
    changeFilters(values(f), 'registry-filters');
  });
  const searchRow = h('div', '', 'registry-search-row');
  searchRow.append(search, open);
  toolbar.append(searchRow);
  if (!archive) toolbar.append(quick);
  toolbar.append(sheet);
  const resultHead = h('header', '', 'registry-results-head');
  const resultTitle = h('h2', archive ? 'В архиве' : 'Заказы');
  resultTitle.id = 'registry-results-heading';
  resultHead.append(resultTitle, h('span', String(data.total), 'registry-result-total'));
  if (deadlines) resultHead.append(link('Сроки этапов →', '/stage-deadlines', 'registry-stage-link'));
  panel.append(resultHead);
  if (data.items.length) panel.append(ordersTable(data.items), orderCards(data.items));
  else
    panel.append(
      empty(
        'Ничего не найдено',
        'Измените условия или сбросьте фильтры.',
        button('Сбросить фильтры', () => {
          write('list:' + path, {});
          go(path);
        }),
      ),
    );
  panel.append(
    pageControls(data, (page) => {
      const next = { ...state, page };
      write('list:' + path, next);
      go(queryURL(path, next));
    }),
  );
  main.append(toolbar, panel);
}

async function stageDeadlines(seq) {
  const params = new URLSearchParams(location.search);
  const path = '/stage-deadlines';
  const windowSize = params.get('due') === 'week' ? 'week' : 'overdue';
  const pagination = { due: windowSize, page: params.get('page') || '1', size: '10' };
  title(
    'Сроки этапов',
    'Незавершённые работы по открытым заказам.',
    link('Сроки заказов', '/deadlines', 'button'),
  );
  const data = await api('/stage-deadlines?' + new URLSearchParams(pagination));
  if (seq !== sequence) return;
  if (String(data.page) !== pagination.page) {
    history.replaceState({}, '', queryURL(path, { due: windowSize, page: data.page }));
  }

  const agenda = h('section', '', 'stage-agenda');
  const toolbar = h('div', '', 'agenda-toolbar');
  const quick = h('nav', '', 'agenda-periods');
  quick.setAttribute('aria-label', 'Быстрый отбор этапов');
  for (const [due, label] of [
    ['overdue', 'Просроченные'],
    ['week', 'Ближайшие 7 дней'],
  ]) {
    const id = 'stage-filter-' + due;
    const choice = button(label, () => go(queryURL(path, { due }), false, id), 'agenda-period');
    choice.id = id;
    choice.setAttribute('aria-pressed', String(windowSize === due));
    quick.append(choice);
  }
  toolbar.append(quick, h('span', 'Всего: ' + data.total, 'agenda-count'));
  agenda.append(toolbar);

  const dates = new Map();
  for (const stage of data.items) {
    if (!dates.has(stage.due_date)) dates.set(stage.due_date, []);
    dates.get(stage.due_date).push(stage);
  }
  for (const [day, stages] of dates) {
    const group = h('section', '', 'agenda-day'),
      head = h('div', '', 'agenda-day-heading'),
      heading = h('h2'),
      due = h('time', date(day)),
      list = h('ul', '', 'stage-due-list');
    due.dateTime = day;
    heading.id = 'agenda-day-' + day;
    heading.append(due);
    group.setAttribute('aria-labelledby', heading.id);
    head.append(heading);
    if (windowSize === 'overdue') head.append(h('span', 'Просрочено', 'agenda-overdue'));
    for (const stage of stages) {
      const row = h('li'),
        work = h('div', '', 'stage-due-work'),
        task = link(stage.title, `/orders/${stage.order_id}#stage-${stage.id}`, 'order-title');
      work.append(task, h('span', stage.order_code + ' · ' + stage.order_title, 'sub'));
      row.append(
        work,
        badge(stage.status, true),
        h('span', stage.assignee_name || 'Не назначен', 'stage-assignee'),
      );
      list.append(row);
    }
    group.append(head, list);
    agenda.append(group);
  }
  if (!dates.size) agenda.append(empty('Нет этапов в этом списке', 'Выберите другой период.'));
  agenda.append(pageControls(data, (page) => go(queryURL(path, { due: windowSize, page }))));
  main.append(agenda);
}
const backURL = () => read('return-list', '/orders');
async function editor(seq, id) {
  const item = id ? await api('/orders/' + id) : null;
  if (seq !== sequence) return;
  if (item && !item.permissions.edit)
    throw Object.assign(Error('Эта карточка доступна только для чтения.'), { status: 403 });
  const draftKey = 'draft:' + (id || 'new'),
    base = item || {
      title: '',
      address: '',
      client_id: '',
      start_date: localDay(0),
      due_date: localDay(14),
      priority: 'normal',
      assignee_id: '',
      stages: 'Подготовка площадки\nОсновные работы\nПриёмка результата',
    },
    draft = read(draftKey, null),
    data = { ...base, ...draft };
  title(
    id ? 'Изменить заказ' : 'Новый заказ',
    'Обязательные поля отмечены звёздочкой.',
  );
  main.append(link('← Назад к реестру', backURL(), 'back'));
  const f = h('form', '', 'panel editor');
  formError(f);
  const grid = h('div', '', 'form-grid');
  const titleInput = addField(grid, 'Название работ *', 'title', 'text', data.title);
  titleInput.maxLength = 100;
  titleInput.placeholder = 'Например, отделка учебного офиса';
  addField(grid, 'Демо-заказчик *', 'client_id', 'select', data.client_id, [
    ['', 'Выберите заказчика'],
    ...refs.clients.map((x) => [x.id, x.name + ' · ' + x.code]),
  ]);
  const address = addField(grid, 'Адрес объекта *', 'address', 'text', data.address);
  address.maxLength = 180;
  address.placeholder = 'Учебный город, Тестовая улица, участок';
  addField(grid, 'Начало по плану *', 'start_date', 'date', data.start_date);
  addField(grid, 'Срок сдачи *', 'due_date', 'date', data.due_date);
  addField(grid, 'Приоритет *', 'priority', 'select', data.priority, [
    ['normal', 'Обычный'],
    ['high', 'Высокий'],
  ]);
  if (auth.user.role === 'manager')
    addField(grid, 'Ответственный', 'assignee_id', 'select', data.assignee_id, [
      ['', 'Пока не назначен'],
      ...refs.users.filter((x) => x.role === 'dispatcher').map((x) => [x.id, x.name]),
    ]);
  else {
    const note = h('div', '', 'field info-field');
    note.append(h('span', 'Ответственный'), h('strong', auth.user.name));
    grid.append(note);
  }
  if (!id) {
    const stages = addField(
      grid,
      'Этапы работ * · один на строку',
      'stages',
      'textarea',
      data.stages,
    );
    stages.rows = 3;
    stages.closest('label').classList.add('wide');
  }
  const why = addField(
    grid,
    id ? 'Причина изменения *' : 'Основание заказа *',
    'reason',
    'textarea',
    data.reason || '',
  );
  why.rows = 2;
  why.maxLength = 600;
  why.closest('label').classList.add('wide');
  for (const [label, names] of [
    ['01 · Объект', ['title', 'client_id', 'address']],
    ['02 · План и ответственность', ['start_date', 'due_date', 'priority', 'assignee_id']],
    ['03 · Этапы и основание', ['stages', 'reason']],
  ]) {
    const group = h('fieldset'),
      legend = h('legend', label),
      section = h('div', '', 'form-grid');
    group.append(legend, section);
    for (const name of names) {
      const input = grid.querySelector('[name="' + name + '"]');
      if (input) section.append(input.closest('label'));
    }
    if (label.startsWith('02') && grid.querySelector('.info-field'))
      section.append(grid.querySelector('.info-field'));
    if (section.children.length) f.append(group);
  }
  grid.remove();
  const actions = h('div', '', 'form-actions'),
    save = h('button', id ? 'Сохранить изменения' : 'Создать заказ', 'primary');
  save.type = 'submit';
  actions.append(
    save,
    link('Отменить', backURL(), 'button'),
    button(
      'Сбросить черновик',
      () => {
        if (confirm('Удалить только несохранённый ввод этой формы?')) {
          sessionStorage.removeItem(key(draftKey));
          render();
        }
      },
      'text-button',
    ),
  );
  f.append(actions);
  f.addEventListener('input', () => write(draftKey, values(f)));
  f.addEventListener('change', () => write(draftKey, values(f)));
  submit(f, async (x) => {
    const payload = {
      ...x,
      ...(id ? { version: item.version } : { stages: x.stages.split('\n') }),
    };
    const result = await api('/orders' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', payload);
    sessionStorage.removeItem(key(draftKey));
    go('/orders/' + result.id);
    toast(id ? 'Изменения сохранены' : 'Заказ создан');
  });
  if (draft) f.prepend(h('p', 'Восстановлен несохранённый ввод этой вкладки.', 'draft-note'));
  main.append(f);
}
const modalDrafts = {
  get: (k) => read('modal:' + k, null),
  set: (k, v) => write('modal:' + k, v),
  delete: (k) => sessionStorage.removeItem(key('modal:' + k)),
};
function modal(label, keyName, build, send) {
  dialog.replaceChildren();
  const f = h('form', '', 'dialog-form'),
    head = h('div', '', 'dialog-head');
  head.append(h('h2', label));
  head.firstChild.id = 'dialog-title';
  const close = button('×', () => dialog.close(), 'icon-button');
  close.setAttribute('aria-label', 'Закрыть окно');
  head.append(close);
  f.append(head);
  formError(f);
  build(f);
  const why = addField(
    f,
    'Причина / запись *',
    'reason',
    'textarea',
    modalDrafts.get(keyName)?.reason || '',
  );
  why.rows = 3;
  why.maxLength = 600;
  const draft = modalDrafts.get(keyName);
  if (draft)
    for (const [k, v] of Object.entries(draft))
      if (f.elements.namedItem(k)) f.elements.namedItem(k).value = v;
  const actions = h('div', '', 'dialog-actions'),
    save = h('button', 'Подтвердить', 'primary');
  save.type = 'submit';
  actions.append(
    button('Отмена', () => dialog.close()),
    save,
  );
  f.append(actions);
  f.addEventListener('input', () => modalDrafts.set(keyName, values(f)));
  f.addEventListener('change', () => modalDrafts.set(keyName, values(f)));
  submit(f, async (x) => {
    await send(x);
    modalDrafts.delete(keyName);
    dialog.close();
    await render();
    toast('Действие сохранено в журнале');
  });
  dialog.append(f);
  dialog.showModal();
  f.querySelector('input,select,textarea')?.focus();
}
function eventList(items) {
  const list = h('ol', '', 'timeline');
  for (const e of items) {
    const li = h('li');
    li.append(
      h('small', new Date(e.created_at).toLocaleString('ru-RU')),
      h('strong', ACTIONS[e.action] || e.action),
      h('p', e.reason),
      h('span', e.actor_name, 'muted'),
    );
    try {
      const d = JSON.parse(e.details);
      if (d.from && d.to)
        li.append(
          h(
            'p',
            (STATES[d.from] || STAGES[d.from] || d.from) +
              ' → ' +
              (STATES[d.to] || STAGES[d.to] || d.to),
            'transition',
          ),
        );
    } catch {}
    list.append(li);
  }
  return list;
}
async function detail(seq, id) {
  const o = await api('/orders/' + id);
  if (seq !== sequence) return;
  main.append(link('← Вернуться к списку', backURL(), 'back'));
  document.title = o.title + ' — СтройЗаказ';
  const passport = h('section', '', 'order-passport'),
    intro = h('div', '', 'passport-intro'),
    identity = h('div', '', 'passport-identity'),
    labels = h('div', '', 'passport-labels'),
    heading = h('h1', o.title),
    actions = h('div', '', 'passport-actions');
  heading.id = 'order-heading';
  passport.setAttribute('aria-labelledby', heading.id);
  labels.append(h('span', o.code, 'code'), badge(o.status));
  if (o.overdue) labels.append(h('span', 'Срок истёк', 'badge overdue'));
  if (o.archived_at) labels.append(h('span', 'В архиве', 'badge'));
  identity.append(labels, heading, h('p', o.address, 'passport-address'));
  if (o.permissions.edit)
    actions.append(link('Изменить заказ', '/orders/' + id + '/edit', 'button'));
  if (o.permissions.status.length)
    actions.append(
      button(
        'Изменить статус',
        () =>
          modal(
            'Изменить статус',
            id + ':status',
            (f) =>
              addField(
                f,
                'Новый статус',
                'status',
                'select',
                o.permissions.status[0],
                o.permissions.status.map((s) => [s, STATES[s]]),
              ),
            (x) => api('/orders/' + id + '/status', 'POST', { ...x, version: o.version }),
          ),
        'primary',
      ),
    );
  for (const [allowed, label, method, suffix] of [
    [o.permissions.archive, 'Архивировать', 'DELETE', ''],
    [o.permissions.restore, 'Восстановить', 'POST', '/restore'],
  ])
    if (allowed)
      actions.append(
        button(label, () =>
          modal(
            label + ' заказ',
            id + suffix,
            (f) =>
              f.append(
                h(
                  'p',
                  suffix
                    ? 'Заказ вернётся в прежнем статусе. История сохранится.'
                    : 'Заказ будет скрыт из рабочего реестра и сводки. Данные и история сохранятся.',
                  'muted',
                ),
              ),
            (x) => api('/orders/' + id + suffix, method, { ...x, version: o.version }),
          ),
        ),
      );
  intro.append(identity);
  if (actions.childElementCount) intro.append(actions);
  const info = h('dl', '', 'passport-grid');
  for (const [name, value, isDate] of [
    ['Заказчик', o.client_name],
    ['Ответственный', o.assignee_name || 'Пока не назначен'],
    ['Начало', o.start_date, true],
    ['Срок сдачи', o.due_date, true],
  ]) {
    const block = h('div'),
      fact = h('dd');
    if (isDate) {
      const time = h('time', date(value));
      time.dateTime = value;
      fact.append(time);
    } else {
      fact.textContent = value;
    }
    if (name === 'Заказчик') fact.append(h('small', o.client_code));
    block.append(h('dt', name), fact);
    info.append(block);
  }
  passport.append(intro, info);
  main.append(passport);
  const layout = h('div', '', 'detail-grid order-detail-layout'),
    work = h('section', '', 'panel stages-panel'),
    head = h('div', '', 'panel-head'),
    progress = h('progress'),
    workTitle = h('div', '', 'stage-title');
  progress.max = Math.max(1, o.stage_total);
  progress.value = o.stage_done;
  progress.setAttribute('aria-label', 'Выполненные этапы');
  workTitle.append(
    h('h2', 'Этапы работ'),
    h('p', 'Выполнено ' + o.stage_done + ' из ' + o.stage_total, 'muted'),
    progress,
  );
  head.append(workTitle);
  if (o.permissions.edit)
    head.append(
      button('+ Этап', () =>
        modal(
          'Добавить этап',
          id + ':addstage',
          (f) => {
            addField(f, 'Название этапа', 'title', 'text', '');
            addField(f, 'Срок этапа', 'due_date', 'date', o.due_date);
          },
          (x) => api('/orders/' + id + '/stages', 'POST', { ...x, version: o.version }),
        ),
      ),
    );
  work.append(head);
  for (const [index, st] of o.stages.entries()) {
    const card = h('article', '', 'stage ' + st.status);
    card.id = 'stage-' + st.id;
    card.tabIndex = -1;
    const copy = h('div', '', 'stage-copy'),
      meta = h('div', '', 'stage-meta'),
      due = h('time', 'Срок ' + date(st.due_date));
    due.dateTime = st.due_date;
    meta.append(badge(st.status, true), due);
    copy.append(h('h3', st.title), meta);
    card.append(h('span', st.status === 'done' ? '✓' : String(index + 1), 'stage-number'), copy);
    if (o.permissions.edit) {
      const controls = h('div', '', 'stage-actions'),
        edit = button('Изменить', () =>
          modal(
            'Изменить этап',
            id + ':stage:' + st.id,
            (f) => {
              addField(f, 'Название этапа', 'title', 'text', st.title);
              addField(f, 'Срок этапа', 'due_date', 'date', st.due_date);
              const state = addField(
                f,
                'Выполнение',
                'status',
                'select',
                st.status,
                Object.entries(STAGES),
              );
              for (const option of state.options) {
                const target = option.value,
                  priorDone = o.stages.slice(0, index).every((x) => x.status === 'done'),
                  laterPending = o.stages.slice(index + 1).every((x) => x.status === 'pending');
                option.disabled =
                  target !== st.status &&
                  !(
                    o.status === 'active' &&
                    ((st.status === 'pending' && target === 'doing' && priorDone) ||
                      (st.status === 'doing' && target === 'done') ||
                      (auth.user.role === 'manager' && target === 'pending' && laterPending))
                  );
              }
              if (o.status !== 'active')
                f.append(h('p', 'Для выполнения этапов переведите заказ в работу.', 'muted'));
            },
            (x) => api('/orders/' + id + '/stages/' + st.id, 'PUT', { ...x, version: o.version }),
          ),
        );
      edit.setAttribute('aria-label', 'Изменить этап ' + st.title);
      controls.append(edit);
      if (st.status === 'pending' && o.stages.length > 1) {
        const remove = button(
          'Удалить',
          () =>
            modal(
              'Удалить не начатый этап',
              id + ':remove:' + st.id,
              (f) => f.append(h('p', st.title + '. Удаление этапа останется в журнале.', 'muted')),
              (x) =>
                api('/orders/' + id + '/stages/' + st.id, 'DELETE', { ...x, version: o.version }),
            ),
          'text-button',
        );
        remove.setAttribute('aria-label', 'Удалить этап ' + st.title);
        controls.append(remove);
      }
      card.append(controls);
    }
    work.append(card);
  }
  if (!o.permissions.edit) work.append(h('p', 'Карточка доступна только для чтения.', 'read-only'));
  const history = h('details', '', 'panel history-panel'),
    hh = h('summary', '', 'panel-head'),
    historyBody = h('div', '', 'history-body'),
    wide = matchMedia('(min-width: 900px)'),
    layoutHistory = () => (history.open = wide.matches);
  layoutHistory();
  wide.addEventListener('change', layoutHistory);
  filterLayoutCleanup = () => wide.removeEventListener('change', layoutHistory);
  hh.append(h('h2', 'История заказа'));
  historyBody.append(eventList(o.events));
  if (o.permissions.edit)
    historyBody.append(
      button('+ Запись', () =>
        modal(
          'Добавить запись',
          id + ':note',
          (f) =>
            f.append(
              h('p', 'Кратко зафиксируйте результат разговора или договорённость.', 'muted'),
            ),
          (x) => api('/orders/' + id + '/notes', 'POST', { ...x, version: o.version }),
        ),
      ),
    );
  history.append(hh, historyBody);
  layout.append(work, history);
  main.append(layout);
}
async function overview(seq) {
  const [data, risks] = await Promise.all([
    api('/overview'),
    api('/orders?due=overdue&sort=due&size=10&page=1'),
  ]);
  if (seq !== sequence) return;
  title('Команда и контроль сроков');
  main.append(kpis(data.kpi));
  const grid = h('div', '', 'manager-layout'),
    risk = h('section', '', 'panel priority-panel'),
    riskHead = h('div', '', 'panel-head'),
    riskList = h('ul', '', 'manager-priorities');
  riskHead.append(
    h('h2', 'Требуют внимания'),
    link('Все просрочки →', '/deadlines', 'button'),
  );
  risk.append(riskHead);
  for (const order of risks.items) {
    const row = h('li'),
      identity = h('div', '', 'priority-order'),
      due = h('time', date(order.due_date), 'priority-due');
    due.dateTime = order.due_date;
    identity.append(
      h('span', order.code, 'code'),
      link(order.title, '/orders/' + order.id, 'order-title'),
      h('span', order.assignee_name || 'Не назначен', 'sub'),
    );
    const status = h('div', '', 'priority-status');
    status.append(due, badge(order.status));
    row.append(identity, status);
    riskList.append(row);
  }
  risk.append(
    risks.items.length
      ? riskList
      : empty('Просроченных заказов нет', 'Проверьте ближайшие сроки в календаре.'),
  );
  const context = h('div', '', 'manager-context'),
    load = h('section', '', 'panel'),
    loadHead = h('div', '', 'panel-head'),
    loadList = h('ul', '', 'manager-load');
  loadHead.append(
    h('h2', 'Нагрузка диспетчеров'),
    h('span', data.unassigned + ' без назначения', 'muted'),
  );
  load.append(loadHead, loadList);
  const max = Math.max(1, ...data.workload.map((x) => x.total));
  for (const item of data.workload) {
    const row = h('li'),
      profile = h('div', '', 'load-profile'),
      p = h('progress');
    p.max = max;
    p.value = item.total;
    p.setAttribute('aria-label', item.name + ': ' + item.total + ' заказов');
    profile.append(h('strong', item.name), h('span', 'Заказов: ' + item.total));
    row.append(profile, p, h('p', 'Просрочено: ' + item.overdue, 'muted'));
    loadList.append(row);
  }
  const statuses = h('section', '', 'panel'),
    statusesHead = h('div', '', 'panel-head'),
    statusesList = h('ul', '', 'manager-statuses');
  statusesHead.append(h('h2', 'По состояниям'));
  for (const s of data.statuses) {
    const row = h('li');
    row.append(badge(s.status), h('strong', String(s.count)));
    statusesList.append(row);
  }
  statuses.append(statusesHead, statusesList);
  context.append(load, statuses);
  grid.append(risk, context);
  main.append(grid);
}
async function audit(seq) {
  const params = new URLSearchParams(location.search),
    state = { action: params.get('action') || '', page: params.get('page') || 1, size: 10 },
    data = await api('/events?' + new URLSearchParams(state));
  if (seq !== sequence) return;
  title(
    'Изменения и решения',
    'События записываются сервером вместе с изменением карточки.',
  );
  const panel = h('section', '', 'panel'),
    f = h('form', '', 'audit-filters');
  addField(f, 'Тип события', 'action', 'select', state.action, [
    ['', 'Все события'],
    ...Object.entries(ACTIONS),
  ]);
  const group = h('div', '', 'filter-actions'),
    apply = h('button', 'Применить', 'primary');
  apply.type = 'submit';
  group.append(
    apply,
    button('Сбросить', () => go('/audit')),
  );
  f.append(group);
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    go(queryURL('/audit', { ...state, action: values(f).action, page: 1 }));
  });
  panel.append(f);
  if (!data.items.length)
    panel.append(
      empty(
        'Таких событий пока нет',
        'Выберите другой тип или сбросьте фильтр.',
        button('Сбросить фильтр', () => go('/audit')),
      ),
    );
  else {
    const table = h('table', '', 'audit-table'),
      thead = h('thead'),
      tr = h('tr');
    for (const t of ['Время', 'Событие', 'Заказ', 'Причина / запись', 'Сотрудник'])
      tr.append(h('th', t));
    thead.append(tr);
    const tbody = h('tbody');
    for (const e of data.items) {
      const r = h('tr');
      for (const [label, value] of [
        ['Время', new Date(e.created_at).toLocaleString('ru-RU')],
        ['Событие', ACTIONS[e.action]],
        ['Заказ', e.order_id],
        ['Причина', e.reason],
        ['Сотрудник', e.actor_name],
      ]) {
        const td = h('td');
        td.dataset.label = label;
        if (label === 'Заказ' && value)
          td.append(link('ПР-' + String(value).padStart(4, '0'), '/orders/' + value));
        else td.textContent = value || 'Сессия';
        r.append(td);
      }
      tbody.append(r);
    }
    table.append(thead, tbody);
    panel.append(table);
  }
  panel.append(pageControls(data, (page) => go(queryURL('/audit', { ...state, page }))));
  main.append(panel);
}
function guide() {
  title(
    'Один заказ — понятный маршрут',
    'Начинайте с назначения и плана, завершайте по выполненным этапам.',
  );
  const grid = h('div', '', 'guide-grid');
  for (const [n, t, text] of [
    [
      '01',
      'Создайте и назначьте',
      'Укажите заказчика, вымышленный адрес, начало, срок и этапы. Диспетчер создаёт заказ на себя; руководитель может выбрать ответственного.',
    ],
    [
      '02',
      'Запустите работы',
      'Новый → Запланирован → В работе. Для запуска нужен диспетчер. Этапы выполняются последовательно: Не начат → Выполняется → Выполнен.',
    ],
    [
      '03',
      'Контролируйте срок',
      'Просрочен активный заказ со сроком раньше текущего календарного дня сервера. Ближайшие 7 дней включают сегодняшний. Завершённые, отменённые и архивные исключаются.',
    ],
    [
      '04',
      'Зафиксируйте решение',
      'Любое изменение требует причины. Ожидание согласования отмечайте приостановкой. Для завершения выполните все этапы. Отмену и повторное открытие делает руководитель.',
    ],
    [
      '05',
      'Сохраните историю',
      'Архивировать можно завершённый или отменённый заказ. Это скрытие из рабочей очереди, без удаления данных. Восстановление возвращает прежний статус. Не начатые этапы удаляются отдельно с записью в журнале.',
    ],
    [
      '06',
      'Работайте без потерь',
      'При конфликте версии введённая причина остаётся в окне. Закройте его и обновите карточку. Черновик формы сохраняется в текущей вкладке; явный сброс удаляет только несохранённый ввод.',
    ],
  ]) {
    const c = h('article', '', 'panel guide-card');
    c.append(h('span', n, 'eyebrow'), h('h2', t), h('p', text));
    grid.append(c);
  }
  main.append(grid);
}
function login() {
  document.title = 'Вход — СтройЗаказ';
  const shell = h('div', '', 'login-shell'),
    artwork = h('div', '', 'login-artwork'),
    panel = h('section', '', 'login-credentials'),
    heading = h('h1', 'Вход'),
    brand = h('div', '', 'login-brandmark'),
    img = h('img');
  artwork.setAttribute('aria-hidden', 'true');
  heading.id = 'login-title';
  panel.setAttribute('aria-labelledby', heading.id);
  img.src = '/mark.svg';
  img.alt = '';
  brand.append(img, h('strong', 'СтройЗаказ'));
  panel.append(heading);
  const f = h('form');
  formError(f);
  const loginInput = addField(f, 'Логин', 'login', 'email', ''),
    password = addField(f, 'Пароль', 'password', 'password', '');
  loginInput.autocomplete = 'username';
  password.autocomplete = 'current-password';
  const show = button(
    'Показать пароль',
    () => {
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      show.textContent = visible ? 'Скрыть пароль' : 'Показать пароль';
      show.setAttribute('aria-pressed', String(visible));
    },
    'text-button',
  );
  show.setAttribute('aria-pressed', 'false');
  f.append(show);
  const b = h('button', 'Войти', 'primary');
  b.type = 'submit';
  f.append(b);
  submit(f, async (x) => {
    if (!x.login || !x.password)
      throw Object.assign(Error('Заполните логин и пароль.'), {
        fields: {
          login: !x.login ? 'Укажите логин.' : '',
          password: !x.password ? 'Укажите пароль.' : '',
        },
      });
    auth = await api('/login', 'POST', x);
    refs = await api('/refs');
    const target = sessionStorage.getItem('prorab-return');
    sessionStorage.removeItem('prorab-return');
    go(
      target && /^\/(?:orders|deadlines|stage-deadlines|overview|archive|audit|guide)(?:[/?]|$)/.test(target)
        ? target
        : '/orders',
      true,
    );
  });
  const demos = h('div', '', 'login-demo'),
    demoRoles = h('div', '', 'login-demo-roles');
  demos.append(
    h('strong', 'Демонстрационный доступ'),
    h('p', 'Выберите роль, затем нажмите «Войти».'),
    demoRoles,
  );
  for (const [role, login] of [
    ['Диспетчер', 'dispatcher@prorab.test'],
    ['Руководитель', 'manager@prorab.test'],
  ])
    demoRoles.append(
      button(role, () => {
        loginInput.value = login;
        password.value = 'Prorab-demo-2026!';
        loginInput.focus();
      }),
    );
  panel.append(
    f,
    demos,
    h('p', 'Объекты, заказчики и сотрудники в демоданных вымышлены.', 'login-data-note'),
  );
  shell.append(artwork, brand, panel);
  main.append(shell);
  loginInput.focus();
}
async function render(focusId) {
  filterLayoutCleanup?.();
  filterLayoutCleanup = null;
  const seq = ++sequence,
    path = location.pathname;
  main.replaceChildren();
  shell();
  const loader = h('div', 'Загрузка рабочего пространства…', 'loading');
  loader.setAttribute('role', 'status');
  main.append(loader);
  main.setAttribute('aria-busy', 'true');
  try {
    if (!auth.user) {
      if (path !== '/login') {
        sessionStorage.setItem(
          'prorab-return',
          path === '/' ? '/orders' : path + location.search + location.hash,
        );
        history.replaceState({}, '', '/login');
      }
      loader.remove();
      login();
      return;
    }
    if (path === '/login' || path === '/') return go('/orders', true);
    if (!refs) refs = await api('/refs');
    if (seq !== sequence) return;
    loader.remove();
    if (['/orders', '/deadlines', '/archive'].includes(path)) await registry(seq, path);
    else if (path === '/stage-deadlines') await stageDeadlines(seq);
    else if (path === '/orders/new') await editor(seq);
    else if (/^\/orders\/\d+\/edit$/.test(path)) await editor(seq, Number(path.split('/')[2]));
    else if (/^\/orders\/\d+$/.test(path)) await detail(seq, Number(path.split('/')[2]));
    else if (path === '/overview') await overview(seq);
    else if (path === '/audit') await audit(seq);
    else if (path === '/guide') guide();
    else
      main.append(
        empty(
          'Страница не найдена',
          'Откройте реестр заказов.',
          link('К заказам', '/orders', 'button primary'),
        ),
      );
  } catch (e) {
    if (seq === sequence) {
      loader.remove();
      errorPanel(e);
    }
  } finally {
    if (seq === sequence) {
      main.removeAttribute('aria-busy');
      if (auth.user) {
        const stage =
          /^#stage-\d+$/.test(location.hash) && document.getElementById(location.hash.slice(1));
        const filter = typeof focusId === 'string' && document.getElementById(focusId);
        if (stage) stage.focus();
        else (filter || main).focus({ preventScroll: true });
      }
    }
  }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (
    !a ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    a.target ||
    a.origin !== location.origin ||
    a.getAttribute('href')?.startsWith('#')
  )
    return;
  e.preventDefault();
  if (
    /^\/orders\/\d+$/.test(a.pathname) &&
    ['/orders', '/archive', '/deadlines', '/stage-deadlines', '/overview'].includes(location.pathname)
  )
    write('return-list', location.pathname + location.search);
  go(a.pathname + a.search + a.hash);
});
addEventListener('popstate', render);
try {
  auth = await api('/session');
} catch (e) {
  toast(e.message);
}
await render();
