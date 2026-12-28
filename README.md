# Guttify Dashboard

A full-stack web service for scraping incoming **Meta Lead Ads** notifications from Gmail, distributing leads to calling agents via Round-Robin, managing agent calls, scheduled callbacks, and multi-product orders, confirming/dispatching orders and tracking logistics (`In Transit`, `Delivered`, `RTO`), and monitoring daily, weekly, and monthly targets on a live dashboard.

---

## Features

- **Gmail Lead Scraping (IMAP & OAuth2) + Simulator**
  - Connects to Gmail via **IMAP (Email + 16-character App Password)** (`imapflow` + `mailparser`) or **Google OAuth 2.0** (`googleapis`).
  - Parses plain-text and HTML Meta Lead notification emails (`Full Name`, `Phone Number`, `Email`, `City`, `Disease`, `Campaign Name`, `Form Name`, `Notes`) and deduplicates by message ID.
  - Includes a built-in **Meta Lead Email Simulator** and **Raw Email Importer** for testing without live Gmail credentials.
- **Round-Robin Lead Distribution & Agent Limits**
  - Automatically distributes incoming leads cyclically across active, approved calling agents who have a positive **`Leads Allowed`** limit set.
  - Agents without a limit (`blank` or `0`) do not receive leads; when a new agent is added/approved with a limit, an existing agent's limit is increased in **Settings**, a lead is marked **Wrong Number**, or an order is **Dispatched** (freeing a lead slot), remaining unassigned leads are automatically distributed up to the configured limits.
  - Unassigning an `ASSIGNED` lead automatically resets its status back to `NEW`.
- **Agent Registration by Private IP & Manager Approval**
  - Custom Node server wrapper (`server.mjs`) captures each device's private LAN IP (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`) and rejects public IPs during self-registration.
  - Agents can sign up on `/login` (**Agent Sign Up (IP)**) using their detected private IP + password. New signups start as `PENDING` and must be approved by a Manager before signing in or receiving Round-Robin leads.
- **Agent Calling Queue, AM/PM Callback Reminders & Multi-Product Orders**
  - Agents view their assigned leads on `/leads` with click-to-call (`tel:`), call outcome logging (`CONTACTED`, `NO_ANSWER`, `CALLBACK_SCHEDULED`, `NOT_INTERESTED`, `WRONG_NUMBER`), and **Place Order** actions.
  - **12-Hour AM/PM Callback Scheduling & Reminders**: Scheduling a callback uses an interactive date + 12-hour AM/PM time picker (`CallbackDateTimePicker`). When a scheduled callback time arrives, `CallbackReminderWatcher` notifies the agent across any page with an in-app reminder card, audio chime, and browser desktop notification (with one-click **Open Lead**).
  - **LifeChart Ayurveda Product Autocomplete**: Typing any keyword suggests full official product titles synced from `lifechartayurveda.in`, with **custom unit pricing** and **multi-product** line items (`+ Add Another Product`).
  - **Shiprocket Pincode Validation**: Validates 6-digit Indian delivery pincodes against Shiprocket (validation + City/State lookup only, without COD/prepaid serviceability badges).
  - **Searchable City & State Fields**: Typing a city searches Indian cities/aliases and auto-fills the corresponding State.
  - **Agent-Only Pre-Dispatch Order Editing**: Agents (not Managers) can re-edit order details on `/leads` or `/orders` anytime before the order is `DISPATCHED` or `CANCELLED`.
- **Order Confirmation, Dispatch, Docket Upload & Logistics**
  - Dedicated workflow on `/orders` for confirming orders, dispatching with courier partner and tracking/AWB numbers, bulk printing, Excel export (with interactive `DatePicker`), bulk docket upload, and tracking shipment status (`In Transit`, `Delivered`, `RTO`).
