# MutualGrid (`dating-app`)

**Reciprocal visibility on a compatibility-sorted dating grid — zero swipe fatigue, zero mandatory "online now" pressure, and free likes.**

## Core Trust Mechanics
- **Symmetric Reciprocal Visibility (`src/services/visibility.js`):** If your preferences (age, distance, looking-for, body type) exclude someone, you disappear from their grid too.
- **Compatibility-Sorted Grid (`src/services/compatibility.js`):** Sorted by mutual fit + gentle freshness, never by who happens to be online right now. Every card explicitly shows **"Why you’re seeing them."**
- **Opt-In Time-Boxed "Available Now":** Off by default. Turn on for `30m`, `1h`, or `2h` to reciprocally join and view mutually-eligible people available right now. Auto-expires with coarse signals — zero permanent green dot.
- **Free Likes & Gated Message Requests (`src/services/messaging.js`):** Likes are never paywalled. First messages go to Message Requests after server-side reciprocal checks; permanent Block & Report hides both sides forever.
- **Cross-Project Expansions:**
  - **Semantic Music-Taste Matching (`src/services/music-taste.js`):** Strips remix/live/remaster noise and matches deep-cut listening clusters.
  - **Opt-In Photo Vibe Matching (`src/services/vibe.js`):** Analyzes lighting/setting atmosphere only — never alters photos, never scores attractiveness.
  - **Consent-Gated Double-Opt-In Pools:** Strict two-way visibility isolation for lifestyle pools such as sober-lifestyle and ENM/polyamory.

## Quick Start
```bash
PORT=8791 npm start
# Optional background worker for vibe analysis & safety review:
npm run worker
# Run tests:
npm test
```
Open `http://127.0.0.1:8791/dashboard.html`.
