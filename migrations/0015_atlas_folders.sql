ALTER TABLE accounts ADD COLUMN atlas_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE atlas_folders (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  anchor_slot INTEGER NOT NULL,
  offset_x REAL NOT NULL DEFAULT 0,
  offset_y REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, id)
);

CREATE TABLE atlas_folder_items (
  owner TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (owner, conversation_id),
  FOREIGN KEY (owner, folder_id) REFERENCES atlas_folders(owner, id) ON DELETE CASCADE
);

CREATE INDEX atlas_folder_items_folder ON atlas_folder_items(owner, folder_id, position);

CREATE TABLE atlas_placements (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  anchor_slot INTEGER NOT NULL,
  offset_x REAL NOT NULL DEFAULT 0,
  offset_y REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, conversation_id)
);
