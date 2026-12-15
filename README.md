# Hima (حمى): leave your camp clean, protect what lives there

*Hima is the traditional Arabian commons guarded by the people who use it. Formerly Dhafra Watch; the check-out step is called Clean Exit. Live: https://hima-dhafra.vercel.app*

Tatweer Hackathon Edition 2, Track 1: Environment. Team: import Innovation.

Live: https://hima-dhafra.vercel.app (backup: https://parkar4308-cell.github.io/hima/)

**One site record, one impact passport.** Visitors, campers, clean-up volunteers, event organisers, and field researchers contribute to the same Al Dhafra site record while keeping sensitive wildlife coordinates protected behind Supabase Row Level Security.

## What is built in this branch

- **Site-first Home (`#/`)**: Renders immediately without GPS or sign-in. Shows site switcher (`Mirfa beach`, `Tal Moreeb`, `Marawah coast`, `Sir Bani Yas shore`, or custom 500 m spots), contextual hero CTA, 3-up live counts + shared monthly clean exits, deterministic **`rank.js` "Clean here first"** priority list, unified litter + wildlife feed, and compact passport strip.
- **Public Map (`#/map`)**: Blurred `reports_public` (`100m` litter, `1km` non-sensitive wildlife, `0.2°` hatched cell for sensitive species), a live iNaturalist layer of research-grade wild animals in view (group and month filters, Creative Commons photos only), nearby bins and recycling from OpenStreetMap, filter chips, and **Public CC BY 4.0 CSV export**.
- **Camera-only Quick Capture (`#/add`)**: Live rear camera (`canvas` redraw strips EXIF), `Litter` / `Wildlife` / `Both` in one capture flow, value-first Quick Start consent sheet at save time, offline IndexedDB draft queue, and AI suggestion slot (`suggest` Edge Function).
- **No-Trace Camping (`#/checkin/:slug`, `#/checkout`)**: Before/after live photos, required `Yes, left clean` / `Litter left` choice, rule-based evaluation (distance ≤ 150 m, duration, GPS accuracy, differing photo hashes), real `points_ledger` delta readout, and explicit *"Checked / Not checked"* honesty footer.
- **Peer Confirmation & Clean-up Closure**: Two-person rule (`confirm_report` awards `+5` to the original reporter; `close_litter_report` awards `+20` to the cleaner with an after-photo, or `0` if cleaning your own report).
- **Al Dhafra Events (`#/events`)**: Upcoming & My RSVPs tabs, Luma links, 1-tap RSVP, event check-in (`+10` pts), and `+ Host` sheet with link/flyer AI auto-fill (`event-scout` Edge Function).
- **Impact Passport (`#/passport`)**: Points, weekly streak, 4-up activity counts, next-goal indicator, 6 place/deed badges, sync pill, and verified action log.
- **Researcher Workbench (`#/research`, `#/record/:id`)**: 4 sub-tabs (`Map` with Exact vs Public toggle + accuracy circles, `Priority` exact `rank.js` list, `Review` Needs-ID queue, `Requests` area-level observation requests), expert review buttons (`Agree`, `Suggest ID`, `organismID` tagging), and logged **Darwin Core CSV** export.
- **Individual Animal Re-ID module (`supabase/reid/`)**: Optional `pgvector` + `BVRA/MegaDescriptor-L-384` FastAPI microservice feeding `organismID` matches.

## Manual Supabase Setup Steps (run once in the Supabase Dashboard)

1. **SQL Editor**: run every file in [`supabase/migrations/`](supabase/migrations/) in number order, `0001` to `0017`.
2. **Checks** (each ends in a rollback and prints pass/fail): [`supabase/tests/rls_check_0011.sql`](supabase/tests/rls_check_0011.sql), [`presence_check.sql`](supabase/tests/presence_check.sql), [`integrity_check.sql`](supabase/tests/integrity_check.sql).
3. **No demo data.** The live project holds only real records. `supabase/seed_demo.sql` is kept for local development only; never run it on the live project, because judges would see invented records.
4. **AI Edge Functions (optional, free Google AI Studio tier)**:
   - Create a free API key at Google AI Studio (`aistudio.google.com`).
   - Set secrets in Supabase (`Edge Functions -> Secrets`): `GEMINI_API_KEY`; optional `GEMINI_MODEL` (defaults try `gemini-2.5-flash`, then `gemini-2.5-flash-lite`); optional `EVENT_FEED_URLS` (comma-separated Luma `.ics` URLs); optional `EVENT_URL_ALLOWLIST` (extra event hosts).
   - Deploy `supabase/functions/suggest` and `supabase/functions/event-scout`.
   - Limits: 30 AI photo suggestions and 10 event link or flyer reads per person per day; event links only from an allowlist of organisers.

## Animal re-ID service (optional, researchers only)

- `supabase/reid/modal_app.py` runs MegaDescriptor-L-384 on Modal (CPU, scales to zero). Deploy with `python -m modal deploy supabase/reid/modal_app.py` after `modal secret create dhafra-reid REID_TOKEN=<random>`.
- Supabase Edge Function secrets: `REID_SPACE_URL` = the Modal URL, `HF_TOKEN` = the same token (the service refuses calls without it).
- Matches below 0.55 similarity are never shown (migration 0018). Model licence: CC BY-NC 4.0, research use.

## Fair points (database rules, migration 0017)

- Records, check-ins, confirmations and clean-ups count only where you stand (server-side distance check).
- Event check-in works from 1 hour before to 1 hour after the event, at its site, and never pays for your own event.
- Daily caps: 2 event awards, 5 clean-up awards, 10 confirmation awards to one reporter. Clean exits are labelled self-reported.
- Known limit: GPS comes from the phone and can be faked by a determined person. Rough GPS saves as casual quality so researchers can filter it out.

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
