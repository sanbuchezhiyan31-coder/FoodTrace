# FoodTrace – Food Supply Chain & Traceability Platform

A starter full-stack college project with:
- React + TypeScript frontend (Vite)
- Node.js + Express backend
- SQLite database
- JWT authentication with customer, farmer and admin roles
- Farmer profiles with admin-controlled ratings (0–5)
- Customer reports against a specific farmer
- Admin verification/rejection of reports
- One 5% penalty per verified rating-reduction event, calculated from that farmer's eligible monthly earnings
- Admin access to users and products, including product deletion

## Requirements
- Node.js 18+
- npm

## Run the backend
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```
The API runs at http://localhost:5000. On first start, SQLite tables and demo accounts are created.

Demo accounts (change passwords before deployment):
- Admin: `admin@foodtrace.local` / `Admin@123`
- Farmer: `farmer@foodtrace.local` / `Farmer@123`
- Customer: `customer@foodtrace.local` / `Customer@123`

## Run the frontend
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173.

## Penalty rule
For a verified complaint where the admin actually reduces the farmer's rating:
`penalty = 5% × eligible earnings for the complaint's calendar month`.
Eligible earnings are the sum of completed orders for that farmer in that calendar month, before penalty deductions. Each report can create at most one penalty. Rejected reports and verified reports without a rating reduction create no penalty.

This is a project/demo implementation, not a production payment processor. Penalties are recorded as payable ledger entries; no money is automatically debited. Add legal review, farmer notice/appeal, payment-gateway integration and stronger operational security before real-world use.

## Notes
- Seed data is for local demonstration only.
- JWT secret and demo passwords must be changed before deployment.
- SQLite database is created at `backend/data/foodtrace.sqlite`.
