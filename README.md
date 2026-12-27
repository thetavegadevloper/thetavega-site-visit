# THETAVEGA Site Visit Backend v1.7

Node.js + Express + PostgreSQL. **Render Web Service -> Neon PostgreSQL**, separately from the Android APK and Payroll.

### Update existing deployment

```powershell
cd C:\Users\praja\site-visit-backend
npm install
npm run db:init
npm test
npm start
```

`npm run db:init` runs migrations 001–005; backs up Neon first. Existing employee codes/attendance preserved. New employee codes generated with a PostgreSQL sequence (`TV-######`). Department/designation masters provide registration dropdowns, with privileges guarded separately by user role. All active employees can access all active sites; project assignments still control task team selection. Remote check-ins save current GPS and reason for management review.

Management attendance report: `GET /api/v1/management/reports/attendance?from=2026-12-01&to=2026-12-27` (JWT management role); `POST /api/v1/management/reports/attendance/export-ticket` with `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "employee_id": null }` returns a one-time URL. Open URL to download `.xlsx` within 90 seconds. No session JWT is embedded in the link. The report includes employees even if they have not checked in, and times are shown in IST. XLSX export uses `exceljs` dependency.

Public master dropdowns endpoint: `GET /api/v1/lookups/people` (names only). Management master modification: `/api/v1/management/masters/departments` and `/designations` requires HR/Admin/Super Admin.

Render settings (backend-only GitHub repository): build `npm install`; start `npm run db:init && npm start`; health `/api/v1/health/db`; set `DATABASE_URL` to the Neon Postgres URL, keep the same private `JWT_SECRET`, `NODE_ENV=production`, and never upload `.env` to GitHub. See root `INSTALL_V17_WINDOWS.md`.
