# FitnessBooker

FitnessBooker is an AI-assisted, full-stack fitness studio scheduling prototype built with Replit. I created it to help appointment-based studios replace manual scheduling with a self-service booking system and a dedicated staff dashboard.

Its smart scheduling algorithm dynamically manages available time slots, encouraging customers to book consecutive or nearby sessions. This is especially useful for studios that operate around scheduled appointments rather than staying open all day. By grouping bookings together and expanding availability as demand increases, the system helps minimize idle time and make better use of staff and studio resources.

FitnessBooker also supports automated WhatsApp notifications through Twilio, including session reminders, booking updates, and cancellations, when messaging is configured and customers have opted in.

## Features
- Customer booking calendar, session balances and cancellation flows
- Admin dashboard for customer management, studio hours, scheduling and analytics
- Configurable capacity and smart time-slot expansion based on booking utilization
- Phone-based OTP authentication and optional Twilio SMS / WhatsApp notifications
- Session packages, payment records and reminder workflows
- Hebrew-first interface with right-to-left layout

## Screenshots

Screenshots of the running application in its Hebrew-first, right-to-left interface, using fictional demo customers, bookings and payment records.

| Customer login | Customer booking & session overview |
| --- | --- |
| ![Phone-based login](docs/screenshots/01-login.png) | ![Customer booking calendar and upcoming sessions](docs/screenshots/02-customer-booking.png) |

| Staff analytics dashboard | Staff scheduling interface |
| --- | --- |
| ![Staff dashboard with booking and revenue analytics](docs/screenshots/03-admin-dashboard.png) | ![Staff scheduling and manual booking](docs/screenshots/04-admin-scheduling.png) |

## Architecture

| Layer | Technologies |
| --- | --- |
| Client | React, TypeScript, Vite, Tailwind CSS, Radix UI, TanStack Query |
| API | Node.js, Express, Passport, Zod |
| Persistence | PostgreSQL, Drizzle ORM (Neon serverless driver) |
| Notifications | Twilio, node-schedule |
| Tests | Vitest |

```text
client/src/     Customer and admin interfaces
server/         Express API, authentication and domain services
db/             Database schema and connection
tests/          Session and scheduling tests
```

## Getting started

Use Node.js 20+ and a disposable Neon PostgreSQL database. Never use real customer data for a public demo.

```bash
npm ci
cp .env.template .env
openssl rand -hex 32
```

Set `DATABASE_URL` and the generated `SESSION_SECRET` in `.env`. For a local-only demo with fake data, explicitly set `ALLOW_INSECURE_DEV_OTP=true`. The app otherwise requires a configured SMS provider to send OTP. The default development listener is loopback-only.

```bash
npm run db:push
npm run dev
```

Open http://localhost:5000. Initialize the studio via the dashboard. Register a synthetic customer and verify their phone. An administrator must be provisioned by a trusted database operator by setting the intended account's `is_admin` field; there is no default admin account or password. Configure payment and messaging destinations in your own instance rather than using live business links.

## Checks

```bash
npm run check
npm test
npm run build
```

## Project status

This is an AI-assisted portfolio prototype, not a production-ready booking service. Before handling real customers, review authentication and abuse prevention, session persistence, concurrent booking transactions, data retention and privacy, timezone handling, dependency security, and payment/notification integrations. Do not expose the simulated OTP mode or use real phone numbers in demonstrations. Existing tests focus on scheduling and session tracking, and are not an end-to-end security assessment.

## Contributing

Issues and pull requests are welcome. Use synthetic data, keep secrets out of commits, and include tests for changes to booking and session logic.

## License

MIT — free to use, modify, and redistribute under the terms of [LICENSE](LICENSE).
