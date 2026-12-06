PRAGMA foreign_keys=ON;
CREATE TABLE users(id INTEGER PRIMARY KEY,login TEXT NOT NULL UNIQUE COLLATE NOCASE,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN('dispatcher','manager')),password_hash TEXT NOT NULL);
CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE TABLE clients(id INTEGER PRIMARY KEY,code TEXT NOT NULL UNIQUE CHECK(code GLOB 'DEMO-*'),name TEXT NOT NULL);
CREATE TABLE orders(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL CHECK(length(title) BETWEEN 5 AND 100),address TEXT NOT NULL CHECK(length(address) BETWEEN 8 AND 180),client_id INTEGER NOT NULL REFERENCES clients(id),start_date TEXT NOT NULL,due_date TEXT NOT NULL CHECK(due_date>=start_date),priority TEXT NOT NULL CHECK(priority IN('normal','high')),status TEXT NOT NULL DEFAULT 'new' CHECK(status IN('new','planned','active','paused','completed','cancelled')),assignee_id INTEGER REFERENCES users(id),created_by INTEGER NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),archived_at INTEGER);
CREATE INDEX orders_status_due ON orders(status,due_date,id);
CREATE INDEX orders_assignee_due ON orders(assignee_id,due_date);
CREATE INDEX orders_client ON orders(client_id);
CREATE INDEX orders_archive ON orders(archived_at,updated_at DESC);
CREATE TABLE stages(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER NOT NULL REFERENCES orders(id),position INTEGER NOT NULL CHECK(position>0),title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 100),due_date TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','doing','done')),completed_at INTEGER,UNIQUE(order_id,position),CHECK(status!='done' OR completed_at IS NOT NULL));
CREATE INDEX stages_deadline ON stages(status,due_date);
CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER REFERENCES orders(id),actor_id INTEGER NOT NULL REFERENCES users(id),action TEXT NOT NULL CHECK(action IN('created','edited','status','stage_added','stage_changed','stage_removed','archived','restored','note','login','logout')),reason TEXT NOT NULL,details TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details)),created_at INTEGER NOT NULL);
CREATE INDEX events_order_time ON events(order_id,created_at DESC,id DESC);
CREATE INDEX events_action_time ON events(action,created_at DESC,id DESC);
PRAGMA user_version=1;

