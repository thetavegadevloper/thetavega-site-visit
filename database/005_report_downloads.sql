-- Short-lived one-use URLs for exporting private attendance workbooks from an Android browser.
CREATE TABLE IF NOT EXISTS report_download_tickets (
  token_hash TEXT PRIMARY KEY,
  requested_by UUID NOT NULL REFERENCES users(id),
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  employee_id UUID REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_report_ticket_expiry ON report_download_tickets(expires_at);
