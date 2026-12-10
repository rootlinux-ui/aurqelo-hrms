# Aurqelo

A multi-company HR portal for employees, managers, HR and payroll.

## Start it (easiest)

1. Install Docker Desktop.
2. Open a terminal in this folder and run:

       docker compose up -d --build

3. Open http://localhost:4000 and click **Create your company account**.

To try it with sample data instead:

    docker compose exec app node src/seed.js

Sign in with company code `DEMO`, password `Demo@12345`, and one of:
`ADMIN` (administrator), `HR001` (HR), `PAY001` (payroll), `MGR001` (manager), `EMP001` (employee).
**Do not load the demo company on a live system** — its password is public.

## Start it without Docker

Needs Node.js 22 and PostgreSQL 16.

    cd client && npm install && npm run build
    cd ../server && npm install && copy .env.example .env     (Mac/Linux: cp)
    npm start

## What is inside

| Who | What they can do |
|---|---|
| Employee | Check in/out, attendance corrections, leave and balances, payslips, expense claims with receipts, documents and policies, HR letters, assets, goals and self review, training, help desk, resignation, directory, announcements, notifications |
| Manager | Approve leave, attendance and expenses; team attendance and leave; shift roster; team reviews and training |
| HR | Employees (add, edit, Excel/CSV import, reset password), recruitment pipeline, onboarding and exit checklists, assets, document verification, letters, company setup, holidays, leave types, reports |
| Payroll | Salary structures, monthly payroll (draft → approved → paid), payslips, salary sheet export, expense payments |
| Administrator | Everything above, settings, and the activity log |

Each company's data is separate. Staff sign in with company code + Employee ID + password.

## First-day checklist for a new company

1. **Company setup**: departments, designations, locations, shifts, holidays, leave types.
2. **Settings**: weekly off, late-mark grace time, PF / ESI / professional tax.
3. **Employees**: add or import people, set "Reports to", share the temporary passwords.
4. **Salaries & payroll**: enter each salary.

## Payroll: please check before using for real

- Defaults: PF 12% of Basic up to a ₹25,000 wage ceiling; ESI 0.75% employee / 3.25% employer up to ₹21,000 gross; professional tax 0.
- Income tax (TDS) is typed in per employee. It is not calculated.
- Not included: EPS/EPF split and admin charges, labour welfare fund, bonus, gratuity, full and final settlement amounts,
  PF/ESI return files, Form 16, the labour-code "wages" definition, or special ESI contribution-period rules.
- One setting applies to every month. Recalculating a month from before 17 September 2026 would use the new PF ceiling.
- Run one month in parallel with your current payroll and have your accountant confirm it.

## Not included yet

Biometric device sync, email/SMS/WhatsApp alerts (alerts show inside the portal), single sign-on, two-factor login,
subscription billing, and a super-admin screen to manage all companies.

## Before putting it on the internet

- Serve it only over HTTPS (reverse proxy such as Nginx or Caddy).
- Set `DB_PASSWORD`, and `ALLOW_SIGNUP=false` once your companies are registered.
- Back up both the database **and** the `hrms_secrets` volume. Without it, saved bank and PAN numbers cannot be read.
- Get a security review; this build has automated tests but no independent audit.

## Upgrading from the earlier starter

This version uses a new database layout (and the `pg` driver instead of Prisma). It does **not** migrate data from the
old starter. Use a new, empty database.

## Tests

    cd server
    DATABASE_URL=postgresql://user:pass@localhost:5432/empty_test_db npm test


## Free cloud deployment (Render + Supabase)

This repository includes `render.yaml` for a free Render Docker web service. Use a Supabase Free PostgreSQL project for the persistent database.

1. Push this folder's contents to a new GitHub repository (the `Dockerfile`, `render.yaml`, `client/`, and `server/` must be at repository root).
2. Create a Supabase project on the Free plan. In Project Settings / Database, copy the PostgreSQL connection string. Use the connection string format expected by `pg`; URL-encode any special characters in the password. For Render, use the Supabase Session pooler connection string (port 5432), which avoids relying on IPv6-only direct connectivity. Copy the full URI from Supabase Connect; do not construct the pooler hostname yourself.
3. In Render, choose New > Blueprint, connect the GitHub repository, and deploy the `render.yaml` blueprint. The included configuration binds the Docker app to Render port 10000 on 0.0.0.0.
4. When prompted, set `DATABASE_URL` to the Supabase PostgreSQL connection string. Render generates `JWT_SECRET` and `DATA_KEY` for the service. Keep both values stable; never regenerate `DATA_KEY` after encrypted bank/PAN data has been saved. Back up these values securely.
5. Wait for deployment. Check `https://YOUR-SERVICE.onrender.com/api/health` and expect `{"ok":true}`. The database schema is applied automatically at server startup.
6. Open the service URL, create the first company account, and immediately create an administrator and HR user. After initial company registration, set `ALLOW_SIGNUP=false` in Render and redeploy so public company signup is disabled.
7. Do not load demo seed data on a live system.

### Free-tier limitations and data protection

- Supabase Free currently includes 500 MB PostgreSQL database storage and 1 GB file storage, but this app stores uploaded documents and receipts in PostgreSQL `bytea`; those uploads therefore consume the 500 MB database allowance, not the separate file-storage allowance.
- Supabase Free projects can be paused after a week of low activity and do not include automatic backups. Export the database regularly and store backups securely.
- Render Free web services sleep after 15 minutes without traffic and can take about a minute to wake. Their local filesystem is ephemeral. This app's uploaded files are stored in PostgreSQL, but the encryption keys must be set as stable Render environment variables as above.
- Free hosting is suitable for a pilot/demo, not dependable production HR or payroll. Before real employee data, payroll, bank or PAN data is entered, arrange independent security review, reliable backups, access review, and a paid production plan with support and recovery guarantees.
