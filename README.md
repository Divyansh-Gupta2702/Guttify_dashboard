# MetaLeads CRM

A full-stack web service for scraping incoming **Meta Lead Ads** notifications from Gmail, distributing leads to calling agents via Round-Robin, managing agent calls and multi-product orders, confirming and dispatching orders as a Manager, and tracking live conversion and daily target metrics on a dashboard.

---

## Features

- **Gmail Lead Scraping (IMAP & OAuth2) + Simulator**
  - Connects to Gmail via **IMAP (Email + 16-character App Password)** (`imapflow` + `mailparser`) or **Google OAuth 2.0** (`googleapis`).
  - Parses plain-text and HTML Meta Lead notification emails (`Full Name`, `Phone Number`, `Email`, `City`, `Campaign Name`, `Form Name`, `Notes`) and deduplicates by message ID.
  - Includes a built-in **Meta Lead Email Simulator** and **Raw Email Importer** for testing without live Gmail credentials.
- **Round-Robin Lead Distribution & Agent Limits**
  - Automatically distributes incoming leads cyclically across active, approved calling agents.
  - Supports a per-agent **`Leads Allowed`** cap (blank = unlimited) configured by Managers in **Settings**; agents at capacity are skipped until limits increase.
- **Agent Registration by Private IP & Manager Approval**
  - Custom Node server wrapper (`server.mjs`) captures each device's private LAN IP (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`) and rejects public IPs during self-registration.
  - Agents can sign up on `/login` (**Agent Sign Up (IP)**) using their detected private IP + password. New signups start as `PENDING` and must be approved by a Manager before signing in or receiving Round-Robin leads.
- **Agent Calling Queue & Multi-Product Order Placement**
  - Agents view their assigned leads on `/leads` with click-to-call (`tel:`), call outcome logging (`CONTACTED`, `NO_ANSWER`, `CALLBACK_SCHEDULED`, `NOT_INTERESTED`), and **Place Order** actions.
  - **LifeChart Ayurveda Product Autocomplete**: Typing any keyword suggests full official product titles synced from `lifechartayurveda.in`, with **custom unit pricing** and **multi-product** line items (`+ Add Another Product`).
  - **Shiprocket Pincode Validation**: Validates 6-digit Indian delivery pincodes against Shiprocket (validation + City/State lookup only, without COD/prepaid serviceability badges).
  - **Searchable City & State Fields**: Typing a city searches Indian cities/aliases and auto-fills the corresponding State.
  - **Agent-Only Pre-Dispatch Order Editing**: Agents (not Managers) can re-edit order details on `/leads` or `/orders` anytime before the order is `DISPATCHED` or `CANCELLED`.
- **Manager Order Confirmation & Dispatch**
  - Managers review agent-submitted orders on `/orders`, **Confirm** orders, and **Dispatch** them with courier partner and tracking/AWB numbers (or **Cancel**).
- **Analytics Dashboard (`/`)**
  - **Leads That Came**, **Distributed to Agents**, **Orders Dispatched**, **Overall Conversion Rate**, and **Daily In-Transit Total**.
  - Per-agent table showing **Distributed / Allowed**, **Contacted**, **Submitted**, **Dispatched**, **In-Transit Today / Daily Target** (with a **Target Hit** checkmark once daily dispatched value meets the target), and **Conversion Rate (%)** (`Dispatched Orders ÷ Distributed Leads × 100`).

---

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Database**: SQLite with Prisma ORM (`@prisma/client`)
- **Auth**: HTTP-only signed JWT sessions (`jose`) + `bcryptjs`
- **Integrations**: `imapflow`, `mailparser`, `googleapis`, Shiprocket V2 API
- **Testing**: Vitest (`vitest run`)

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and update values as needed:
```bash
cp .env.example .env
```

> **Important (`.env` escaping):** Next.js uses `dotenv-expand`, so if any password in `.env` contains `$`, escape it as `\$` (for example, `my\$pass`).

