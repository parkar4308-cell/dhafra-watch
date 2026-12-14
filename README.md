# Dhafra Watch (Al Dhafra Sustainability Platform — `platform` branch)

Tatweer Hackathon Edition 2, Track 1: Environment. Team: import Innovation.

Live test build: https://parkar4308-cell.github.io/dhafra-watch/

**One site record, one impact passport.** Visitors, campers, clean-up volunteers, event organisers, and field researchers contribute to the same Al Dhafra site record while keeping sensitive wildlife coordinates protected behind Supabase Row Level Security.

## What is built in this branch

- **Site-first Home (`#/`)**: Renders immediately without GPS or sign-in. Shows site switcher (`Mirfa beach`, `Tal Moreeb`, `Marawah coast`, `Sir Bani Yas shore`, or custom 500 m spots), contextual hero CTA, 3-up live counts + shared monthly clean exits, deterministic **`rank.js` "Clean here first"** priority list, unified litter + wildlife feed, and compact passport strip.
- **Al Dhafra Public Map (`#/map`)**: Blurred `reports_public` (`100m` litter, `1km` non-sensitive wildlife, `0.2°` hatched cell for sensitive species), 22 seeded iNaturalist sightings, filter chips, bottom summary cards, and **Public CC BY 4.0 CSV export**.
- **Camera-only Quick Capture (`#/add`)**: Live rear camera (`canvas` redraw strips EXIF), `Litter` / `Wildlife` / `Both` in one capture flow, value-first Quick Start consent sheet at save time, offline IndexedDB draft queue, and AI suggestion slot (`suggest` Edge Function).
- **No-Trace Camping (`#/checkin/:slug`, `#/checkout`)**: Before/after live photos, required `Yes, left clean` / `Litter left` choice, rule-based evaluation (distance ≤ 150 m, duration, GPS accuracy, differing photo hashes), real `points_ledger` delta readout, and explicit *"Checked / Not checked"* honesty footer.
- **Peer Confirmation & Clean-up Closure**: Two-person rule (`confirm_report` awards `+5` to the original reporter; `close_litter_report` awards `+20` to the cleaner with an after-photo, or `0` if cleaning your own report).
- **Al Dhafra Events (`#/events`)**: Upcoming & My RSVPs tabs, Luma links, 1-tap RSVP, event check-in (`+10` pts), and `+ Host` sheet with link/flyer AI auto-fill (`event-scout` Edge Function).
- **Impact Passport (`#/passport`)**: Points, weekly streak, 4-up activity counts, next-goal indicator, 6 place/deed badges, sync pill, and verified action log.
- **Researcher Workbench (`#/research`, `#/record/:id`)**: 4 sub-tabs (`Map` with Exact vs Public toggle + accuracy circles, `Priority` exact `rank.js` list, `Review` Needs-ID queue, `Requests` area-level observation requests), expert review buttons (`Agree`, `Suggest ID`, `organismID` tagging), and logged **Darwin Core CSV** export.
- **Individual Animal Re-ID module (`supabase/reid/`)**: Optional `pgvector` + `BVRA/MegaDescriptor-L-384` FastAPI microservice feeding `organismID` matches.

## Manual Supabase Setup Steps (run once in Supabase Dashboard)

1. **SQL Editor**: Paste and run [`supabase/migrations/0011_platform_loops.sql`](supabase/migrations/0011_platform_loops.sql).
2. **RLS & RPC Verification**: Paste and run [`supabase/tests/rls_check_0011.sql`](supabase/tests/rls_check_0011.sql) (ends in `ROLLBACK` and outputs pass/fail checks).
3. **Demo Seed (recommended for testers & judges)**: Paste and run [`supabase/seed_demo.sql`](supabase/seed_demo.sql) to populate 4 Al Dhafra sites, 6 labelled demo records (including 1 sensitive Hawksbill turtle), 3 events, and 2 observation requests.
4. **AI Edge Functions (optional, free Google AI Studio tier)**:
   - Create a free API key at Google AI Studio (`aistudio.google.com`) and verify live quota at `aistudio.google.com/rate-limit`.
   - Set secrets in Supabase (`Edge Functions -> Secrets`): `GEMINI_API_KEY`, `GEMINI_MODEL` (e.g. `gemini-3.5-flash-lite`), optional `GEMINI_FALLBACK_MODEL` (e.g. `gemini-3.8-flash`), and optional `EVENT_FEED_URLS` (comma-separated Luma `.ics` URLs).
   - Deploy `supabase/functions/suggest` and `supabase/functions/event-scout`, then flip `AI_ENABLED = true` in `js/config.js`.

## Automated Tests

```bash
node test.js
node points.test.js
node tests/export.test.mjs
node tests/passport.test.mjs
```

## Known Gaps & What Was Not Tested on a Real Phone

- **Physical phone hardware**: Rear camera autofocus, iOS Safari `playsinline` / glare readability in outdoor Al Dhafra sunlight, physical GPS lock latency, airplane-mode → cell reconnection IndexedDB sync, and PWA home-screen safe-area insets have not been tested on a physical iOS or Android phone in this session.
- **AI & Event Scout Edge Functions**: Written and structured for Deno/Supabase, not invoked live without a deployed Gemini key.
- **Individual Animal Re-ID (`0012_reid_pgvector.sql` + `supabase/reid/app.py`)**: Provided as an installable P1 microservice for Hugging Face Spaces + `pgvector`; not deployed to a live Space yet.
- **GPS spoofing**: Cannot be prevented in browser JS; mitigated by server-side timestamps, differing-photo hashes, and the honest rule disclosure.
