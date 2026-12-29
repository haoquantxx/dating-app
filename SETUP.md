# Setup Guide — dating app (`dating-app`)

1. Ensure Node.js 20+ is installed (zero external npm packages required).
2. Copy `.env.example` to `.env` (already symlinked to the shared workspace `.env`) and optionally fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, and `GEMINI_API_KEY`.
3. Apply `supabase/schema.sql` in your Supabase SQL Editor if deploying with cloud persistence.
4. Start the web server: `PORT=8791 npm start`.
5. Optionally start the background worker: `npm run worker`.
6. Run tests: `npm test`.