Key variables in `.env`:
- `DATABASE_URL`: SQLite connection string (default `"file:./dev.db"`).
- `AUTH_SECRET`: Long random string for signing session cookies.
- `GMAIL_DEFAULT_QUERY`: Search query for scraping Meta lead emails (e.g., `from:facebookmail.com OR subject:"New lead"`).
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI`: Optional Google Cloud OAuth2 credentials (if using OAuth2 instead of Gmail IMAP).
- `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` / `SHIPROCKET_PICKUP_POSTCODE`: Shiprocket API User credentials and your warehouse's 6-digit pickup pincode for delivery pincode validation.

### 3. Set Up Database & Seed Accounts
```bash
npm run db:push
npm run db:seed
```

### 4. Run the Server
```bash
# Development server (binds 0.0.0.0:3000 and prints private LAN URL for agents)
npm run dev
```
For production:
```bash
npm run build
npm run start
```

Open `http://localhost:3000/login` in your browser (or `http://<your-private-lan-ip>:3000/login` from other devices on the same Wi-Fi/LAN).

---

## Demo Accounts

After running `npm run db:seed`, the following accounts are available (password: `Demo@123`):

| Role | Name | Email |
| --- | --- | --- |
| **Manager** | Alex Morgan (Manager) | `manager@metaleads.local` |
| **Agent** | Riya Kapoor | `riya@metaleads.local` |
| **Agent** | Arjun Malhotra | `arjun@metaleads.local` |
| **Agent** | Meera Joshi | `meera@metaleads.local` |

---

## Available Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Starts `server.mjs` in development mode with LAN IP detection |
| `npm run build` | Builds the production Next.js bundle |
| `npm run start` | Starts `server.mjs --prod` in production mode |
| `npm test` | Runs Vitest unit tests (`vitest run`) |
| `npm run typecheck` | Runs TypeScript compiler checks (`tsc --noEmit`) |
| `npm run db:push` | Pushes Prisma schema changes to SQLite |
| `npm run db:seed` | Seeds default Manager/Agent accounts and LifeChart product catalog |

---

## Project Structure

```text
├── server.mjs                    # Custom HTTP server wrapper passing private socket IP
├── prisma/
│   ├── schema.prisma             # SQLite schema (User, Lead, CallLog, Order, OrderItem, Product, etc.)
│   └── seed.ts                   # Seeds demo accounts & LifeChart catalog
└── src/
    ├── app/
    │   ├── page.tsx              # Analytics Dashboard
    │   ├── login/page.tsx        # Sign In & IP-based Agent Sign Up
    │   ├── leads/page.tsx        # Leads & Calling Queue + Order Placement/Edit Drawer
    │   ├── orders/page.tsx       # Manager Confirmation & Dispatch + Order Editing
    │   ├── settings/page.tsx     # Gmail IMAP/OAuth2, Shiprocket, Agent Limits & Approvals
    │   └── api/                  # REST Route Handlers (auth, gmail, leads, orders, products, shiprocket)
    ├── components/
    │   ├── AppShell.tsx          # Authenticated navigation shell
    │   ├── PlaceOrderForm.tsx    # Multi-product autocomplete, Shiprocket pincode & city/state form
    │   └── StatusBadge.tsx       # Lead & order status badges
    └── lib/
        ├── analytics.ts          # Dashboard KPIs, conversion rates & daily in-transit target math
        ├── auth.ts               # JWT cookie sessions & password hashing
        ├── distribution.ts       # Transactional Round-Robin assignment with leadsAllowed caps
        ├── email-parser.ts       # Meta Lead email parser (plain text & HTML)
        ├── gmail.ts              # Gmail IMAP & OAuth2 scraping logic
        ├── india-locations.ts    # Indian cities & states search
        ├── ip.ts                 # Private LAN IP detection & normalization
        ├── products.ts           # LifeChart Ayurveda catalog seeding & live sync
        └── shiprocket.ts         # Shiprocket authentication & pincode validation
```