- **Analytics Dashboard (`/`) & Monthly Reports (`/reports`)**
  - **Leads That Came**, **Distributed to Agents**, **Wrong Number**, **Orders Dispatched**, **Overall Conversion Rate**, and **In Transit / Delivered / RTO / Stuck > 5 Days** cards.
  - Per-agent **Conversion Rate for Every Agent** table showing **Distributed / Allowed** (always reflecting each agent's current active assigned leads vs. limit, independent of the selected time range), **Contacted**, **Submitted**, **Dispatched**, **Delivered / RTO**, **In-Transit Target** (with a **Target Hit** badge), and **Conversion Rate (%)** (`Dispatched Orders ÷ Distributed Leads × 100`).

---

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Database**: PostgreSQL (`pg`)
- **Auth**: HTTP-only signed JWT sessions (`jose`) + `bcryptjs`
- **Integrations**: `imapflow`, `mailparser`, `googleapis`, `nodemailer`, `xlsx`, Shiprocket V2 API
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
- `DATABASE_URL`: PostgreSQL connection string (e.g. `"postgresql://postgres:postgres@localhost:5432/guttify_dashboard?schema=public"`).
- `AUTH_SECRET`: Long random string (32+ chars) for signing session cookies.
- `ENCRYPTION_KEY`: Optional 32-byte key for encrypting stored integration credentials.
- `GMAIL_IMAP_EMAIL` / `GMAIL_IMAP_APP_PASSWORD`: Optional Gmail address and 16-character App Password to auto-connect Gmail IMAP from `.env` (optional `GMAIL_IMAP_HOST` / `GMAIL_IMAP_PORT` default to `imap.gmail.com` / `993`).
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`: Optional custom SMTP settings for Manager password-reset OTP emails (`smtp.gmail.com:465` by default).
- `GMAIL_DEFAULT_QUERY`: Search query for scraping Meta lead emails (e.g., `from:facebookmail.com OR from:privyr.com OR subject:"New lead"`).
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI`: Optional Google Cloud OAuth2 credentials (if using OAuth2 instead of Gmail IMAP).
- `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` / `SHIPROCKET_PICKUP_POSTCODE`: Shiprocket API User credentials and your warehouse's 6-digit pickup pincode for delivery pincode validation.

### 3. Set Up Database & Seed Catalog
```bash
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

## Docker Deployment

### Docker Compose (Recommended)

1. Configure your environment variables in `.env` (set a strong `AUTH_SECRET`, PostgreSQL settings, Shiprocket credentials, or Gmail/OAuth credentials):
   ```bash
   cp .env.example .env
   ```
2. Build and start the Postgres and app services:
   ```bash
   docker compose up -d --build
   ```
3. Check container health and logs:
   ```bash
   docker compose ps
   docker compose logs -f app
   ```

PostgreSQL data is persisted in the `postgres_data` volume and app data in `guttify_data`. On startup, `compose.yaml` connects `app` (`guttify-dashboard`) to `postgres` (`guttify-dashboard-postgres`) and runs schema/seed initialization (`AUTO_DB_PUSH=true`, `AUTO_DB_SEED=true`).

### Docker Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port exposed by the server |
| `DATABASE_URL` | `postgresql://postgres:postgres@postgres:5432/guttify_dashboard?schema=public` | PostgreSQL connection URL |
| `AUTO_DB_PUSH` | `true` | Initializes PostgreSQL tables on startup if they do not exist yet |
| `AUTO_DB_SEED` | `true` | Runs the seed script (`src/db/seed.ts`) on startup (skips if already seeded) |
| `AUTH_SECRET` | *(required)* | **Required** — random 32+ character secret for signing session JWT cookies |
| `INTERNAL_CRON_SECRET` | *(auto-generated)* | Secret for internal Gmail auto-sync requests |
| `HOST_LAN_IP` | *(auto-detected)* | Optional host LAN IP (e.g. `192.168.1.50`) displayed as the Private IP Signup URL when running inside a bridged Docker container |

Healthcheck endpoint: `GET /api/health` (returns HTTP `200` when the server and PostgreSQL database are ready).

### Private LAN IP Agent Signup in Docker

Docker's default bridge networking (`ports: 3000:3000`) NATs incoming connections through Docker's bridge gateway (e.g., `172.18.0.1`), so every agent would otherwise appear with the same gateway IP instead of their device's LAN IP:

- **Linux hosts**: Use host networking (`network_mode: host` in `compose.yaml` with `ports:` removed) so the container sees real LAN client IPs (`192.168.x.x`, `10.x.x.x`) and host network interfaces.
- **Windows / macOS (Docker Desktop)**: Docker Desktop runs inside a Linux VM with NAT, which hides LAN client IPs from containers even with host networking. Start the included zero-dependency host reverse proxy on Windows/macOS so real LAN client IPs are forwarded to the container:
  ```bash
  npm run proxy
  ```
  Then have agents open `http://<your-lan-ip>:8080/login` (e.g. `http://192.168.1.18:8080/login`). You can customize `PROXY_PORT` (default `8080`) and `TARGET_PORT` (default `3000`), or use the included `Caddyfile` (`caddy run --config Caddyfile`).

---

## First-Time Admin Setup

After running `npm run db:seed` (which initializes PostgreSQL tables and seeds the LifeChart product catalog), open `/login` in your browser. If no `ADMIN` account exists yet, you will see the **First-Time Setup** form to create your initial Admin account with your own email and password.

## Roles & Access Levels

| Role | Responsibilities |
| --- | --- |
| **`ADMIN`** | Full access: Gmail/Shiprocket settings, team onboarding/targets/passwords, lead & order management, logistics, and monthly reports. |
| **`TEAM_LEAD`** | Supervisor access: Dashboard, Monthly Reports (`/reports`), reassigning leads, and pausing/resuming agents. |
| **`CONFIRMATION_EXECUTIVE`** | Confirms or cancels agent-submitted orders on `/orders`. |
| **`DISPATCH_EXECUTIVE`** | Dispatches confirmed orders with courier/AWB details and bulk docket uploads on `/orders`. |
| **`LOGISTICS_EXECUTIVE`** | Tracks and updates shipment statuses (`In Transit`, `Delivered`, `RTO`) on `/orders`. |
| **`AGENT`** | Calling queue (`/leads`), logging call outcomes, scheduling AM/PM callbacks with reminders, and submitting/editing pre-dispatch orders. |

---

## Available Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Starts `server.mjs` in development mode with LAN IP detection |
| `npm run build` | Builds the production Next.js bundle |
| `npm run start` | Starts `server.mjs --prod` in production mode |
| `npm run proxy` | Starts the host reverse proxy (`host-proxy.mjs`) for LAN IP forwarding |
| `npm test` | Runs Vitest unit tests (`vitest run`) |
| `npm run typecheck` | Runs TypeScript compiler checks (`tsc --noEmit`) |
| `npm run db:seed` | Initializes PostgreSQL tables and seeds the LifeChart product catalog |

---

## Project Structure

```text
├── server.mjs                        # Custom HTTP server wrapper passing private socket IP
├── host-proxy.mjs                    # Optional host LAN IP forwarding proxy for Docker Desktop
├── compose.yaml                      # Docker Compose configuration (PostgreSQL + Next.js app)
└── src/
    ├── db/
    │   └── seed.ts                   # PostgreSQL schema initialization & LifeChart catalog seed
    ├── app/
    │   ├── page.tsx                  # Analytics Dashboard
    │   ├── login/page.tsx            # Sign In & IP-based Agent Sign Up
    │   ├── leads/page.tsx            # Leads & Calling Queue + Order Placement/Edit Drawer
    │   ├── orders/page.tsx           # Order Confirmation, Dispatch, Bulk Print & Logistics
    │   ├── reports/page.tsx          # Monthly Performance Reports
    │   ├── agents/page.tsx           # Team & Agent Management
    │   ├── settings/page.tsx         # Gmail IMAP/OAuth2, Shiprocket, Agent Limits & Approvals
    │   └── api/                      # REST Route Handlers (auth, gmail, leads, orders, products, shiprocket)
    ├── components/
    │   ├── AppShell.tsx              # Authenticated navigation shell & global reminder watcher
    │   ├── CallbackDateTimePicker.tsx# Date + 12-hour AM/PM callback scheduler
    │   ├── CallbackReminderWatcher.tsx# Cross-page due callback notifications & audio chime
    │   ├── DatePicker.tsx            # Interactive calendar date picker
    │   ├── PlaceOrderForm.tsx        # Multi-product autocomplete, Shiprocket pincode & city/state form
    │   └── StatusBadge.tsx           # Lead & order status badges
    └── lib/
        ├── analytics.ts              # Dashboard KPIs, conversion rates & target math
        ├── auth.ts                   # JWT cookie sessions & bcrypt password hashing
        ├── callback-time.ts          # 12-hour AM/PM callback time parsing & formatting
        ├── distribution.ts           # Transactional Round-Robin assignment with leadsAllowed caps
        ├── email-parser.ts           # Meta Lead email parser (plain text & HTML)
        ├── gmail.ts                  # Gmail IMAP & OAuth2 scraping logic
        ├── india-locations.ts        # Indian cities & states search
        ├── ip.ts                     # Private LAN IP detection & normalization
        ├── products.ts               # LifeChart Ayurveda catalog seeding & live sync
        └── shiprocket.ts             # Shiprocket authentication & pincode validation
```
