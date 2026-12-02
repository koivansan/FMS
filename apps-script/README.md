# Apps Script backend

This folder contains the separate Google Apps Script backend for Mumbai CMS 2.0. It does not replace the legacy root `Code.gs`, `Index.html`, or dashboards.

## Setup

1. Back up the master spreadsheet before setup.
2. Open the master spreadsheet and choose **Extensions → Apps Script**.
3. Create a script project (or use a dedicated project) and paste `Code.gs`.
4. In **Project Settings**, enable showing the appsscript.json manifest, then copy `appsscript.json`.
5. Run `setupDatabase()` and authorize it. It creates missing tabs and headers. It never clears data. If an existing tab has incompatible headers, setup stops and asks for manual review.
6. Run `createAdminUser()` and enter a unique username and strong password in the prompts. No default credentials are stored in this repository.
7. Deploy as a Web app. Execute as the deploying account; restrict access as appropriate for your organization. Copy the deployment URL.
8. Test login and all actions with synthetic data before using real customer records.

## Sheets

Creates/checks: `Staff`, `Customers`, `FMS_Tasks`, `FMS_History`, `Users`, `Settings`, and `Reports`. The legacy tabs, if any, are left untouched.

Add staff rows in the `Staff` tab before registering customers. A staff user must have a matching `staffId` in `Users` and `Staff`. Roles are `admin`, `manager`, or `staff`; set `active` to TRUE.

## Scheduling

- Stage 1: visit date minus 2 calendar days, 9:00 AM Asia/Kolkata.
- Stage 2: visit date minus 1 calendar day, 9:00 AM Asia/Kolkata.
- Stage 3: visit date, 9:00 AM Asia/Kolkata.
- Only the first unfinished stage is Active; later stages are Queued.
- Completion records history and activates the next queued stage.
- Rescheduling preserves the active stage, archives/cancels queued stages, and rebuilds subsequent stages from the new visit date.

## API contract

The backend implements the URL-encoded POST contract in `src/services/api.js`: `login`, `logout`, `getSession`, `registerCustomer`, `getTodayTasks`, `completeTask`, and `rescheduleVisit`.

## Important deployment limitation

Google Apps Script ContentService does not offer a dependable way to set arbitrary CORS response headers. A successful deployment therefore does **not** guarantee that a browser-hosted GitHub Pages frontend can read the response using `fetch()`. Test from the actual GitHub Pages origin before integration. Do not work around this with `no-cors` (responses become unreadable) or unauthenticated JSONP. If direct cross-origin fetch is blocked, the architecture needs a supported CORS-capable API layer or an Apps Script-hosted frontend using `google.script.run`. Do not expose customer data until this is resolved and reviewed.

## Security and limitations

This is an initial integration foundation, not a security audit. Sessions are short-lived Apps Script cache entries and may expire early. Passwords are salted and iteratively SHA-256 hashed, but this is not a substitute for a dedicated identity provider or independent security review. Use HTTPS, unique strong passwords, least-privilege deployment settings, synthetic test data, and periodic backups. Never commit deployment URLs containing secrets, credentials, tokens, or customer data.
