# Add fictional sample data to your registered AURQELO company

This script adds sample records to an organisation that has already been registered. It does not create a second `DEMO` organisation.

## Important safety notes

- Use this only in a test/pilot organisation. The people, contact details, job candidates, attendance, claims and workflow records are fictional.
- Do not run the older `server/src/seed.js` on your live company. That script creates a public `DEMO` tenant with a shared password.
- The sample accounts all receive the temporary password `ChangeMe@2026` by default and are marked to change it at first login. For a test environment, you can override it with `SAMPLE_TEMP_PASSWORD`.
- Do not enter real PAN, bank account, salary, or identity details into a demo dataset.
- This script is idempotent: if `SMP-HR01` already exists in the organisation, it exits without inserting duplicate sample data.

## Run on Render

1. Commit and push this updated project to the connected GitHub repository.
2. In Render, open the AURQELO web service and open **Shell**.
3. Render starts the container in `/app/server`, so run the script from the Shell prompt there:

   ```bash
   COMPANY_CODE=YOUR_COMPANY_CODE node src/seed-existing-company.js
   ```

   Replace `YOUR_COMPANY_CODE` with the company code used on the AURQELO sign-in page. Do not paste your database URL or passwords into chat.

4. The output lists the sample Employee IDs. All sample accounts use `ChangeMe@2026` and must change their password at first login.
5. Sign in with your actual company code and one of the sample Employee IDs.
6. Open Payroll as an administrator/payroll user, review salary structures and payroll settings, then calculate a draft payroll for the current month. Review the results before approving or marking anything paid.

## Sample data included

- Five locations: Head Office, Candolim, Ship, Hyatt Centric and Grand Hyatt.
- Departments and designations for HR, IT, Finance, Operations, Front Office, F&B, Housekeeping, Sales, Purchase and Security.
- HR, Payroll, Manager and employee accounts, plus salary structures.
- Attendance history, leave request, expense claim, helpdesk ticket and asset assignment.
- Recruitment vacancy and candidates at different stages.
- Onboarding and offboarding checklist tasks, a sample resignation, training enrolment, performance goal/review, holiday and announcement.

The script intentionally does not fabricate payslips. Generate a draft payroll in the Payroll module after reviewing the salary structures and statutory settings. Sample records should never be treated as actual payroll or compliance data.
