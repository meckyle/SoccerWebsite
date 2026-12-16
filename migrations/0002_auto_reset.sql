-- Automatic reset after each session.
ALTER TABLE settings ADD COLUMN auto_reset     INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN reset_hours    INTEGER NOT NULL DEFAULT 3;
ALTER TABLE settings ADD COLUMN timezone       TEXT    NOT NULL DEFAULT 'America/Edmonton';
-- Weekly game days as comma-separated weekday numbers (0 = Sunday). Empty = no fixed schedule.
ALTER TABLE settings ADD COLUMN game_days      TEXT    NOT NULL DEFAULT '';
-- "YYYY-MM-DD HH:MM" of the last session that was auto-reset, so it only happens once.
ALTER TABLE settings ADD COLUMN last_reset_for TEXT    NOT NULL DEFAULT '';
