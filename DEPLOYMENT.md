# KBI Vercel Deployment

This project publishes the Supplier Portal at `/` and the internal KBI app at `/kbi.html`. Both use Google Sheets through the Apps Script API. Local mock data, seeded demo credentials, and the Apps Script backend source are not included in the Vercel build output.

## 1. Prepare Apps Script

1. Back up the production spreadsheet and confirm its `Users`, `DB_Suppliers`, `DB_MasterPart`, `Orders_DN`, `Order_Items`, and `Kanban_List` sheets.
2. Before launch, replace the seeded/default account passwords and confirm every active user has the intended role. The current Apps Script setup stores passwords in the `Users` sheet as plain text; restrict spreadsheet access to trusted administrators.
3. Add the updated `google_apps_script_backend.js` to the Apps Script project. Keep the existing HTML files there if the Supplier Portal will continue to run from Apps Script.
4. In the Apps Script editor, run `setupDatabase_()` only if the database has not already been initialized.
5. In **Project Settings → Script properties**, add `VERCEL_API_SECRET` with a newly generated, long random value. Do not put that value in source code or commit it.
6. Deploy the Apps Script project as a **Web app**, executing as the project owner. Use the access setting required for the existing Supplier Portal; the API itself is additionally gated by the shared secret and session checks. Copy the deployed `/exec` URL.
7. Deploy a new version after any backend change. The Vercel environment variable must use the current deployment URL.

## 2. Create the private GitHub repository

Create a **private** repository, then from this project directory run:

```powershell
git init
git add .
git commit -m "Prepare KBI internal app for Vercel"
git branch -M main
git remote add origin https://github.com/<account>/<private-repository>.git
git push -u origin main
```

The generated `dist/` folder and local environment files are ignored. Review the files staged for the private repository before pushing.

## 3. Configure Vercel

1. Import the private GitHub repository into Vercel and select the production branch.
2. Use the repository root as the project root. The included `vercel.json` runs `node build.js` and publishes only `dist/`.
3. Add these environment variables for **Production**:

   | Name | Value |
   | --- | --- |
   | `GAS_WEB_APP_URL` | Current Apps Script `/exec` URL |
   | `GAS_API_SECRET` | The exact same random value as Apps Script `VERCEL_API_SECRET` |
   | `APP_ORIGIN` | Exact production origin, e.g. `https://your-project.vercel.app` (no trailing slash) |

4. Deploy. After changing environment variables or Apps Script code, redeploy as needed.
5. Visit the production URL to open the Supplier Portal. Open `/kbi.html` for the internal PPC, Master Part, and Warehouse app. Verify supplier login/data isolation and internal login/data loading against the live spreadsheet. Verify DN upload, export, and warehouse scanning with authorized test data before launch.

The Vercel API rejects requests from origins other than `APP_ORIGIN`. Preview deployments will not work until a separately controlled preview origin is configured. Do not weaken this check or put the API secret in browser code. Local `file://` and localhost previews intentionally retain mock data; use the deployed URL to test the live database.

## PWA notes

The production build generates separate Supplier and Internal web app manifests, a root-scoped service worker, and PNG app icons. It caches only the static app shell and icons; `/api/` requests and live user data are never cached. Install the relevant app from its production HTTPS page using the browser's install option.
