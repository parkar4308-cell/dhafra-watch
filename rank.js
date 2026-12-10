// Ranks litter by how close it is to recent wildlife sightings. Fixed rules, no AI.
const NEAR_KM = 5;

// Straight-line distance between two points on Earth, in kilometres (haversine).
function distanceKm(a, b) {
  const rad = d => d * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Most sightings within NEAR_KM first; ties go to the one with the closest animal.
function rankLitter(litter, animals) {
  return litter.map(item => {
    let near = 0, km = Infinity, nearest = null;
    for (const animal of animals) {
      if (animal.hidden) continue; // iNaturalist shifts these positions on purpose
      const d = distanceKm(item, animal);
      if (d <= NEAR_KM) near++;
      if (d < km) { km = d; nearest = animal; }
    }
    return { ...item, near, nearest, km: nearest ? km : undefined };
  }).sort((a, b) => b.near - a.near || (a.km ?? Infinity) - (b.km ?? Infinity));
}

if (typeof module !== 'undefined') module.exports = { distanceKm, rankLitter };
