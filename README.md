# FitnessBooker

An AI-assisted, full-stack fitness studio scheduling prototype built with Replit. I created it to explore how a small studio could replace manual appointment coordination with a self-service booking system and a dedicated staff dashboard.

## Features
- Customer booking calendar, session balances and cancellation flows
- Admin dashboard for customer management, studio hours, scheduling and analytics
- Configurable capacity and smart time-slot expansion based on booking utilization
- Phone-based OTP authentication and optional Twilio SMS / WhatsApp notifications
- Session packages, payment records and reminder workflows
- Hebrew-first interface with right-to-left layout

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
