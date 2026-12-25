// Kids' camera: one getUserMedia stream shared by the bubble, Santa (Tavus/Gemini) and drawing capture.
let stream = null;

export async function startCamera({ audio = true } = {}) {
  if (stream && stream.active) return stream;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs http://localhost or https (secure context).');
  stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
    audio: audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false
  });
  return stream;
}

export function getStream() {
  return stream;
}

export function attach(video) {
  if (!stream) return;
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  video.play().catch(() => {});
}

/** Grab the current camera frame (unmirrored, so a held-up drawing reads correctly). */
export function snapshot(video, { maxW = 900, crop = 0.78, type = 'image/jpeg', quality = 0.85 } = {}) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  // Center crop: drawings are usually held in the middle of the frame.
  const cw = vw * crop;
  const ch = vh * crop;
  const scale = Math.min(1, maxW / cw);
  const c = document.createElement('canvas');
  c.width = Math.round(cw * scale);
  c.height = Math.round(ch * scale);
  c.getContext('2d').drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, c.width, c.height);
  return c.toDataURL(type, quality);
}

/** Small JPEG (base64, no prefix) for streaming frames to a vision model. */
export function jpegFrame(video, maxW = 640) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw) return null;
  const s = Math.min(1, maxW / vw);
  const c = document.createElement('canvas');
  c.width = Math.round(vw * s);
  c.height = Math.round(vh * s);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7).split(',')[1];
}
