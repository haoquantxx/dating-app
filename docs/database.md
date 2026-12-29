# Database Schema — MutualGrid (`dating-app`)

Defined in `supabase/schema.sql`. Every table has BOTH `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` enabled:
- `public.profiles` — user profile, reciprocal preferences JSON, music tracks, vibe tags, quiet mode, time-boxed `available_until`, and consent-gated `opt_in_tags`.
- `public.subscriptions` — Stripe subscription state (`user_id`, `stripe_customer_id`, `stripe_subscription_id`, `status`).
- `public.user_blocks` — permanent mutual visibility exclusions.
- `public.likes` — always shown free under reciprocal visibility.
- `public.message_requests` — consent-gated opening requests (`pending`, `accepted`, `declined`).
- `public.messages` — chat messages inside accepted threads.
- `public.moderation_jobs` — background queue for photo vibe extraction and safety reports.
- `public.bug_reports` — in-app bug report submissions.
