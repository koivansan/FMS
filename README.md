# Mumbai Customer Management System (FMS)

Updated starter for your Google Sheets + Google Apps Script workflow.

## Files
- `Code.gs` — Apps Script backend: role-based access, customer records, stage completion timestamps, status classification and reports.
- `Index.html` — responsive dashboard interface.
- `index.html` — GitHub Pages landing/instructions page.

## Deploy the live dashboard
The interactive dashboard uses Apps Script HTML Service and `google.script.run`. GitHub Pages cannot execute that API directly. GitHub hosts the source; the live app is served by the Apps Script Web App.

1. Open the target Google Sheet.
2. Select **Extensions → Apps Script**.
3. Replace the script contents with this repository's `Code.gs`.
4. Add an HTML file named exactly `Index` and paste `Index.html`.
5. Save, select `setupFms`, and run it once. Approve permissions. It creates `FMS Customers` and `FMS Users`, and adds the deploying account as Admin if the users sheet is empty.
6. In `FMS Users`, add each staff member's Google account email, display name, role (`Staff` or `Manager`), and set Active to TRUE. Admins can also add users from the Staff tab.
7. Deploy → New deployment → Web app. Configure the Workspace deployment so the signed-in user's email is available to Apps Script. Test identity with each account before entering live customer data.
8. Open the deployment's `/exec` URL.

## Included
- Admin, Manager and Staff roles.
- Staff see/edit records assigned to their email; Admin and Manager can view and assign all records.
- Add/edit customer records and Active / Completed / Cancelled statuses.
- Stage 1/2/3 actual completion timestamps.
- Early / On Time / Late classification against each stage's committed date.
- KPI cards, overall status doughnut, stage workload bars, date-wise completion report and staff directory.
- Responsive interface.

## Security and deployment caveats
- User identity relies on `Session.getActiveUser().getEmail()`. This is intended for a Google Workspace deployment where Apps Script reliably exposes the signed-in user's email. Verify this with real Staff, Manager and Admin accounts before use. If email is blank, do not switch blindly to execute-as-user while sharing the underlying Sheet with staff: direct Sheet access could expose all customer rows.
- Keep the Google Sheet private to administrators. Do not publish the spreadsheet or place secrets in this repository.
- The underlying Sheet must remain inaccessible to ordinary staff; row restrictions are enforced in Apps Script.
- Back up the Sheet before migrations or live use. The existing FMS columns are preserved; a Customer Email column is appended if missing.
- This is an MVP. Add audit logs, login alerting, tested identity enforcement and a security review before using sensitive customer data.
