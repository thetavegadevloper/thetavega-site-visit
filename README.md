# Thetavega Site Visit backend v1.6

This Node/Express backend is separate from the Android app and Payroll web application. PostgreSQL stores employees, sites, project tasks, GPS attendance, and approvals.

Run locally:

```powershell
cd C:\Users\praja\site-visit-backend
npm install
npm run db:init
npm test
npm start
```

`npm run db:init` executes 001, 002 and 003 additive scripts and does not drop existing data. Before changing a production DB, back it up. Site radius may be edited from `PATCH /api/v1/management/sites/:id` by management accounts; check-in can include `site_id: null` for remote work or a valid assigned site. Off-site check-ins require a reason and are stored as PENDING for review via the management attendance page. Geo location is a one-time foreground fix at check-in and checkout, not persistent live tracking. See `../DEPLOY_RENDER.md` for hosting.
