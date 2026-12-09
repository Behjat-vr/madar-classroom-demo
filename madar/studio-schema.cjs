module.exports = {content: `CREATE TABLE IF NOT EXISTS studio_items (
  owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL,
  rev INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY(owner,id)
);
CREATE TABLE IF NOT EXISTS studio_releases (
  sequence INTEGER PRIMARY KEY, class_id TEXT NOT NULL, owner TEXT NOT NULL,
  lesson TEXT NOT NULL, signature TEXT NOT NULL, content TEXT NOT NULL,
  approved_at INTEGER NOT NULL, UNIQUE(class_id,owner,lesson,signature)
);
CREATE INDEX IF NOT EXISTS studio_class ON studio_releases(class_id,sequence);
`, rooms: `CREATE TABLE IF NOT EXISTS studio_rooms (
  id TEXT PRIMARY KEY, teacher_hash TEXT NOT NULL, name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS studio_teacher ON studio_rooms(teacher_hash);
`};
