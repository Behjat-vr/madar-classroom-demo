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
CREATE TABLE IF NOT EXISTS studio_retries (
 release_id INTEGER NOT NULL, learner TEXT NOT NULL, mode TEXT NOT NULL, idx INTEGER NOT NULL,
 attempt INTEGER NOT NULL, answer TEXT NOT NULL, verdict TEXT NOT NULL, feedback TEXT NOT NULL,
 answered_at INTEGER NOT NULL, PRIMARY KEY(release_id,learner,mode,idx,attempt)
);
CREATE VIEW IF NOT EXISTS studio_progress AS
 SELECT a.release_id,a.learner,a.name,a.mode,a.idx,a.answer AS first_answer,a.verdict AS first_verdict,
 COALESCE(t.attempt,1) AS attempt,COALESCE(t.answer,a.answer) AS answer,COALESCE(t.verdict,a.verdict) AS verdict,
 COALESCE(t.feedback,a.feedback) AS feedback,COALESCE(t.answered_at,a.answered_at) AS answered_at
 FROM studio_answers a LEFT JOIN studio_retries t ON t.release_id=a.release_id AND t.learner=a.learner AND t.mode=a.mode AND t.idx=a.idx
 AND t.attempt=(SELECT MAX(x.attempt) FROM studio_retries x WHERE x.release_id=a.release_id AND x.learner=a.learner AND x.mode=a.mode AND x.idx=a.idx);
CREATE TABLE IF NOT EXISTS studio_reviews (
 release_id INTEGER NOT NULL, learner TEXT NOT NULL, mode TEXT NOT NULL, idx INTEGER NOT NULL,
 score INTEGER NOT NULL, verdict TEXT NOT NULL, feedback TEXT NOT NULL, revision INTEGER NOT NULL,
 PRIMARY KEY(release_id,learner,mode,idx)
);
CREATE TABLE IF NOT EXISTS studio_packs (
 id TEXT PRIMARY KEY, release_id INTEGER NOT NULL, class_id TEXT NOT NULL,
 owner TEXT NOT NULL, signature TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
 title TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL, approved_at INTEGER,
 UNIQUE(release_id,class_id,owner,signature)
);
CREATE TABLE IF NOT EXISTS studio_escalations (
 id TEXT PRIMARY KEY, class_id TEXT NOT NULL, release_id INTEGER,
 learner TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('stuck-learning','child-safety','teacher-review-request')),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
 created_at INTEGER NOT NULL, resolved_at INTEGER
);
CREATE TABLE IF NOT EXISTS studio_scaffolds (
 release_id INTEGER NOT NULL, learner TEXT NOT NULL, mode TEXT NOT NULL, idx INTEGER NOT NULL,
 rung INTEGER NOT NULL CHECK(rung BETWEEN 1 AND 3), hint_text TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(release_id,learner,mode,idx,rung)
);
CREATE TABLE IF NOT EXISTS studio_pedagogy_notes (
 id TEXT PRIMARY KEY, class_id TEXT NOT NULL, learner TEXT NOT NULL, author TEXT NOT NULL,
 author_role TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('praise','habit-goal','family-tip')),
 trait TEXT NOT NULL, message TEXT NOT NULL,
 visible_to_parent INTEGER NOT NULL DEFAULT 1, visible_to_student INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_world_profiles (
 learner TEXT PRIMARY KEY,
 avatar_id TEXT NOT NULL DEFAULT 'explorer-blue',
 companion_name TEXT NOT NULL DEFAULT 'ژلی',
 xp INTEGER NOT NULL DEFAULT 0,
 level INTEGER NOT NULL DEFAULT 1,
 stars INTEGER NOT NULL DEFAULT 0,
 zone_id TEXT NOT NULL DEFAULT 'z1-number-valley',
 unlocked_items TEXT NOT NULL DEFAULT '["badge-starter"]',
 updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_quest_runs (
 id TEXT PRIMARY KEY, learner TEXT NOT NULL, class_id TEXT NOT NULL, zone_id TEXT NOT NULL,
 encounter_name TEXT NOT NULL, skill_id TEXT NOT NULL, difficulty INTEGER NOT NULL DEFAULT 1,
 seed INTEGER NOT NULL, prompt TEXT NOT NULL, answer TEXT NOT NULL, visual TEXT NOT NULL,
 boss_hp INTEGER NOT NULL DEFAULT 3, max_boss_hp INTEGER NOT NULL DEFAULT 3,
 player_shields INTEGER NOT NULL DEFAULT 3,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','victory','retreated')),
 attempts INTEGER NOT NULL DEFAULT 0, scaffolds_used INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL, completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS studio_class ON studio_releases(class_id,sequence);
CREATE INDEX IF NOT EXISTS studio_packs_class ON studio_packs(class_id,status,approved_at);
CREATE INDEX IF NOT EXISTS studio_escalations_class ON studio_escalations(class_id,status,created_at);
CREATE INDEX IF NOT EXISTS studio_pedagogy_learner ON studio_pedagogy_notes(learner,kind,created_at);
CREATE INDEX IF NOT EXISTS studio_quests_learner ON studio_quest_runs(learner,status,created_at);
`, rooms: `CREATE TABLE IF NOT EXISTS studio_rooms (
  id TEXT PRIMARY KEY, teacher_hash TEXT NOT NULL, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_members (
 learner TEXT PRIMARY KEY, name TEXT NOT NULL, room TEXT NOT NULL,
 student_hash TEXT NOT NULL UNIQUE, parent_hash TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS studio_teacher ON studio_rooms(teacher_hash);
`};
