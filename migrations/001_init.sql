CREATE TABLE subjects(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '', color TEXT DEFAULT '#F4685B', icon TEXT DEFAULT '',
  created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  weight_mode TEXT NOT NULL DEFAULT 'time'
);
CREATE TABLE courses(
  id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT DEFAULT '', color TEXT DEFAULT '#F6B7CB', icon TEXT DEFAULT '',
  created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'not_started', weight REAL NOT NULL DEFAULT 1
);
CREATE TABLE topics(
  id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name TEXT NOT NULL, description TEXT DEFAULT '', color TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'not_started', revision TEXT NOT NULL DEFAULT 'none',
  created_at TEXT NOT NULL, completed_at TEXT, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE notes(
  owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, content_json TEXT NOT NULL DEFAULT '',
  plain_text TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, collapsed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(owner_type, owner_id)
);
CREATE TABLE targets(
  owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, weekday INTEGER NOT NULL, minutes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(owner_type, owner_id, weekday)
);
CREATE TABLE sessions(
  id TEXT PRIMARY KEY, subject_id TEXT NOT NULL, course_id TEXT, topic_id TEXT,
  start_ts INTEGER NOT NULL, end_ts INTEGER NOT NULL, paused_sec INTEGER NOT NULL DEFAULT 0,
  duration_sec INTEGER NOT NULL, date TEXT NOT NULL, description TEXT DEFAULT '', source TEXT NOT NULL DEFAULT 'timer'
);
CREATE INDEX idx_sessions_date ON sessions(date);
CREATE INDEX idx_sessions_subject ON sessions(subject_id);
CREATE INDEX idx_sessions_course ON sessions(course_id);
CREATE TABLE active_timer(
  id INTEGER PRIMARY KEY CHECK(id=1), subject_id TEXT NOT NULL, course_id TEXT, topic_id TEXT,
  start_ts INTEGER NOT NULL, state TEXT NOT NULL, paused_total_ms INTEGER NOT NULL DEFAULT 0,
  paused_at INTEGER, last_heartbeat INTEGER NOT NULL, break_ms INTEGER NOT NULL DEFAULT 0, description TEXT DEFAULT ''
);
CREATE TABLE routine(
  id TEXT PRIMARY KEY, title TEXT NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL,
  description TEXT DEFAULT '', color TEXT DEFAULT '#FBDD9B', weekdays TEXT DEFAULT '', date TEXT DEFAULT '',
  subject_id TEXT, course_id TEXT, topic_id TEXT, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE goals(
  id TEXT PRIMARY KEY, title TEXT NOT NULL, type TEXT NOT NULL, target_value REAL NOT NULL DEFAULT 0,
  subject_id TEXT, course_id TEXT, start_date TEXT, due_date TEXT, completed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE revisions(id TEXT PRIMARY KEY, topic_id TEXT NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL);
CREATE TABLE bookmarks(id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(owner_type, owner_id));
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE activity(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, owner_type TEXT, owner_id TEXT, label TEXT, ts INTEGER NOT NULL);
