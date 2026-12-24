-- Demo desks: a lead gets a private, throwaway tenant. NULL means a real tenant.
ALTER TABLE tenants
  ADD COLUMN demo_expires_at DATETIME NULL,
  ADD COLUMN demo_step INT NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD KEY idx_tenants_demo (demo_expires_at);
