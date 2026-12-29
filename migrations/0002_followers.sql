-- People who asked to hear when an idea ships (one email, then removed)
CREATE TABLE IF NOT EXISTS followers (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, email)
);
