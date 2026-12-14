# Common Room

A single public chat room. No accounts, profiles, usernames, or anonymous-auth users.

## Architecture

React + TypeScript + Vite on Vercel. Supabase PostgreSQL stores message history and Realtime broadcasts inserts. A public Supabase Edge Function validates submissions and calls a service-only database function. Database row-level security permits public reads and denies direct writes. No privileged key reaches the browser.

The client subscribes before fetching history, merges messages by ID, and reconciles after reconnecting and every 15 seconds. A separate synchronized cursor prevents a successful send from skipping other messages during recovery. Submission UUIDs make retries idempotent. A database advisory lock orders writes consistently with the history cursor. The initial page loads 50 messages; earlier messages remain available through pagination. Timestamps come from the server and display in the visitor's timezone.

## Local development

Requires Node.js 22.12+.

```sh
npm ci
cp .env.example .env.local
# Fill in your project's public URL and publishable key.
npm run dev
```

```sh
npm test
npm run build
```

## Supabase deployment

1. Apply `supabase/migrations/202612140001_chat.sql` in the Supabase SQL editor, or use the official Supabase CLI migrations workflow on a fresh project. Do not apply it twice.
2. Deploy `supabase/functions/send-message/index.ts` as `send-message`, with JWT verification disabled. It is intentionally public; it does not create user accounts.
3. Set `ALLOWED_ORIGINS` to the exact Vercel production origin, optionally comma-separated with `http://localhost:5173` for local development.
4. Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` inside Edge Functions. Never add the service key to Vite variables.

The function accepts `POST { body, submission_id }`, returning `{ message }` or `{ error }`. It enforces 1–2,000 Unicode characters, a 16 KB request limit, UUIDv4 submission IDs, and 20 accepted submissions per minute per hashed network address. Rate-limit rows expire through cleanup on subsequent submissions. IP rate limiting is a basic abuse control and depends on the hosting gateway's forwarded-address header; shared networks share a quota. CORS is not authentication.

## Vercel deployment

Import this repository, select Vite, and use `npm run build` with output directory `dist`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for production, then deploy. Add the resulting origin to the Edge Function's `ALLOWED_ORIGINS`.

## Acceptance checks

Open two independent browser sessions and send messages in both directions. Reload one to verify history, disconnect/reconnect to verify catch-up, retry a submission with the same UUID to verify deduplication, and check mobile layout. Verify unauthenticated direct inserts/updates/deletes and calls to `submit_message` are denied. Unit tests cover validation and history merge behavior; production integration checks are recorded separately when completed.

## Operational limits

Free Supabase projects can pause after a period of low activity; restore from the dashboard before assessment if needed. There is no automatic message expiration, moderation dashboard, editing, deletion, or attachment support. This is a small single-room implementation; write serialization is intentional. Avoid posting personal information in a public room.
