# Dhafra Watch

Tatweer Hackathon Edition 2, Track 1: Environment. Team: import Innovation.

**Photograph an animal or a piece of litter. Litter close to recent wildlife gets cleaned first.**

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
- Adds a litter report with a photo check, a type and a map pin.
- Ranks litter by the number of sightings within 5 km in the past 12 months (`rank.js`, fixed rules, no AI).
- Downloads the ranked list as a CSV file.

## What does not work yet

- The litter points marked "sample" are made up to show the ranking.
- Reports stay on one device and photos are not stored. A shared database comes next.
- Animal reports open iNaturalist's own upload page. We do not post for the user.
- No visitor, clean-up crew or researcher has tested it yet.

## Run it

Open `index.html` in a browser with an internet connection. Run the ranking tests with `node test.js`.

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
