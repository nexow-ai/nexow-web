#!/usr/bin/env node
/**
 * Record clips from a real, logged-in Chrome tab with Chrome's own tab capture (page pixels only,
 * no browser UI, real-time). Works on Wayland, needs no app credentials.
 *
 *   node scripts/record/tab-recorder.mjs
 *
 * Open http://127.0.0.1:4777 in the same Chrome, click "Pick the app tab" and share the app tab.
 * Then, from this page's console (or browser automation):
 *
 *   rec('home-build'); pause(); resume(); await save();   // → media-src/home-build.webm
 *
 * Every rec() reuses the one shared stream, and navigations in the recorded tab don't end it.
 * pause()/resume() cut dead time (a build's waits) into a jump cut. Encode with
 * scripts/encode-videos.mjs.
 */
import { createWriteStream, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';

const PORT = 4777;
mkdirSync('media-src', { recursive: true });

const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>tab recorder</title>
<body style="font:14px system-ui;background:#111;color:#eee;padding:2rem">
<button id="pick" style="font-size:1.2rem;padding:.6rem 1rem">Pick the app tab</button>
<pre id="log"></pre>
<script>
let stream, recorder, chunks, slug;
const log = (m) => (document.getElementById('log').textContent += m + '\n');
document.getElementById('pick').onclick = async () => {
  log('asking…');
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false, selfBrowserSurface: 'exclude' });
  } catch (e) { return log('share failed: ' + e); }
  stream.getVideoTracks()[0].onended = () => log('capture ended');
  log('capturing ' + JSON.stringify(size()));
};
window.size = () => { const s = stream.getVideoTracks()[0].getSettings(); return [s.width, s.height]; };
window.rec = (name) => {
  if (!stream) throw new Error('pick the app tab first');
  chunks = []; slug = name;
  recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 16e6 });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(1000);
  log('rec ' + name + ' ' + JSON.stringify(size()));
};
window.pause = () => recorder.pause();
window.resume = () => recorder.resume();
window.save = () => new Promise((done) => {
  recorder.onstop = async () => {
    const r = await fetch('/' + slug + '.webm', { method: 'PUT', body: new Blob(chunks, { type: 'video/webm' }) });
    log('saved ' + (await r.text()));
    done(slug);
  };
  recorder.stop();
});
</script>`;

createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    return res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
  }
  const m = req.method === 'PUT' && /^\/([a-z0-9-]+)\.webm$/.exec(req.url ?? '');
  if (!m) return res.writeHead(404).end();
  const file = `media-src/${m[1]}.webm`;
  req.pipe(createWriteStream(file)).on('finish', () => res.end(file));
}).listen(PORT, '127.0.0.1', () => console.log(`tab recorder on http://127.0.0.1:${PORT}`));
