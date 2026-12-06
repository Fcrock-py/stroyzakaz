import { createServer } from 'node:http';
import { readFileSync, statSync, createReadStream } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repository } from './repository.mjs';
import { digest, passwordMatches, randomToken } from './auth.mjs';
import { fail } from './rules.mjs';
const root = dirname(fileURLToPath(import.meta.url));
export function makeServer(file = process.env.PRORAB_DB || resolve(root, 'data/prorab.sqlite')) {
  const repo = repository(file),
    attempts = new Map();
  const server = createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(status === 204 ? '' : JSON.stringify(data));
    };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    try {
      const url = new URL(req.url, 'http://localhost'),
        p = url.pathname,
        m = req.method,
        now = Date.now(),
        token = /\bprorab=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1],
        session =
          token &&
          repo.get(
            'SELECT s.*,u.name,u.login,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires>?',
            digest(token),
            now,
          );
      const user = session
        ? { id: session.user_id, name: session.name, role: session.role, login: session.login }
        : null;
      const cookie = (value, age) =>
        res.setHeader(
          'Set-Cookie',
          'prorab=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age,
        );
      async function body() {
        if (req.headers['content-type']?.split(';')[0] !== 'application/json')
          fail(415, 'Ожидается JSON.');
        let bytes = 0;
        const chunks = [];
        for await (const b of req) {
          bytes += b.length;
          if (bytes > 32768) fail(413, 'Запрос слишком большой.');
          chunks.push(b);
        }
        try {
          const x = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error();
          return x;
        } catch {
          fail(400, 'Некорректный JSON.');
        }
      }
      if (p.startsWith('/api/')) {
        if (
          m !== 'GET' &&
          m !== 'HEAD' &&
          req.headers.origin &&
          req.headers.origin !== new URL(req.url, 'http://' + req.headers.host).origin
        )
          fail(403, 'Источник запроса не разрешён.');
        if (p === '/api/health' && m === 'GET')
          return json(200, { ok: true, app: 'stroyzakaz', schema: 1 });
        if (p === '/api/session' && m === 'GET')
          return json(200, { user, csrf: session?.csrf || null });
        if (p === '/api/login' && m === 'POST') {
          const x = await body(),
            key = req.socket.remoteAddress,
            last = attempts.get(key);
          if (!last || last.until < now) attempts.set(key, { n: 0, until: now + 60000 });
          if (++attempts.get(key).n > 30)
            fail(429, 'Слишком много попыток. Повторите через минуту.');
          if (
            typeof x.login !== 'string' ||
            typeof x.password !== 'string' ||
            x.login.length > 254 ||
            x.password.length > 128
          )
            fail(400, 'Укажите логин и пароль.');
          const found = repo.get(
            'SELECT * FROM users WHERE login=? COLLATE NOCASE',
            x.login.trim(),
          );
          if (!found || !passwordMatches(x.password, found.password_hash))
            fail(401, 'Логин или пароль не совпали.');
          if (token) repo.run('DELETE FROM sessions WHERE token_hash=?', digest(token));
          repo.run('DELETE FROM sessions WHERE expires<=?', now);
          const raw = randomToken(),
            csrf = randomToken();
          repo.run(
            'INSERT INTO sessions VALUES(?,?,?,?)',
            digest(raw),
            found.id,
            csrf,
            now + 28800000,
          );
          cookie(raw, 28800);
          const u = { id: found.id, name: found.name, role: found.role, login: found.login };
          repo.log(null, u, 'login', 'Вход в рабочее пространство');
          return json(200, { user: u, csrf });
        }
        if (!user) fail(401, 'Войдите в рабочее пространство.');
        if (m !== 'GET' && req.headers['x-csrf-token'] !== session.csrf)
          fail(403, 'Проверка сессии не пройдена. Обновите страницу.');
        if (p === '/api/logout' && m === 'POST') {
          repo.log(null, user, 'logout', 'Выход из рабочего пространства');
          repo.run('DELETE FROM sessions WHERE token_hash=?', session.token_hash);
          cookie('', 0);
          return json(204);
        }
        if (p === '/api/refs' && m === 'GET') return json(200, repo.refs());
        if (p === '/api/overview' && m === 'GET') return json(200, repo.overview(user));
        if (p === '/api/stage-deadlines' && m === 'GET')
          return json(200, repo.stageDeadlines(Object.fromEntries(url.searchParams)));
        if (p === '/api/events' && m === 'GET')
          return json(200, repo.audit(user, Object.fromEntries(url.searchParams)));
        if (p === '/api/orders') {
          if (m === 'GET') return json(200, repo.list(user, Object.fromEntries(url.searchParams)));
          if (m === 'POST') return json(201, repo.create(user, await body()));
        }
        const match = /^\/api\/orders\/(\d+)(?:\/(status|restore|notes|stages)(?:\/(\d+))?)?$/.exec(
          p,
        );
        if (match) {
          const id = Number(match[1]),
            action = match[2],
            stageId = match[3] ? Number(match[3]) : null;
          if (!action) {
            if (m === 'GET') return json(200, repo.detail(user, id));
            if (m === 'PUT') return json(200, repo.update(user, id, await body()));
            if (m === 'DELETE') return json(200, repo.archive(user, id, await body()));
          }
          if (action === 'status' && m === 'POST')
            return json(200, repo.status(user, id, await body()));
          if (action === 'restore' && m === 'POST')
            return json(200, repo.archive(user, id, await body(), true));
          if (action === 'notes' && m === 'POST')
            return json(200, repo.note(user, id, await body()));
          if (
            action === 'stages' &&
            ((!stageId && m === 'POST') || (stageId && ['PUT', 'DELETE'].includes(m)))
          )
            return json(
              m === 'POST' ? 201 : 200,
              repo.stage(user, id, await body(), stageId, m === 'DELETE'),
            );
        }
        fail(404, 'Маршрут API не найден.');
      }
      if (!['GET', 'HEAD'].includes(m)) fail(405, 'Метод не поддерживается.');
      const page =
          /^\/(?:login|orders(?:\/(?:new|\d+(?:\/edit)?))?|deadlines|stage-deadlines|overview|archive|audit|guide)?\/?$/.test(
            p,
          ),
        name = page ? 'index.html' : p.slice(1);
      if (
        ![
          'index.html',
          'app.js',
          'styles.css',
          'workspace-pages.css',
          'login.css',
          'mark.svg',
          'site-login.webp',
        ].includes(name)
      )
        fail(404, 'Файл не найден.');
      const path = resolve(root, 'public', name),
        st = statSync(path),
        types = {
          '.html': 'text/html; charset=utf-8',
          '.js': 'text/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.svg': 'image/svg+xml',
          '.webp': 'image/webp',
        };
      res.writeHead(200, {
        'Content-Type': types[extname(path)],
        'Content-Length': st.size,
        'Cache-Control': 'no-cache',
      });
      if (m === 'HEAD') res.end();
      else createReadStream(path).pipe(res);
    } catch (e) {
      if (!e.status) console.error(e);
      json(e.status || 500, {
        error: e.status ? e.message : 'Внутренняя ошибка сервера.',
        fields: e.fields || {},
      });
    }
  });
  server.repo = repo;
  server.on('close', () => repo.close());
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.PRORAB_HOST || '127.0.0.1',
    port = Number(process.env.PRORAB_PORT || 3003);
  if (!['127.0.0.1', '::1'].includes(host)) throw Error('Разрешён только loopback.');
  makeServer().listen(port, host, () => console.log('СтройЗаказ: http://' + host + ':' + port));
}
