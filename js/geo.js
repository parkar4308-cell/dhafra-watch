// Best GPS fix within a short window. Accuracy is always kept so the record can be judged later.
// Errors say WHY location failed (tester on iPhone, Dec 15, 2026: "it kept saying location was turned off"):
//   code 1 'blocked'      the browser or phone refuses this site (needs settings, the app cannot re-ask)
//   code 2 'unavailable'  location services cannot get a position (off, airplane mode, no signal)
//   code 3 'timeout'      still searching (indoors, first fix)
export function getFix({ timeoutMs = 9000, goodEnoughM = 15 } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(locationError(2, 'This device has no location service.')); return; }
    let best = null;
    let lastCode = 3;
    let id = null;
    let timer = null;
    const done = () => {
      if (id !== null) navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (best) resolve(best);
      else reject(locationError(lastCode));
    };
    id = navigator.geolocation.watchPosition(
      p => {
        const fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: new Date(p.timestamp).toISOString() };
        if (!best || fix.accuracy < best.accuracy) best = fix;
        if (fix.accuracy <= goodEnoughM) done();
      },
      err => {
        lastCode = err?.code || 2;
        // Permission denied will not change by waiting: stop now.
        if (lastCode === 1) done();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs });
    timer = setTimeout(done, timeoutMs);
  });
}

const KINDS = { 1: 'blocked', 2: 'unavailable', 3: 'timeout' };
const MESSAGES = {
  1: 'Location is blocked for this site.',
  2: 'Your phone could not find your location. Check that Location Services is on.',
  3: 'Still looking for your location. Step outside or near a window, then try again.',
};

export function locationError(code, message) {
  const e = new Error(message || MESSAGES[code] || MESSAGES[2]);
  e.code = code;
  e.kind = KINDS[code] || 'unavailable';
  e.isLocation = true;
  return e;
}

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Plain steps to unblock location, by platform.
export function unblockSteps() {
  if (isIOS()) {
    return [
      'Open the iPhone Settings app.',
      'Privacy & Security > Location Services: make sure it is On.',
      'In the same list, tap Safari Websites (or your browser) and choose "While Using the App". Turn Precise Location on.',
      'Back in Safari, tap the "aA" button in the address bar > Website Settings > Location > Allow (or Ask).',
      'Reload this page and try again.',
    ];
  }
  return [
    'Tap the lock or settings icon next to the web address.',
    'Open Permissions (or Site settings) > Location and choose Allow.',
    'Make sure your phone\'s Location is switched on in quick settings.',
    'Reload this page and try again.',
  ];
}
