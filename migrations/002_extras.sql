CREATE TABLE exams(id TEXT PRIMARY KEY, subject_id TEXT NOT NULL, course_id TEXT, title TEXT NOT NULL, date TEXT NOT NULL, target_hours REAL, notes TEXT DEFAULT '');
CREATE TABLE flashcards(
  id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, front TEXT NOT NULL, back TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, due_date TEXT NOT NULL, interval_days REAL NOT NULL DEFAULT 0, ease REAL NOT NULL DEFAULT 2.5, reps INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_cards_due ON flashcards(due_date);
CREATE TABLE attachments(id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT, size INTEGER, stored TEXT NOT NULL, created_at TEXT NOT NULL);
