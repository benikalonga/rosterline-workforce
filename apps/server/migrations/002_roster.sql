-- Workforce rostering. Workers are opaque WORKER_ codes; HR master data stays in your HRIS.

CREATE TABLE IF NOT EXISTS sites (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  currency CHAR(3) NOT NULL,
  holidays JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workers (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  site_code VARCHAR(32) NOT NULL,
  skills JSON NOT NULL,
  contract_minutes INT NOT NULL,
  max_minutes INT NOT NULL,
  hourly_rate BIGINT NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_worker_site FOREIGN KEY (site_code) REFERENCES sites (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shifts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  site_code VARCHAR(32) NOT NULL,
  shift_date DATE NOT NULL,
  start_time CHAR(5) NOT NULL,
  end_time CHAR(5) NOT NULL,
  skill VARCHAR(32) NOT NULL,
  headcount TINYINT NOT NULL,
  KEY idx_shift_date (site_code, shift_date),
  CONSTRAINT fk_shift_site FOREIGN KEY (site_code) REFERENCES sites (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assignments (
  shift_id CHAR(36) NOT NULL,
  worker_code VARCHAR(32) NOT NULL,
  assigned_by VARCHAR(64) NOT NULL,
  PRIMARY KEY (shift_id, worker_code),
  KEY idx_assign_worker (worker_code),
  CONSTRAINT fk_assign_shift FOREIGN KEY (shift_id) REFERENCES shifts (id),
  CONSTRAINT fk_assign_worker FOREIGN KEY (worker_code) REFERENCES workers (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_days (
  worker_code VARCHAR(32) NOT NULL,
  leave_date DATE NOT NULL,
  leave_type ENUM('ANNUAL','SICK','TRAINING','OTHER') NOT NULL,
  recorded_by VARCHAR(64) NOT NULL,
  PRIMARY KEY (worker_code, leave_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS published_weeks (
  site_code VARCHAR(32) NOT NULL,
  week_start DATE NOT NULL,
  published_by VARCHAR(64) NOT NULL,
  published_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (site_code, week_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS swaps (
  id CHAR(36) NOT NULL PRIMARY KEY,
  site_code VARCHAR(32) NOT NULL,
  shift_id CHAR(36) NOT NULL,
  from_worker VARCHAR(32) NOT NULL,
  to_worker VARCHAR(32) NOT NULL,
  status ENUM('REQUESTED','ACCEPTED','APPROVED','DECLINED') NOT NULL DEFAULT 'REQUESTED',
  decided_by VARCHAR(64) NULL,
  CONSTRAINT fk_swap_shift FOREIGN KEY (shift_id) REFERENCES shifts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
