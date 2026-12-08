-- Admin area: what an admin action was about (an invite email, an account id).
ALTER TABLE access_log ADD COLUMN detail text;
CREATE INDEX access_log_email_idx ON access_log (email, at DESC);
CREATE INDEX access_log_event_idx ON access_log (event, at DESC);
