import { mkdirSync, writeFileSync } from 'node:fs';
const out = new URL('./', import.meta.url);
mkdirSync(new URL('design/', out), { recursive: true });
const statuses = ['new', 'planned', 'active', 'paused', 'completed', 'cancelled'],
  stageStates = ['pending', 'doing', 'done'],
  actions = [
    'created',
    'edited',
    'status',
    'stage_added',
    'stage_changed',
    'stage_removed',
    'archived',
    'restored',
    'note',
    'login',
    'logout',
  ];
const ref = (n) => ({ $ref: '#/components/schemas/' + n }),
  obj = (properties, required = []) => ({
    type: 'object',
    properties,
    ...(required.length ? { required } : {}),
  }),
  str = (extra = {}) => ({ type: 'string', ...extra }),
  int = (extra = {}) => ({ type: 'integer', ...extra });
const schemas = {
  Error: obj({ error: str(), fields: { type: 'object', additionalProperties: str() } }, ['error']),
  User: obj(
    {
      id: int(),
      login: str({ format: 'email' }),
      name: str(),
      role: str({ enum: ['dispatcher', 'manager'] }),
    },
    ['id', 'login', 'name', 'role'],
  ),
  Stage: obj(
    {
      id: int(),
      order_id: int(),
      position: int({ minimum: 1 }),
      title: str({ minLength: 3, maxLength: 100 }),
      due_date: str({ format: 'date' }),
      status: str({ enum: stageStates }),
      completed_at: { type: ['integer', 'null'] },
    },
    ['id', 'order_id', 'position', 'title', 'due_date', 'status'],
  ),
  Event: obj(
    {
      id: int(),
      order_id: { type: ['integer', 'null'] },
      actor_id: int(),
      actor_name: str(),
      action: str({ enum: actions }),
      reason: str(),
      details: str({ description: 'JSON-снимок изменений' }),
      created_at: int({ description: 'Unix milliseconds' }),
    },
    ['id', 'actor_id', 'action', 'reason', 'created_at'],
  ),
};
const orderFields = {
  id: int(),
  code: str(),
  title: str({ minLength: 5, maxLength: 100 }),
  address: str({ minLength: 8, maxLength: 180 }),
  client_id: int({ minimum: 1 }),
  client_name: str(),
  client_code: str(),
  start_date: str({ format: 'date' }),
  due_date: str({ format: 'date' }),
  priority: str({ enum: ['normal', 'high'] }),
  status: str({ enum: statuses }),
  assignee_id: { type: ['integer', 'null'] },
  assignee_name: { type: ['string', 'null'] },
  version: int({ minimum: 1 }),
  archived_at: { type: ['integer', 'null'] },
  created_at: int(),
  updated_at: int(),
  created_by: int(),
  stage_total: int(),
  stage_done: int(),
  overdue: { type: 'boolean' },
};
schemas.Order = obj(orderFields, [
  'id',
  'title',
  'client_id',
  'start_date',
  'due_date',
  'priority',
  'status',
  'version',
]);
schemas.Detail = {
  allOf: [
    ref('Order'),
    obj(
      {
        stages: { type: 'array', items: ref('Stage') },
        events: { type: 'array', items: ref('Event') },
        permissions: obj({
          edit: { type: 'boolean' },
          status: { type: 'array', items: str({ enum: statuses }) },
          archive: { type: 'boolean' },
          restore: { type: 'boolean' },
        }),
      },
      ['stages', 'events', 'permissions'],
    ),
  ],
};
schemas.Change = obj(
  { version: int({ minimum: 1 }), reason: str({ minLength: 8, maxLength: 600 }) },
  ['version', 'reason'],
);
schemas.OrderInput = obj(
  Object.fromEntries(
    ['title', 'address', 'client_id', 'start_date', 'due_date', 'priority', 'assignee_id'].map(
      (k) => [k, orderFields[k]],
    ),
  ),
  ['title', 'address', 'client_id', 'start_date', 'due_date', 'priority'],
);
schemas.Create = {
  allOf: [
    ref('OrderInput'),
    obj(
      {
        reason: str({ minLength: 8, maxLength: 600 }),
        stages: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          items: str({ minLength: 3, maxLength: 100 }),
        },
      },
      ['reason', 'stages'],
    ),
  ],
};
schemas.Update = { allOf: [ref('OrderInput'), ref('Change')] };
schemas.StageInput = {
  allOf: [
    ref('Change'),
    obj(
      {
        title: schemas.Stage.properties.title,
        due_date: schemas.Stage.properties.due_date,
        status: str({ enum: stageStates }),
      },
      ['title', 'due_date'],
    ),
  ],
};
schemas.List = obj(
  {
    items: { type: 'array', items: ref('Order') },
    total: int(),
    page: int(),
    pages: int(),
    size: int(),
    sort: str(),
    kpi: obj({ active: int(), overdue: int(), week: int(), completed: int() }),
  },
  ['items', 'total', 'page', 'pages'],
);
const dueWindow = str({ enum: ['overdue', 'week'], default: 'overdue' });
const stageDeadlineFields = {
  id: int(),
  order_id: int(),
  position: int({ minimum: 1 }),
  title: str(),
  due_date: str({ format: 'date' }),
  status: str({ enum: ['pending', 'doing'] }),
  order_title: str(),
  order_code: str(),
  assignee_id: { type: ['integer', 'null'] },
  assignee_name: { type: ['string', 'null'] },
  overdue: { type: 'boolean' },
};
schemas.StageDeadline = obj(stageDeadlineFields, Object.keys(stageDeadlineFields));
schemas.StageDeadlines = obj(
  {
    items: { type: 'array', items: ref('StageDeadline') },
    total: int(),
    pages: int(),
    page: int(),
    size: int(),
    due: dueWindow,
  },
  ['items', 'total', 'pages', 'page', 'size', 'due'],
);
const paths = {},
  json = (s) => ({ 'application/json': { schema: s } }),
  errors = Object.fromEntries(
    [400, 401, 403, 404, 409, 429, 500].map((n) => [
      n,
      {
        description: {
          400: 'Неверные поля',
          401: 'Нужна сессия',
          403: 'Недостаточно прав или CSRF',
          404: 'Не найдено',
          409: 'Конфликт версии или бизнес-правило',
          429: 'Лимит входа',
          500: 'Ошибка сервера',
        }[n],
        content: json(ref('Error')),
      },
    ]),
  );
