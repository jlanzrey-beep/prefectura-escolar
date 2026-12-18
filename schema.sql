CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS school_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  school_name text NOT NULL DEFAULT 'Mi escuela',
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO school_settings(id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','prefect')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION limit_prefects() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role='prefect' AND NEW.active AND (TG_OP='INSERT' OR OLD.role<>'prefect' OR NOT OLD.active) THEN
    IF (SELECT count(*) FROM users WHERE role='prefect' AND active) >= 10 THEN
      RAISE EXCEPTION 'La escuela ya tiene el máximo de 10 prefectos activos.' USING ERRCODE='P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enforce_prefect_limit ON users;
CREATE TRIGGER enforce_prefect_limit BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION limit_prefects();

CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_id text NOT NULL UNIQUE,
  full_name text NOT NULL,
  grade text NOT NULL,
  group_name text NOT NULL,
  age integer CHECK (age BETWEEN 3 AND 30),
  advisor_name text NOT NULL DEFAULT 'Pendiente de registrar',
  blood_type text NOT NULL DEFAULT 'No especificado',
  tutor_phones jsonb NOT NULL DEFAULT '[]'::jsonb,
  import_key text UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS students_group_idx ON students(grade,group_name,full_name);

CREATE OR REPLACE FUNCTION limit_students() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.active AND (TG_OP='INSERT' OR NOT OLD.active) AND (SELECT count(*) FROM students WHERE active) >= 1000 THEN
    RAISE EXCEPTION 'La escuela llegó al máximo de 1,000 estudiantes activos.' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enforce_student_limit ON students;
CREATE TRIGGER enforce_student_limit BEFORE INSERT OR UPDATE ON students FOR EACH ROW EXECUTE FUNCTION limit_students();

CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  author_id uuid NOT NULL REFERENCES users(id),
  type text NOT NULL DEFAULT 'Incidencia',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_student_created_idx ON reports(student_id,created_at DESC);

CREATE TABLE IF NOT EXISTS sync_receipts (
  client_operation_id uuid PRIMARY KEY,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
