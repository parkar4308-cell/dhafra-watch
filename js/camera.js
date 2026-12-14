// Live camera only (camera-only rule). Redrawing through a canvas drops EXIF, including any embedded GPS.
import { el, say } from './ui.js';

const MAX = 1280;

async function hashBlob(blob) {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function frameToBlob(video) {
  const scale = Math.min(1, MAX / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.8));
}

// Resolves { blob, hash, url, method } or null if the person closes the camera.
export function takePhoto(prompt = 'Take a photo') {
  return new Promise(async resolve => {
    if (!navigator.mediaDevices?.getUserMedia) {
      say('This browser cannot open the camera. Try Chrome or Safari on your phone.');
      resolve(null);
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } }, audio: false });
    } catch (e) {
      say('Camera access is off. Allow the camera for this site in your browser settings, then try again.');
      resolve(null);
      return;
    }
    const video = el('video', { autoplay: true, playsInline: true, muted: true });
    video.setAttribute('playsinline', '');
    video.srcObject = stream;
    const stop = () => { stream.getTracks().forEach(t => t.stop()); overlay.remove(); };
    const shutter = el('button', { class: 'shutter', 'aria-label': prompt });
    const close = el('button', { class: 'close', textContent: 'Cancel' });
    const overlay = el('div', { class: 'camera', role: 'dialog', 'aria-label': prompt },
      video,
      el('div', { class: 'bar' }, close, shutter, el('span', { style: 'width:64px' })));
    document.body.append(overlay);
    shutter.focus();
    close.onclick = () => { stop(); resolve(null); };
    shutter.onclick = async () => {
      if (!video.videoWidth) return;
      const blob = await frameToBlob(video);
      stop();
      resolve({ blob, hash: await hashBlob(blob), url: URL.createObjectURL(blob), method: 'live_camera' });
    };
  });
}
