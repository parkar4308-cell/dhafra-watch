// Best GPS fix within a short window. Accuracy is always kept so the record can be judged later.
export function getFix({ timeoutMs = 9000, goodEnoughM = 15 } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('This device has no location service.')); return; }
    let best = null;
    const done = () => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (best) resolve(best);
      else reject(new Error('Location is off. Allow location for this site, then try again.'));
    };
    const id = navigator.geolocation.watchPosition(
      p => {
        const fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: new Date(p.timestamp).toISOString() };
        if (!best || fix.accuracy < best.accuracy) best = fix;
        if (fix.accuracy <= goodEnoughM) done();
      },
      () => done(),
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs });
    const timer = setTimeout(done, timeoutMs);
  });
}
