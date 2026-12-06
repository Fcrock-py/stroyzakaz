# Архитектура и матрица полномочий
СтройЗаказ — отдельное локальное приложение Node24+ / SQLite без runtime npm-пакетов.
public/app.js: SPA на DOM/History API, fetch, независимые URL-фильтры, формы/диалоги/черновики.
server.mjs: HTTP, сессия, CSRF/Origin, строгий список статики, маршруты и JSON.
repository.mjs: SQL, транзакции и проверка полномочий на каждое изменение.
rules.mjs: поля, даты, причина, пагинация, права и жизненный цикл.
auth.mjs: случайные токены, scrypt с солью, SHA256 токена сессии.
db/001.sql: схема v1; db/seed.mjs: только вымышленные данные.

«Мои заказы» передаёт ID текущего диспетчера через существующий параметр `assignee`. `GET /api/stage-deadlines` отбирает незавершённые этапы по `stages.due_date` и использует существующие связи SQLite. Оба сотрудника видят эту выборку, права изменения проверяются отдельно при открытии и редактировании карточки.

## Модель
users → sessions (1:N); users → orders (создатель и ответственный,1:N); clients → orders (1:N); orders → stages (1:N); orders → events (1:N); users → events (1:N).
users: уникальный login COLLATE NOCASE, name,role CHECK,password_hash.
sessions: token_hash PK,user_id FK,csrf,expires.
clients: id PK,code UNIQUE DEMO-*,name.
orders: объект/адрес,FK клиента/диспетчера/автора,даты,priority/status CHECK,version,archived_at.
stages: FK заказа,position,title,due,status,completed_at;UNIQUE(order_id,position).
events: FK заказа(nullable для сессий),actor FK,action CHECK,reason,валидный JSON details,created_at.

Справочники не дублируются в карточках. Адрес относится к объекту заказа, а не к клиенту. Итоги этапов вычисляются, не хранятся отдельными обновляемыми копиями.
JSON events — исторический снимок, не замена нормализованной модели. Основные текущие сущности соответствуют3НФ.
Включены foreign_keys,WAL,busy_timeout5000. user_version1; новая БД получает схему+seed в транзакции, неизвестная версия отклоняется.

## Восемь явных индексов
sessions_expiry(expires);
orders_status_due(status,due_date,id);
orders_assignee_due(assignee_id,due_date);
orders_client(client_id);
orders_archive(archived_at,updated_at DESC);
stages_deadline(status,due_date);
events_order_time(order_id,created_at DESC,id DESC);
events_action_time(action,created_at DESC,id DESC).
Автоматические PK/UNIQUE индексы добавляются SQLite. LIMIT/OFFSET:10/20,страница1..10000,с зажимом до последней.

## Полномочия
| Операция | Диспетчер | Руководитель |
|---|---|---|
| Читать рабочие заказы | Все | Все |
| Создать | На себя | Выбрать диспетчера/без назначения |
| Изменить не терминальный заказ | Свой назначенный | Любой |
| Назначить | Нет | Да |
| Изменить статус | Свой по разрешённым переходам | Любой по переходам |
| Отменить/повторно открыть завершённый | Нет | Да |
| Этапы/записи | Свой активный | Любой активный |
| Архив/восстановление | Нет | Завершённый/отменённый / архив |
| Сводка/общий журнал/архив |403 | Да |
| Физически удалить заказ/событие | Нет | Нет |

## Атомарность
BEGIN IMMEDIATE → чтение актуальной карточки → version/permission → проверка бизнес-правила → изменение → version+1/updated_at → событие → COMMIT.
Любая ошибка приводит к ROLLBACK. Неверная версия409 сохраняет текущие данные и не добавляет событие. Пропуск этапа и завершение с незавершёнными этапами запрещены.
DELETE заказа меняет archived_at, не удаляет строку. DELETE pending-этапа удаляет только его, а журнал сохраняет название.

## Защита и пределы
Cookie8ч,HttpOnly,SameSiteStrict; в БД только SHA256 токена. Изменения требуют X-CSRF-Token; чужой Origin отклоняется.
Пароли scryptSync,случайная соль,сравнение timingSafeEqual;30попыток входа/минуту/IP.
SQL-параметры подготовленные; сортировки из allowlist; пользовательский текст через textContent. JSON≤32KiB,UTF8 декодируется после сборки чанков.
CSP self,без object/iframe,строгая статика не отдаёт исходники/БД. Отдельного CORS и сторонних запросов нет.
Это локальный учебный стенд, не оценка пригодности для реального предприятия.

