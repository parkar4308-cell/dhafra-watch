# Dhafra Watch (platform branch, test build Dec 14, 2026)

This branch is the one-stop platform test build for the Dec 15 tester session. The original single-page demo stays on `main`.

**What works now:**
- Sites are found by GPS, or you start a new spot where you stand.
- Anonymous start with consent.
- Camera-only photos, re-encoded so the location data is stripped.
- Trip check-in and check-out with a rule-based result: pass, fail or needs a check.
- Litter and wildlife records.
- An impact passport.
- A researcher map showing exact points alongside the public view, plus a Darwin Core CSV export.
- An offline draft queue.

**Backend:** Supabase (Postgres, PostGIS, row-level security). SQL is in `supabase/migrations/`. The access-rule test is in `supabase/tests/rls_smoke.sql`: 8/8 as expected on Dec 14, 2026.

**Tests:** `node test.js`, `node points.test.js` and `node tests/export.test.mjs`.

**Known gaps:**
- AI photo suggestions are off.
- The minimum trip time is 2 minutes for the test; it will be 120 minutes for real camps.
- The two seeded site centres are approximate.
- GPS spoofing can't be detected.
- Reports earn 0 points until peer confirmation exists (P1).

**AI tools used:** Claude (Anthropic) wrote most of this branch with the team, in Ship Mode.

---

# Dhafra Watch

Tatweer Hackathon Edition 2, Track 1: Environment. Team: import Innovation.

Live demo: https://parkar4308-cell.github.io/dhafra-watch/

**Every visitor becomes a field researcher.** A researcher cannot stand on every beach and at every camp, but visitors are already there. With one photo they record an animal or a piece of litter, and those records show crews which spots to clean first.

## The problem

Litter left at Al Dhafra's beaches and desert camps can harm the animals living there. Clean-up crews and volunteers have limited time, and a litter map alone does not show which spots matter most for wildlife.

## What we are building

1. A visitor opens a web page. There is nothing to install.
2. They take a photo and choose **animal** or **litter**.
3. Animal photos go to [iNaturalist](https://www.inaturalist.org), where its community names the species and researchers can use the record.
4. Litter goes on our map with its type, place and time.
5. The app compares litter with recent wildlife sightings and gives crews a ranked **clean here first** list.

## What works in this first demo

- Loads real mammal, bird and reptile sightings for the Al Dhafra area from the public iNaturalist API.
- Adds a litter report with a photo, a type and a map pin.
- Keeps the photo with the report. The photo is shrunk on the phone first, and the location data inside it is removed. The map pin is still saved with the report.
- Lets another person confirm a report, and lets someone mark a spot as cleaned with an after photo.
- Gives points for confirmed reports and clean-ups, and shows a scoreboard.
- Ranks litter by the number of sightings within 5 km in the past 12 months (`rank.js`, fixed rules, no AI).
- Downloads the ranked list as a CSV file.

## Points rules

- **5 points** to the reporter, once another person confirms the report.
- **20 points** to the person who cleans the spot and adds an after photo.
- **No points** for cleaning a spot you reported yourself, so nobody is rewarded for dropping litter.

## What does not work yet

- Reports, photos and points stay on one device. There is no shared map yet. A shared database comes next.
- There are no real accounts. Names are typed in and not verified, so the points rules can be cheated for now.
- Animal reports open iNaturalist's own upload page. We do not post for the user, because that needs iNaturalist sign-in approval. That is a next step.
- The litter spots marked "sample" are made up to show the ranking.
- Nobody outside the team has tested it yet.

## Run it

Use the live link above, or open `index.html` in a browser with an internet connection. Run the ranking tests with `node test.js` and the points tests with `node points.test.js`.

## Plan

- **By December 15, 2026:** shared litter reports, then a test with at least two real people: a beach or camp visitor, and someone who cleans or manages a site. We will record it and collect written feedback.
- **By December 19, 2026:** fixes from the feedback, real litter reports from one site, a three-minute video and slides.

## Wildlife safety

iNaturalist hides the exact position of some sensitive species. We never use those sightings for ranking. Visitors should keep their distance from animals and nests.

## Existing tools

iNaturalist records wildlife. Litterati, OpenLitterMap and Marine Debris Tracker record litter. TAMM takes reports in Abu Dhabi. In a small search we did not find one that ranks litter by how close it is to wildlife.

## AI tools used

AI assistants (Claude and Google Antigravity) helped with research, the plan and the code in this demo.

Wildlife data: iNaturalist contributors. Map data: OpenStreetMap contributors.
