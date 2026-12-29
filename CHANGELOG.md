# Changelog — dating app (`dating-app`)

## Unreleased
- Removed a retired consent-gated visibility tag, its related consent UI, seed data, and privacy-page wording, pending legal review. Leftover values for that retired tag are ignored and stripped. Other consent-gated pools (sober-lifestyle, ENM/polyamory) are unchanged.

## 0.1.0
- Initial MVP with reciprocal two-way visibility engine, compatibility-sorted grid, transparency explanations, and hidden-profile symmetry audit.
- Added opt-in, time-boxed reciprocal "Available Now" filter and Quiet Mode.
- Added Free Likes, server-gated Message Requests, Active Chats, and Permanent Report/Block.
- Added Expansion A (semantic music-taste matching), Expansion B (opt-in non-altering photo vibe matching), and Expansion C (consent-gated double-opt-in pools with 18+ notice).
- Added Supabase RLS schema, Stripe checkout/webhook integration, Bug Report modal, Floating AI Support Chat, Docker/Render deployment configs, and 8 automated unit tests.
