# Mumbai FMS — Public frontend

This repository hosts the public GitHub Pages frontend for Mumbai CMS 2.0. The CMS 2.0 private repository remains the source of truth for backend logic.

## Deployment

1. Publish the root of the `cms2-github-pages-bridge` branch with GitHub Pages.
2. Deploy the updated private CMS 2.0 Apps Script project as a Web App (execute as **Me**, access **Anyone**).
3. Open the GitHub Pages site and enter the Apps Script deployment URL ending in `/exec` in the connection field.
4. Sign in with an existing CMS 2.0 username and password.

See the private `koivansan/Mumbai-CMS-2.0` repository README for backend bridge deployment and security details.

## Scope and data safety

- This public repository contains the static frontend only; it does not contain the proxy secret.
- `koivansan/Mumbai-CMS-2.0` remains the source of truth for CMS backend and authentication.
- Google Sheets remains unchanged. Do not run database setup or migration functions for this frontend release.
- The unrelated `koivansan/Mumbai-` sample dashboard is not part of this deployment.