function endpoint(path, method, summary, schema, body, extra = {}) {
  const operation = {
    summary,
    operationId: method + '_' + path.replace(/\W+/g, '_'),
    responses: {
      ...errors,
      [method === 'post' && ['/api/orders', '/api/orders/{id}/stages'].includes(path) ? 201 : 200]:
        { description: 'Успешно', content: json(schema || obj({})) },
    },
    security: method === 'get' ? [{ sessionCookie: [] }] : [{ sessionCookie: [], csrf: [] }],
    ...extra,
  };
  if (path.includes('{id}'))
    operation.parameters = [
      ...(operation.parameters || []),
      { name: 'id', in: 'path', required: true, schema: int({ minimum: 1 }) },
    ];
  if (path.includes('{stageId}'))
    operation.parameters.push({
      name: 'stageId',
      in: 'path',
      required: true,
      schema: int({ minimum: 1 }),
    });
  if (body) operation.requestBody = { required: true, content: json(body) };
  (paths[path] ||= {})[method] = operation;
}
endpoint(
  '/api/health',
  'get',
  'Проверка готовности',
  obj({ ok: { type: 'boolean' }, app: { const: 'stroyzakaz' }, schema: { const: 1 } }),
  null,
  { security: [] },
);
endpoint(
  '/api/session',
  'get',
  'Текущая сессия',
  obj({ user: { anyOf: [ref('User'), { type: 'null' }] }, csrf: { type: ['string', 'null'] } }),
  null,
  { security: [] },
);
endpoint(
  '/api/login',
  'post',
  'Вход сотрудника',
  obj({ user: ref('User'), csrf: str() }),
  obj({ login: str({ format: 'email' }), password: str({ format: 'password', maxLength: 128 }) }, [
    'login',
    'password',
  ]),
  { security: [] },
);
endpoint('/api/logout', 'post', 'Выход', null, obj({}));
paths['/api/logout'].post.responses = { 204: { description: 'Сессия удалена' }, ...errors };
endpoint(
  '/api/refs',
  'get',
  'Справочники заказчиков и сотрудников',
  obj({
    clients: { type: 'array', items: obj({ id: int(), code: str(), name: str() }) },
    users: {
      type: 'array',
      items: obj({ id: int(), name: str(), role: str({ enum: ['dispatcher', 'manager'] }) }, [
        'id',
        'name',
        'role',
      ]),
    },
    statuses: { type: 'object' },
  }),
);
const query = (name, schema, description) => ({ name, in: 'query', schema, description });
endpoint(
  '/api/stage-deadlines',
  'get',
  'Сроки незавершённых этапов открытых заказов',
  ref('StageDeadlines'),
  null,
  {
    parameters: [
      query(
        'due',
        dueWindow,
        'overdue — раньше сегодняшней даты UTC; week — сегодня и следующие шесть дней',
      ),
      query('page', int({ minimum: 1, maximum: 10000, default: 1 }), 'Страница, не выше последней'),
      query('size', int({ enum: [10, 20], default: 10 }), 'Размер страницы'),
    ],
  },
);
endpoint('/api/orders', 'get', 'Реестр и фильтры', ref('List'), null, {
  parameters: [
    query('q', str({ maxLength: 100 }), 'Unicode-поиск по номеру, объекту, адресу и заказчику'),
    query('status', str({ enum: statuses }), 'Статус'),
    query('priority', str({ enum: ['normal', 'high'] }), 'Приоритет'),
    query('assignee', str(), 'ID диспетчера или none'),
    query(
      'due',
      str({ enum: ['overdue', 'week'] }),
      'week: сегодня..+6 дней; overdue: срок раньше сегодняшнего',
    ),
    query('archived', str({ enum: ['0', '1'], default: '0' }), '1 доступно только руководителю'),
    query(
      'sort',
      str({ enum: ['due', 'updated', 'priority'], default: 'due' }),
      'Стабильный порядок, вторичный ключ id',
    ),
    query(
      'page',
      int({ minimum: 1, maximum: 10000, default: 1 }),
      'Зажимается до последней страницы',
    ),
    query('size', int({ enum: [10, 20], default: 10 }), 'Размер страницы'),
  ],
});
endpoint('/api/orders', 'post', 'Создать заказ', ref('Detail'), ref('Create'));
endpoint('/api/orders/{id}', 'get', 'Карточка, этапы и история', ref('Detail'));
endpoint(
  '/api/orders/{id}',
  'put',
  'Изменить свой активный заказ или любой руководителю',
  ref('Detail'),
  ref('Update'),
);
endpoint(
  '/api/orders/{id}',
  'delete',
  'Архивировать завершённый или отменённый заказ (руководитель)',
  ref('Detail'),
  ref('Change'),
);
endpoint(
  '/api/orders/{id}/restore',
  'post',
  'Восстановить из архива (руководитель)',
  ref('Detail'),
  ref('Change'),
);
endpoint('/api/orders/{id}/status', 'post', 'Допустимый переход состояния', ref('Detail'), {
  allOf: [ref('Change'), obj({ status: str({ enum: statuses }) }, ['status'])],
});
endpoint(
  '/api/orders/{id}/notes',
  'post',
  'Добавить запись в историю',
  ref('Detail'),
  ref('Change'),
);
endpoint(
  '/api/orders/{id}/stages',
  'post',
  'Добавить не начатый этап',
  ref('Detail'),
  ref('StageInput'),
);
endpoint(
  '/api/orders/{id}/stages/{stageId}',
  'put',
  'Изменить данные или допустимое выполнение этапа',
  ref('Detail'),
  ref('StageInput'),
);
endpoint(
  '/api/orders/{id}/stages/{stageId}',
  'delete',
  'Удалить только не начатый этап, сохранив событие',
  ref('Detail'),
  ref('Change'),
);
endpoint(
  '/api/overview',
  'get',
  'Сводка руководителя',
  obj({
    kpi: { type: 'object' },
    workload: { type: 'array', items: { type: 'object' } },
    statuses: { type: 'array', items: { type: 'object' } },
    unassigned: int(),
  }),
);
endpoint(
  '/api/events',
  'get',
  'Общий журнал руководителя',
  obj({
    items: { type: 'array', items: ref('Event') },
    total: int(),
    page: int(),
    pages: int(),
    size: int(),
  }),
  null,
  {
    parameters: [
      query('action', str({ enum: actions }), 'Тип события'),
      query('page', int({ minimum: 1, maximum: 10000 }), 'Страница'),
      query('size', int({ enum: [10, 20] }), 'Размер'),
    ],
  },
);
writeFileSync(
  new URL('openapi.json', out),
  JSON.stringify(
    {
      openapi: '3.1.0',
      info: {
        title: 'СтройЗаказ — API',
        version: '1.0.0',
        description:
          'Локальный учебный реестр. Cookie8ч и CSRF; причины8–600символов, версии и бизнес-ограничения проверяются сервером. DELETE заказа — мягкий архив; DELETE не начатого этапа — физическое удаление с сохранением события.',
      },
      servers: [{ url: 'http://127.0.0.1:3003' }],
      paths,
      components: {
        securitySchemes: {
          sessionCookie: { type: 'apiKey', in: 'cookie', name: 'prorab' },
          csrf: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
        },
        schemas,
      },
    },
    null,
    2,
  ),
);
const entities = [
  {
    id: 'users',
    x: 40,
    y: 60,
    w: 300,
    h: 200,
    fields: ['id PK', 'login UNIQUE', 'name, role CHECK', 'password_hash'],
  },
  {
    id: 'sessions',
    x: 430,
    y: 60,
    w: 300,
    h: 175,
    fields: ['token_hash PK', 'user_id FK → users', 'csrf, expires'],
  },
  { id: 'clients', x: 820, y: 60, w: 300, h: 175, fields: ['id PK', 'code UNIQUE DEMO-*', 'name'] },
  {
    id: 'events',
    x: 40,
    y: 360,
    w: 300,
    h: 235,
    fields: [
      'id PK, order_id FK',
      'actor_id FK → users',
      'action CHECK, reason',
      'details JSON, created_at',
    ],
  },
  {
    id: 'orders',
    x: 430,
    y: 330,
    w: 340,
    h: 285,
    fields: [
      'id PK, client_id FK',
      'assignee_id, created_by FK',
      'title, address, priority',
      'start_date, due_date',
      'status, version, archived_at',
      'created_at, updated_at',
    ],
  },
  {
    id: 'stages',
    x: 820,
    y: 360,
    w: 300,
    h: 235,
    fields: [
      'id PK, order_id FK',
      'position, title, due_date',
      'status CHECK, completed_at',
      'UNIQUE(order_id, position)',
    ],
  },
];
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const edges = [
  ['users', 'sessions'],
  ['users', 'orders'],
  ['users', 'events'],
  ['clients', 'orders'],
  ['orders', 'stages'],
  ['orders', 'events'],
];
const connectors =
  '<g fill="none" stroke="#647d78" stroke-width="2.5" marker-end="url(#arrow)"><path d="M340 140H430"/><path d="M190 260V315H480V330"/><path d="M160 260V360"/><path d="M970 235V290H720V330"/><path d="M770 460H820"/><path d="M430 480H340"/></g><g font-family="Segoe UI,Arial" font-size="17" fill="#a74622"><text x="355" y="129">1 : N</text><text x="270" y="305">1 : N</text><text x="100" y="322">1 : N</text><text x="790" y="278">1 : N</text><text x="775" y="444">1 : N</text><text x="355" y="463">1 : N</text></g>';
