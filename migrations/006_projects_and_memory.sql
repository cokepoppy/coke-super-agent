CREATE TABLE IF NOT EXISTS agent_projects (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  routing_keywords JSON NOT NULL,
  repository VARCHAR(255) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY agent_projects_id_tenant (id, tenant_id),
  UNIQUE KEY agent_projects_tenant_name (tenant_id, name),
  KEY agent_projects_tenant_updated (tenant_id, updated_at),
  CONSTRAINT agent_projects_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS agent_memories (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  project_id CHAR(36) NULL,
  title VARCHAR(160) NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY agent_memories_id_tenant (id, tenant_id),
  KEY agent_memories_tenant_scope_updated (tenant_id, project_id, updated_at),
  CONSTRAINT agent_memories_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT agent_memories_project_tenant_fk FOREIGN KEY (project_id, tenant_id)
    REFERENCES agent_projects(id, tenant_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE runs
  ADD COLUMN project_id CHAR(36) NULL AFTER thread_id,
  ADD KEY runs_project_idx (tenant_id, project_id, updated_at),
  ADD CONSTRAINT runs_project_tenant_fk FOREIGN KEY (project_id, tenant_id)
    REFERENCES agent_projects(id, tenant_id) ON DELETE RESTRICT;
