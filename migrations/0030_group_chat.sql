CREATE TABLE group_chat_rooms (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  mutation TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  state TEXT,
  PRIMARY KEY (owner, id)
);

CREATE INDEX group_chat_rooms_recent ON group_chat_rooms (owner, updated_at DESC) WHERE state IS NOT NULL;

CREATE TABLE group_chat_messages (
  owner TEXT NOT NULL,
  room_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  operation TEXT,
  speaker TEXT NOT NULL,
  body TEXT NOT NULL,
  replay TEXT,
  PRIMARY KEY (owner, room_id, seq),
  UNIQUE (owner, room_id, operation),
  FOREIGN KEY (owner, room_id) REFERENCES group_chat_rooms (owner, id) ON DELETE CASCADE
);