const boxes = entities
  .map(
    (e) =>
      '<g><rect x="' +
      e.x +
      '" y="' +
      e.y +
      '" width="' +
      e.w +
      '" height="' +
      e.h +
      '" rx="12" fill="white" stroke="#a7bbb1" stroke-width="2"/><path d="M' +
      (e.x + 12) +
      ' ' +
      e.y +
      'H' +
      (e.x + e.w - 12) +
      'Q' +
      (e.x + e.w) +
      ' ' +
      e.y +
      ' ' +
      (e.x + e.w) +
      ' ' +
      (e.y + 12) +
      'V' +
      (e.y + 48) +
      'H' +
      e.x +
      'V' +
      (e.y + 12) +
      'Q' +
      e.x +
      ' ' +
      e.y +
      ' ' +
      (e.x + 12) +
      ' ' +
      e.y +
      '" fill="#183335"/><text x="' +
      (e.x + 18) +
      '" y="' +
      (e.y + 32) +
      '" fill="white" font-size="23" font-weight="700">' +
      e.id +
      '</text>' +
      e.fields
        .map(
          (f, i) =>
            '<text x="' +
            (e.x + 17) +
            '" y="' +
            (e.y + 80 + i * 32) +
            '" fill="#193c3e" font-size="19">' +
            esc(f) +
            '</text>',
        )
        .join('') +
      '</g>',
  )
  .join('');
