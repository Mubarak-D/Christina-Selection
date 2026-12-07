# Christina Selection

An internal staff tool for Christina Jewellers. Staff send a customer a curated set of jewellery pieces as a private link. The customer picks what they like on their phone, and staff see the choice.

This is a private business tool. This README describes it at feature level only.

## Features

- Staff sign-in with Supabase Auth. Access is limited to accounts on a staff table, enforced with row-level security.
- Piece catalogue with photos and video.
- Build a set of pieces for one customer and share it as an unguessable private link (opened from the staff member's own WhatsApp, or by email).
- Mobile-first customer page, no login. The customer chooses pieces and submits. Media is served through short-lived signed URLs.
- Customer records, purchase history and a dashboard with alerts (new choices, no reply, upcoming deadlines).
- Job cards for custom orders, with optional AI-assisted fill (Google Gemini, off when no key is set), print support and a change history.
- Respects `prefers-reduced-motion`.

## Tech stack

Next.js (App Router), React, TypeScript, Tailwind CSS, Supabase (Postgres, Auth, Storage, RLS), Motion. Tests with Vitest and Playwright (with axe accessibility checks).

## Getting started

You need a Supabase project (use a separate one for development) and Node.

```bash
npm install
cp .env.example .env.local   # fill in from your Supabase project
npx supabase db push         # apply supabase/migrations to the linked project
npm run dev
```

Environment variables (names only): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `NEXT_PUBLIC_SITE_URL`, `GEMINI_API_KEY` (optional).

Other scripts:

```bash
npm run build
npm run lint
npm test                      # Vitest: unit and database tests
npm run e2e                   # Playwright
npm run types                 # regenerate Supabase types
npm run staff:add -- <email>  # invite a staff member
```

Database tests run against a development Supabase project. Never point them at production.

## Project structure

```text
app/         Routes: staff app, login, customer page
components/  UI components
lib/         Domain logic (phone, dates, job cards, media, Supabase clients)
supabase/    SQL migrations
tests/       Unit and DB tests
e2e/         Playwright specs
docs/        Design specs and plans
```

## Status

In use internally. Deployed on Render with a Supabase backend. `DESIGN.md` and `CLAUDE.md` hold design and architecture notes.
