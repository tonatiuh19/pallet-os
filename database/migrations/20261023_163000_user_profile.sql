-- Profile photo and language live on the user, not the tenant.
-- Two statements: TiDB rejects AFTER a column added in the same ALTER.
ALTER TABLE users ADD COLUMN avatar_url VARCHAR(500) NULL AFTER phone;
ALTER TABLE users ADD COLUMN preferred_language ENUM('en','es') NOT NULL DEFAULT 'en' AFTER avatar_url;