writeFileSync(
  new URL('ER.svg', out),
  '<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="680" viewBox="0 0 1160 680"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#647d78"/></marker></defs><rect width="1160" height="680" fill="#f4f3ed"/><g font-family="Segoe UI,Arial">' +
    connectors +
    boxes +
    '<text x="40" y="657" font-size="17" fill="#617274">СтройЗаказ · ER-модель v1 · шесть сущностей · восемь явных индексов</text></g></svg>',
);
const xmlEscape = (s) => esc(s).replaceAll('"', '&quot;');
const cells = entities
  .map(
    (e) =>
      '<mxCell id="' +
      e.id +
      '" value="' +
      xmlEscape(e.id + '\n' + e.fields.join('\n')) +
      '" vertex="1" parent="1" style="rounded=1;whiteSpace=wrap;html=0;fillColor=#f4f3ed;strokeColor=#647d78;fontSize=17;"><mxGeometry x="' +
      e.x +
      '" y="' +
      e.y +
      '" width="' +
      e.w +
      '" height="' +
      e.h +
      '" as="geometry"/></mxCell>',
  )
  .join('');
writeFileSync(
  new URL('ER.drawio', out),
  '<?xml version="1.0" encoding="UTF-8"?><mxfile><diagram name="СтройЗаказ ER"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
    cells +
    edges
      .map(
        ([a, b], i) =>
          '<mxCell id="e' +
          i +
          '" value="1 : N" edge="1" source="' +
          a +
          '" target="' +
          b +
          '" parent="1" style="edgeStyle=orthogonalEdgeStyle;endArrow=block;"><mxGeometry relative="1" as="geometry"/></mxCell>',
      )
      .join('') +
    '</root></mxGraphModel></diagram></mxfile>',
);
// Design artifacts are maintained separately in docs/design. This generator does not overwrite the mockup or design system.
console.log(
  JSON.stringify({
    paths: Object.keys(paths).length,
    operations: Object.values(paths).reduce((n, v) => n + Object.keys(v).length, 0),
    entities: entities.length,
  }),
);
