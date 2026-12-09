module.exports = {content: `CREATE TABLE IF NOT EXISTS studio_items (
  owner TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL,
  rev INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY(owner,id)
);
CREATE TABLE IF NOT EXISTS studio_releases (
  sequence INTEGER PRIMARY KEY, class_id TEXT NOT NULL, owner TEXT NOT NULL,
  lesson TEXT NOT NULL, signature TEXT NOT NULL, content TEXT NOT NULL,
  approved_at INTEGER NOT NULL, UNIQUE(class_id,owner,lesson,signature)
);
CREATE TABLE IF NOT EXISTS studio_answers (
 release_id INTEGER NOT NULL, learner TEXT NOT NULL, name TEXT NOT NULL, mode TEXT NOT NULL,
 idx INTEGER NOT NULL, answer TEXT NOT NULL, verdict TEXT NOT NULL, feedback TEXT NOT NULL,
 answered_at INTEGER NOT NULL, PRIMARY KEY(release_id,learner,mode,idx)
);
CREATE TABLE IF NOT EXISTS studio_reviews (
 release_id INTEGER NOT NULL, learner TEXT NOT NULL, mode TEXT NOT NULL, idx INTEGER NOT NULL,
 score INTEGER NOT NULL, verdict TEXT NOT NULL, feedback TEXT NOT NULL, revision INTEGER NOT NULL,
 PRIMARY KEY(release_id,learner,mode,idx)
);
CREATE INDEX IF NOT EXISTS studio_class ON studio_releases(class_id,sequence);
`, rooms: `CREATE TABLE IF NOT EXISTS studio_rooms (
  id TEXT PRIMARY KEY, teacher_hash TEXT NOT NULL, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_members (
 learner TEXT PRIMARY KEY, name TEXT NOT NULL, room TEXT NOT NULL,
 student_hash TEXT NOT NULL UNIQUE, parent_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS studio_teacher ON studio_rooms(teacher_hash);
`};
