CREATE TABLE IF NOT EXISTS orgs (
  id serial PRIMARY KEY, name text NOT NULL, code text NOT NULL UNIQUE, address text,
  currency text NOT NULL DEFAULT 'INR', timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  settings jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS locations (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, name text NOT NULL, code text, address text, UNIQUE(org_id,name));
CREATE TABLE IF NOT EXISTS departments (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, name text NOT NULL, UNIQUE(org_id,name));
CREATE TABLE IF NOT EXISTS designations (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, name text NOT NULL, UNIQUE(org_id,name));
CREATE TABLE IF NOT EXISTS shifts (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, name text NOT NULL, start_time text NOT NULL, end_time text NOT NULL, break_minutes int NOT NULL DEFAULT 60, UNIQUE(org_id,name));

CREATE TABLE IF NOT EXISTS employees (
  id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, emp_code text NOT NULL,
  first_name text NOT NULL, last_name text NOT NULL DEFAULT '', email text, phone text,
  dob date, gender text, joining_date date NOT NULL, status text NOT NULL DEFAULT 'ACTIVE',
  emp_type text NOT NULL DEFAULT 'FULL_TIME',
  location_id int REFERENCES locations, department_id int REFERENCES departments,
  designation_id int REFERENCES designations, shift_id int REFERENCES shifts, manager_id int REFERENCES employees,
  address text, emergency_name text, emergency_phone text,
  bank_name text, bank_account text, ifsc text, pan text, uan text, exit_date date,
  role text NOT NULL DEFAULT 'EMPLOYEE', password_hash text NOT NULL,
  must_change boolean NOT NULL DEFAULT true, failed_logins int NOT NULL DEFAULT 0, locked_until timestamptz,
  token_version int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(org_id,emp_code));

CREATE TABLE IF NOT EXISTS files (id uuid PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, uploaded_by int REFERENCES employees, name text NOT NULL, mime text NOT NULL, data bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS holidays (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, name text NOT NULL, holiday_date date NOT NULL, location_id int REFERENCES locations);
CREATE TABLE IF NOT EXISTS leave_types (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, name text NOT NULL, annual_quota numeric(6,2) NOT NULL DEFAULT 0, paid boolean NOT NULL DEFAULT true, UNIQUE(org_id,name));
CREATE TABLE IF NOT EXISTS leave_adjustments (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, leave_type_id int NOT NULL REFERENCES leave_types, year int NOT NULL, days numeric(6,2) NOT NULL, reason text);
CREATE TABLE IF NOT EXISTS leave_requests (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, leave_type_id int NOT NULL REFERENCES leave_types, from_date date NOT NULL, to_date date NOT NULL, half_day boolean NOT NULL DEFAULT false, days numeric(6,2) NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'PENDING', approver_id int REFERENCES employees, note text, acted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS attendance (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, work_date date NOT NULL, check_in timestamptz, check_out timestamptz, status text NOT NULL DEFAULT 'PRESENT', late_minutes int NOT NULL DEFAULT 0, source text NOT NULL DEFAULT 'WEB', remarks text, UNIQUE(employee_id,work_date));
CREATE TABLE IF NOT EXISTS regularizations (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, work_date date NOT NULL, check_in text NOT NULL, check_out text NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'PENDING', approver_id int REFERENCES employees, note text, acted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS roster (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, work_date date NOT NULL, shift_id int REFERENCES shifts, week_off boolean NOT NULL DEFAULT false, UNIQUE(employee_id,work_date));

CREATE TABLE IF NOT EXISTS salary_structures (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL UNIQUE REFERENCES employees, basic numeric(12,2) NOT NULL DEFAULT 0, hra numeric(12,2) NOT NULL DEFAULT 0, special numeric(12,2) NOT NULL DEFAULT 0, other_allowance numeric(12,2) NOT NULL DEFAULT 0, other_deduction numeric(12,2) NOT NULL DEFAULT 0, tds numeric(12,2) NOT NULL DEFAULT 0, pf_applicable boolean NOT NULL DEFAULT true);
CREATE TABLE IF NOT EXISTS payroll_runs (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, month int NOT NULL, year int NOT NULL, status text NOT NULL DEFAULT 'DRAFT', created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz, paid_at timestamptz, UNIQUE(org_id,month,year));
CREATE TABLE IF NOT EXISTS payslips (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, run_id int NOT NULL REFERENCES payroll_runs ON DELETE CASCADE, employee_id int NOT NULL REFERENCES employees, days_in_month int NOT NULL, unpaid_days numeric(5,2) NOT NULL, gross numeric(12,2) NOT NULL, deductions numeric(12,2) NOT NULL, net numeric(12,2) NOT NULL, lines jsonb NOT NULL, UNIQUE(run_id,employee_id));

CREATE TABLE IF NOT EXISTS expenses (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, category text NOT NULL, amount numeric(12,2) NOT NULL, expense_date date NOT NULL, description text NOT NULL, file_id uuid REFERENCES files, status text NOT NULL DEFAULT 'PENDING', approver_id int REFERENCES employees, note text, acted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tickets (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, category text NOT NULL, subject text NOT NULL, description text NOT NULL, priority text NOT NULL DEFAULT 'NORMAL', status text NOT NULL DEFAULT 'OPEN', assigned_to int REFERENCES employees, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS ticket_comments (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, ticket_id int NOT NULL REFERENCES tickets ON DELETE CASCADE, author_id int NOT NULL REFERENCES employees, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS assets (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, tag text NOT NULL, name text NOT NULL, category text, serial_no text, status text NOT NULL DEFAULT 'AVAILABLE', employee_id int REFERENCES employees, assigned_on date, UNIQUE(org_id,tag));
CREATE TABLE IF NOT EXISTS documents (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int REFERENCES employees, title text NOT NULL, category text NOT NULL, file_id uuid NOT NULL REFERENCES files, verified boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS letters (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, letter_type text NOT NULL, purpose text, status text NOT NULL DEFAULT 'REQUESTED', body text, issued_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS jobs (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, title text NOT NULL, department_id int REFERENCES departments, location_id int REFERENCES locations, positions int NOT NULL DEFAULT 1, description text, status text NOT NULL DEFAULT 'OPEN', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS candidates (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, job_id int NOT NULL REFERENCES jobs, name text NOT NULL, email text, phone text, stage text NOT NULL DEFAULT 'APPLIED', rating int, notes text, file_id uuid REFERENCES files, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tasks (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, kind text NOT NULL, title text NOT NULL, owner text NOT NULL DEFAULT 'HR', done boolean NOT NULL DEFAULT false, due_date date, done_at timestamptz);
CREATE TABLE IF NOT EXISTS exits (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, resignation_date date NOT NULL, last_working_date date NOT NULL, reason text NOT NULL, status text NOT NULL DEFAULT 'SUBMITTED', interview_notes text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS goals (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, period text NOT NULL, title text NOT NULL, description text, progress int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS reviews (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, period text NOT NULL, status text NOT NULL DEFAULT 'SELF_PENDING', self_rating int, self_comments text, manager_rating int, manager_comments text, UNIQUE(employee_id,period));
CREATE TABLE IF NOT EXISTS courses (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, title text NOT NULL, description text, link text, mandatory boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS enrollments (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, course_id int NOT NULL REFERENCES courses ON DELETE CASCADE, employee_id int NOT NULL REFERENCES employees, due_date date, status text NOT NULL DEFAULT 'ASSIGNED', completed_at timestamptz, UNIQUE(course_id,employee_id));
CREATE TABLE IF NOT EXISTS announcements (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, title text NOT NULL, body text NOT NULL, pinned boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications (id serial PRIMARY KEY, org_id int NOT NULL REFERENCES orgs, employee_id int NOT NULL REFERENCES employees, title text NOT NULL, link text, is_read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_log (id serial PRIMARY KEY, org_id int NOT NULL, actor_id int, action text NOT NULL, entity text NOT NULL, entity_id text, detail jsonb, ip text, created_at timestamptz NOT NULL DEFAULT now());
