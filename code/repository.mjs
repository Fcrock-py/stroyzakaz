import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { seed } from './db/seed.mjs';
import {
  fail,
  orderInput,
  reason,
  canEdit,
  transitions,
  pagination,
  today,
  day,
  date,
} from './rules.mjs';
export function repository(file) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
  db.function('fold', (x) =>
    String(x || '')
      .normalize('NFKC')
      .toLocaleLowerCase('ru'),
  );
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (!version) {
    db.exec('BEGIN');
    try {
      db.exec(readFileSync(new URL('db/001.sql', import.meta.url), 'utf8'));
      seed(db);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } else if (version !== 1) throw Error('Неизвестная версия БД: ' + version);
  const get = (s, ...p) => db.prepare(s).get(...p),
    all = (s, ...p) => db.prepare(s).all(...p),
    run = (s, ...p) => db.prepare(s).run(...p);
  const log = (id, user, action, why, details = {}) =>
    run(
      'INSERT INTO events(order_id,actor_id,action,reason,details,created_at) VALUES(?,?,?,?,?,?)',
      id,
      user.id,
      action,
      why,
      JSON.stringify(details),
      Date.now(),
    );
  const select =
    "SELECT o.*,c.name client_name,c.code client_code,u.name assignee_name,(SELECT COUNT(*) FROM stages s WHERE s.order_id=o.id) stage_total,(SELECT COUNT(*) FROM stages s WHERE s.order_id=o.id AND s.status='done') stage_done FROM orders o JOIN clients c ON c.id=o.client_id LEFT JOIN users u ON u.id=o.assignee_id";
  const orderCode = (id) => 'ПР-' + String(id).padStart(4, '0');
  const decorate = (o) => ({
    ...o,
    code: orderCode(o.id),
    overdue:
      !o.archived_at && !['completed', 'cancelled'].includes(o.status) && o.due_date < today(),
  });
  const raw = (id) => {
    const o = get(select + ' WHERE o.id=?', id);
    if (!o) fail(404, 'Заказ не найден.');
    return o;
  };
  const permissions = (user, o) => ({
    edit: canEdit(user, o),
    status: transitions(user, o),
    archive:
      user.role === 'manager' && !o.archived_at && ['completed', 'cancelled'].includes(o.status),
    restore: user.role === 'manager' && !!o.archived_at,
  });
  const manager = (u) => {
    if (u.role !== 'manager') fail(403, 'Раздел доступен руководителю.');
  };
  function refs() {
    return {
      clients: all('SELECT * FROM clients ORDER BY code'),
      users: all('SELECT id,name,role FROM users ORDER BY id'),
      statuses: {
        new: 'Новый',
        planned: 'Запланирован',
        active: 'В работе',
        paused: 'Приостановлен',
        completed: 'Завершён',
        cancelled: 'Отменён',
      },
    };
  }
  function list(user, q = {}) {
    const { page: requested, size } = pagination(q),
      archive = q.archived === '1';
    if (archive) manager(user);
    const wh = [archive ? 'o.archived_at IS NOT NULL' : 'o.archived_at IS NULL'],
      params = [];
    if (q.q) {
      const search = String(q.q).normalize('NFKC').toLocaleLowerCase('ru').trim();
      if (search.length > 100) fail(400, 'Поиск ограничен 100 символами.');
      wh.push("instr(fold(o.title||' '||o.address||' '||c.name||' ПР-'||printf('%04d',o.id)),?)>0");
      params.push(search);
    }
    if (q.status) {
      if (!['new', 'planned', 'active', 'paused', 'completed', 'cancelled'].includes(q.status))
        fail(400, 'Неизвестный статус.');
      wh.push('o.status=?');
      params.push(q.status);
    }
    if (q.priority) {
      if (!['normal', 'high'].includes(q.priority)) fail(400, 'Неизвестный приоритет.');
      wh.push('o.priority=?');
      params.push(q.priority);
    }
    if (q.assignee) {
      if (q.assignee === 'none') wh.push('o.assignee_id IS NULL');
      else {
        const id = Number(q.assignee);
        if (!Number.isSafeInteger(id) || id < 1) fail(400, 'Неверный ответственный.');
        wh.push('o.assignee_id=?');
        params.push(id);
      }
    }
    if (q.due) {
      if (!['overdue', 'week'].includes(q.due)) fail(400, 'Неизвестный срок.');
      wh.push("o.status NOT IN('completed','cancelled')");
      wh.push(q.due === 'overdue' ? 'o.due_date<?' : 'o.due_date BETWEEN ? AND ?');
      params.push(today());
      if (q.due === 'week') params.push(day(6));
    }
    const sorts = {
      due: 'o.due_date ASC,o.id ASC',
      updated: 'o.updated_at DESC,o.id DESC',
      priority: "CASE o.priority WHEN 'high' THEN 0 ELSE 1 END,o.due_date ASC,o.id ASC",
    };
    const sort = q.sort || 'due';
    if (!Object.hasOwn(sorts, sort)) fail(400, 'Неизвестная сортировка.');
    const where = ' WHERE ' + wh.join(' AND '),
      total = get(
        'SELECT COUNT(*) n FROM orders o JOIN clients c ON c.id=o.client_id' + where,
        ...params,
      ).n,
      pages = Math.max(1, Math.ceil(total / size)),
      page = Math.min(requested, pages);
    return {
      items: all(
        select + where + ' ORDER BY ' + sorts[sort] + ' LIMIT ? OFFSET ?',
        ...params,
        size,
        (page - 1) * size,
      ).map(decorate),
      total,
      pages,
      page,
      size,
      sort,
      kpi: kpi(),
    };
  }
  function stageDeadlines(q = {}) {
    const { page: requested, size } = pagination(q),
      due = q.due || 'overdue';
    if (!['overdue', 'week'].includes(due)) fail(400, 'Неизвестный срок этапа.');
    const current = today();
    const range = due === 'overdue' ? 's.due_date<?' : 's.due_date BETWEEN ? AND ?';
    const params =
      due === 'overdue'
        ? [current]
        : [current, new Date(Date.parse(current) + 6 * 86400000).toISOString().slice(0, 10)];
    const from = 'FROM stages s JOIN orders o ON o.id=s.order_id';
    const where =
      "WHERE s.status IN('pending','doing') AND o.archived_at IS NULL AND o.status NOT IN('completed','cancelled') AND " +
      range;
    const total = get('SELECT COUNT(*) n ' + from + ' ' + where, ...params).n;
    const pages = Math.max(1, Math.ceil(total / size)),
      page = Math.min(requested, pages);
    const rows = all(
      `
   SELECT s.id,s.order_id,s.position,s.title,s.due_date,s.status,
          o.title order_title,o.assignee_id,u.name assignee_name
   ${from} LEFT JOIN users u ON u.id=o.assignee_id
   ${where}
   ORDER BY s.due_date,s.order_id,s.position LIMIT ? OFFSET ?
  `,
      ...params,
      size,
      (page - 1) * size,
    );
    const items = rows.map((stage) => ({
      ...stage,
      order_code: orderCode(stage.order_id),
      overdue: stage.due_date < current,
    }));
    return { items, total, pages, page, size, due };
  }
  function kpi() {
    return get(
      "SELECT COUNT(*) FILTER(WHERE archived_at IS NULL AND status NOT IN('completed','cancelled')) active,COUNT(*) FILTER(WHERE archived_at IS NULL AND status NOT IN('completed','cancelled') AND due_date<?) overdue,COUNT(*) FILTER(WHERE archived_at IS NULL AND status NOT IN('completed','cancelled') AND due_date BETWEEN ? AND ?) week,COUNT(*) FILTER(WHERE archived_at IS NULL AND status='completed') completed FROM orders",
      today(),
      today(),
      day(6),
    );
  }
  function detail(user, id) {
    const o = raw(id);
    if (o.archived_at) manager(user);
    return {
      ...decorate(o),
      permissions: permissions(user, o),
      stages: all('SELECT * FROM stages WHERE order_id=? ORDER BY position', id),
      events: all(
        'SELECT e.*,u.name actor_name FROM events e JOIN users u ON u.id=e.actor_id WHERE order_id=? ORDER BY created_at DESC,id DESC',
        id,
      ),
    };
  }
  function verifyRefs(x) {
    if (!get('SELECT id FROM clients WHERE id=?', x.client_id))
      fail(400, 'Демо-заказчик не найден.', { client_id: 'Выберите существующего заказчика.' });
  }
  function assigned(value) {
    if (value === '' || value === null || value === undefined) return null;
    const id = Number(value);
    if (
      !Number.isSafeInteger(id) ||
      !get("SELECT id FROM users WHERE id=? AND role='dispatcher'", id)
    )
      fail(400, 'Ответственный должен быть диспетчером.', { assignee_id: 'Выберите диспетчера.' });
    return id;
  }
  function create(user, input) {
    const x = orderInput(input),
      why = reason(input.reason);
    verifyRefs(x);
    const titles = Array.isArray(input.stages)
      ? input.stages.map((x) => String(x).trim()).filter(Boolean)
      : [];
    if (!titles.length || titles.length > 12 || titles.some((t) => t.length < 3 || t.length > 100))
      fail(400, 'Добавьте от 1 до 12 этапов, каждый от 3 до 100 символов.', {
        stages: 'Один этап на строку, от 3 до 100 символов.',
      });
    const assignee = user.role === 'manager' ? assigned(input.assignee_id) : user.id,
      now = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      const id = Number(
        run(
          'INSERT INTO orders(title,address,client_id,start_date,due_date,priority,assignee_id,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
          x.title,
          x.address,
          x.client_id,
          x.start_date,
          x.due_date,
          x.priority,
          assignee,
          user.id,
          now,
          now,
        ).lastInsertRowid,
      );
      titles.forEach((t, i) =>
        run(
          'INSERT INTO stages(order_id,position,title,due_date) VALUES(?,?,?,?)',
          id,
          i + 1,
          t,
          x.due_date,
        ),
      );
      log(id, user, 'created', why, { ...x, assignee_id: assignee, stages: titles });
      db.exec('COMMIT');
      return detail(user, id);
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  function mutate(user, id, input, action, permission, fn) {
    const why = reason(input.reason);
    if (!Number.isSafeInteger(Number(input.version)) || Number(input.version) < 1)
      fail(400, 'Укажите актуальную версию заказа.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const o = raw(id);
      if (Number(input.version) !== o.version)
        fail(
          409,
          'Заказ изменён в другой вкладке. Ввод сохранён; закройте окно и обновите карточку перед повтором.',
        );
      if (!permission(o)) fail(403, 'Недостаточно прав для этого действия.');
      const changes = fn(o) || {};
      run('UPDATE orders SET version=version+1,updated_at=? WHERE id=?', Date.now(), id);
      log(id, user, action, why, changes);
      db.exec('COMMIT');
      return detail(user, id);
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  function update(user, id, input) {
    const x = orderInput(input);
    verifyRefs(x);
    return mutate(
      user,
      id,
      input,
      'edited',
      (o) => canEdit(user, o),
      (o) => {
        const a = user.role === 'manager' ? assigned(input.assignee_id) : o.assignee_id;
        if (
          user.role !== 'manager' &&
          input.assignee_id !== undefined &&
          assigned(input.assignee_id) !== o.assignee_id
        )
          fail(403, 'Назначать диспетчера может руководитель.');
        if (
          get(
            'SELECT id FROM stages WHERE order_id=? AND (due_date<? OR due_date>?)',
            id,
            x.start_date,
            x.due_date,
          )
        )
          fail(400, 'Новые даты должны включать сроки всех этапов.', {
            due_date: 'Сначала измените сроки этапов.',
          });
        run(
          'UPDATE orders SET title=?,address=?,client_id=?,start_date=?,due_date=?,priority=?,assignee_id=? WHERE id=?',
          x.title,
          x.address,
          x.client_id,
          x.start_date,
          x.due_date,
          x.priority,
          a,
          id,
        );
        return { ...x, assignee_id: a };
      },
    );
  }
  function status(user, id, input) {
    return mutate(
      user,
      id,
      input,
      'status',
      (o) => transitions(user, o).includes(input.status),
      (o) => {
        if (['planned', 'active'].includes(input.status) && !o.assignee_id)
          fail(409, 'Перед запуском назначьте ответственного диспетчера.');
        if (
          input.status === 'completed' &&
          get("SELECT COUNT(*) n FROM stages WHERE order_id=? AND status!='done'", id).n
        )
          fail(409, 'Для завершения выполните все этапы заказа.');
        run('UPDATE orders SET status=? WHERE id=?', input.status, id);
        return { from: o.status, to: input.status };
      },
    );
  }
  function archive(user, id, input, restore = false) {
    return mutate(
      user,
      id,
      input,
      restore ? 'restored' : 'archived',
      (o) => permissions(user, o)[restore ? 'restore' : 'archive'],
      (o) => {
        run('UPDATE orders SET archived_at=? WHERE id=?', restore ? null : Date.now(), id);
        return { status: o.status, archived: !restore };
      },
    );
  }
  function stage(user, id, input, stageId = null, remove = false) {
    return mutate(
      user,
      id,
      input,
      remove ? 'stage_removed' : stageId ? 'stage_changed' : 'stage_added',
      (o) => canEdit(user, o),
      (o) => {
        const st = stageId
          ? get('SELECT * FROM stages WHERE id=? AND order_id=?', stageId, id)
          : null;
        if (stageId && !st) fail(404, 'Этап не найден.');
        if (remove) {
          if (st.status !== 'pending') fail(409, 'Удалить можно только не начатый этап.');
          if (get('SELECT COUNT(*) n FROM stages WHERE order_id=?', id).n <= 1)
            fail(409, 'В заказе должен остаться хотя бы один этап.');
          run('DELETE FROM stages WHERE id=?', stageId);
          return { stage: st.title };
        }
        const title = String(input.title || '').trim();
        if (
          title.length < 3 ||
          title.length > 100 ||
          !date(input.due_date) ||
          input.due_date < o.start_date ||
          input.due_date > o.due_date
        )
          fail(400, 'Название этапа: 3–100 символов; срок — в пределах заказа.', {
            title: 'Проверьте название и срок этапа.',
          });
        const target = input.status || st?.status || 'pending';
        if (!['pending', 'doing', 'done'].includes(target))
          fail(400, 'Неизвестное состояние этапа.');
        if (st && target !== st.status) {
          if (o.status !== 'active')
            fail(409, 'Менять выполнение этапов можно только у заказа в работе.');
          if (target === 'doing' && st.status === 'pending') {
            if (
              get(
                "SELECT id FROM stages WHERE order_id=? AND position<? AND status!='done'",
                id,
                st.position,
              )
            )
              fail(409, 'Сначала завершите предыдущие этапы.');
          } else if (target === 'done' && st.status === 'doing') {
          } else if (target === 'pending' && user.role === 'manager') {
            if (
              get(
                "SELECT id FROM stages WHERE order_id=? AND position>? AND status!='pending'",
                id,
                st.position,
              )
            )
              fail(409, 'Сначала верните последующие этапы в ожидание.');
          } else fail(409, 'Недопустимый переход этапа.');
        }
        if (st)
          run(
            'UPDATE stages SET title=?,due_date=?,status=?,completed_at=? WHERE id=?',
            title,
            input.due_date,
            target,
            target === 'done' ? st.completed_at || Date.now() : null,
            stageId,
          );
        else {
          if (get('SELECT COUNT(*) n FROM stages WHERE order_id=?', id).n >= 12)
            fail(409, 'Не более 12 этапов на заказ.');
          if (target !== 'pending') fail(400, 'Новый этап должен быть не начат.');
          run(
            'INSERT INTO stages(order_id,position,title,due_date) VALUES(?,?,?,?)',
            id,
            get('SELECT COALESCE(MAX(position),0)+1 n FROM stages WHERE order_id=?', id).n,
            title,
            input.due_date,
          );
        }
        return { stage: title, from: st?.status || null, to: target, due_date: input.due_date };
      },
    );
  }
  function note(user, id, input) {
    return mutate(
      user,
      id,
      input,
      'note',
      (o) => canEdit(user, o),
      () => ({}),
    );
  }
  function overview(user) {
    manager(user);
    return {
      kpi: kpi(),
      workload: all(
        "SELECT u.id,u.name,COUNT(o.id) total,COUNT(o.id) FILTER(WHERE o.due_date<?) overdue FROM users u LEFT JOIN orders o ON o.assignee_id=u.id AND o.archived_at IS NULL AND o.status NOT IN('completed','cancelled') WHERE u.role='dispatcher' GROUP BY u.id ORDER BY u.id",
        today(),
      ),
      statuses: all(
        'SELECT status,COUNT(*) count FROM orders WHERE archived_at IS NULL GROUP BY status',
      ),
      unassigned: get(
        "SELECT COUNT(*) n FROM orders WHERE assignee_id IS NULL AND archived_at IS NULL AND status NOT IN('completed','cancelled')",
      ).n,
    };
  }
  function audit(user, q = {}) {
    manager(user);
    const { page: requested, size } = pagination(q),
      allowed = [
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
    if (q.action && !allowed.includes(q.action)) fail(400, 'Неизвестное событие.');
    const where = q.action ? ' WHERE e.action=?' : '',
      params = q.action ? [q.action] : [],
      total = get('SELECT COUNT(*) n FROM events e' + where, ...params).n,
      pages = Math.max(1, Math.ceil(total / size)),
      page = Math.min(requested, pages);
    return {
      items: all(
        'SELECT e.*,u.name actor_name FROM events e JOIN users u ON u.id=e.actor_id' +
          where +
          ' ORDER BY e.created_at DESC,e.id DESC LIMIT ? OFFSET ?',
        ...params,
        size,
        (page - 1) * size,
      ),
      page,
      size,
      pages,
      total,
    };
  }
  return {
    db,
    get,
    all,
    run,
    log,
    refs,
    list,
    stageDeadlines,
    detail,
    create,
    update,
    status,
    archive,
    stage,
    note,
    overview,
    audit,
    close: () => db.close(),
  };
}
