CREATE TABLE IF NOT EXISTS github_sources (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  repository VARCHAR(255) NOT NULL,
  agent_login VARCHAR(39) NOT NULL,
  allowed_logins JSON NOT NULL,
  execution_mode ENUM('observe','active') NOT NULL DEFAULT 'observe',
  mandate TEXT NOT NULL,
  webhook_secret_encrypted VARCHAR(512) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY github_sources_id_tenant (id, tenant_id),
  UNIQUE KEY github_sources_tenant_repo (tenant_id, repository),
  KEY github_sources_tenant_updated (tenant_id, updated_at),
  CONSTRAINT github_sources_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT github_sources_project_tenant_fk FOREIGN KEY (project_id, tenant_id)
    REFERENCES agent_projects(id, tenant_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS github_issue_threads (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  source_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  repository VARCHAR(255) NOT NULL,
  issue_number INT UNSIGNED NOT NULL,
  issue_url VARCHAR(2048) NOT NULL,
  issue_title VARCHAR(500) NOT NULL,
  issue_body TEXT NOT NULL,
  thread_id CHAR(36) NOT NULL,
  initial_actor VARCHAR(100) NOT NULL,
  agent_login VARCHAR(39) NOT NULL,
  mandate_snapshot TEXT NOT NULL,
  last_run_id CHAR(36) NOT NULL,
  last_message_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY github_issue_threads_source_issue (source_id, issue_number),
  UNIQUE KEY github_issue_threads_id_tenant (id, tenant_id),
  KEY github_issue_threads_tenant_updated (tenant_id, updated_at),
  CONSTRAINT github_issue_threads_source_tenant_fk FOREIGN KEY (source_id, tenant_id)
    REFERENCES github_sources(id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT github_issue_threads_project_tenant_fk FOREIGN KEY (project_id, tenant_id)
    REFERENCES agent_projects(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT github_issue_threads_thread_tenant_fk FOREIGN KEY (thread_id, tenant_id)
    REFERENCES threads(id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT github_issue_threads_run_tenant_fk FOREIGN KEY (last_run_id, tenant_id)
    REFERENCES runs(id, tenant_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS github_deliveries (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  source_id CHAR(36) NOT NULL,
  delivery_id VARCHAR(128) NOT NULL,
  thread_ticket_id CHAR(36) NULL,
  run_id CHAR(36) NULL,
  thread_id CHAR(36) NULL,
  event_type VARCHAR(32) NOT NULL,
  action VARCHAR(32) NOT NULL,
  actor VARCHAR(100) NOT NULL,
  issue_number INT UNSIGNED NULL,
  issue_url VARCHAR(2048) NULL,
  issue_title VARCHAR(500) NULL,
  message_text TEXT NULL,
  mandate_snapshot TEXT NULL,
  admission ENUM('explicit','context','ignored') NOT NULL,
  outcome VARCHAR(32) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY github_deliveries_source_delivery (source_id, delivery_id),
  KEY github_deliveries_tenant_created (tenant_id, created_at),
  KEY github_deliveries_run_tenant (run_id, tenant_id),
  CONSTRAINT github_deliveries_source_tenant_fk FOREIGN KEY (source_id, tenant_id)
    REFERENCES github_sources(id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT github_deliveries_ticket_tenant_fk FOREIGN KEY (thread_ticket_id, tenant_id)
    REFERENCES github_issue_threads(id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT github_deliveries_run_tenant_fk FOREIGN KEY (run_id, tenant_id)
    REFERENCES runs(id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT github_deliveries_thread_tenant_fk FOREIGN KEY (thread_id, tenant_id)
    REFERENCES threads(id, tenant_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
