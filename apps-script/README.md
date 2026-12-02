# Mumbai CMS 2.0 — Apps Script deployment

This folder contains an Apps Script-hosted dashboard and spreadsheet backend. It is separate from the legacy root Code.gs and Index.html; those root files are not modified.

## Files
- Code.gs — authentication, spreadsheet operations, customer/staff management, scheduling, history, reports and settings.
- Index.html — dashboard hosted by Apps Script. It uses google.script.run, not cross-origin fetch from GitHub Pages.
- appsscript.json — Apps Script V8 manifest.

## Installation
1. Back up the master spreadsheet.
2. Confirm CONFIG.SPREADSHEET_ID in Code.gs is the intended spreadsheet.
3. Open Extensions → Apps Script. Use a separate project if the legacy project must remain available.
4. Replace that project's Code.gs with this folder's Code.gs.
5. Add an HTML file named exactly Index and paste this folder's Index.html into it.
6. Enable the manifest in Project Settings if needed and compare/copy appsscript.json.
7. Run setupDatabase() and authorize it. It creates missing tabs and headers only on empty tabs. For existing tabs it checks required headings and stops if one is missing. It does not clear, rename or reorder existing data.
8. Run createFirstAdmin() from the editor. Choose a unique username and a password of at least 12 characters. It refuses to create a second active admin.
9. Deploy → New deployment → Web app. Set Execute as to the deploying account and choose access according to your organization's policy.
10. Open the deployed /exec URL and sign in.

## Spreadsheet schema
- Staff: staff_id, staff_name, mobile, email, status, created_at
- Customers: customer_id, customer_name, mobile, interest, visit_mode, requirement, visit_date, current_stage, assigned_staff_id, created_by, created_at, updated_at
- FMS_Tasks: task_id, customer_id, stage, task_date, task_time, status, assigned_staff_id, created_at, completed_at, cancelled_at, cancelled_reason
- FMS_History: history_id, customer_id, task_id, event_type, stage, old_visit_date, new_visit_date, details, performed_by, created_at
- Users: user_id, username, password_hash, salt, role, staff_id, is_active, created_at
- Settings: setting_key, setting_value, updated_at
- Reports: report_id, report_type, generated_at, generated_by, parameters, result_json
Do not rename these headings without a planned migration. Back up before schema changes.

## Implemented functions
- Password login/logout with salted SHA-256 password hashes and six-hour cache sessions.
- Live dashboard totals, customer registration/editing/search, staff creation, customer assignment and role checks.
- Three-stage tasks at 9:00 AM Asia/Kolkata: visit date minus two days, minus one day, and visit date.
- Completion of the active stage and activation of the next queued stage.
- Visit-date rescheduling, cancellation of old pending tasks, and recreation of remaining stages.
- FMS history, date-filtered completion reports, and admin settings.

## Operational notes
- Apps Script hosts this UI because it calls server functions with google.script.run. GitHub stores and versions the source; commits do not automatically update the deployed Apps Script project.
- After copying updates into Apps Script, create a new deployment version.
- Test with synthetic records first: admin login, add a test staff user, register a test customer, verify three task rows, complete each stage, reschedule another test customer, and inspect history.
- This is not a formal security audit. Protect the spreadsheet, restrict web-app access, use unique strong passwords, and back up data regularly.