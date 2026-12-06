/**
 * WebM fixture generator (browser-native, deterministic-enough for QA).
 *
 * No ffmpeg on this host; instead a headless Chromium page renders an animated
 * canvas (moving frame counter) and records it via MediaRecorder → real VP8/VP9
 * WebM bytes with visible moving frames. Written to apps/web/e2e/fixtures/.
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const OUT = new URL('./fixtures/test-video.webm', import.meta.url).pathname;

const browser = await chromium.launch();
const page = await browser.newPage();
const dataUrl = await page.evaluate(
  async () =>
    new Promise<string>((resolve, reject) => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d')!;
      const stream = canvas.captureStream(30);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      };
      let frame = 0;
      const draw = () => {
        ctx.fillStyle = `hsl(${(frame * 12) % 360} 70% 45%)`;
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 40px monospace';
        ctx.fillText(String(frame), 130, 100);
        frame++;
      };
      draw();
      rec.start(100);
      const timer = setInterval(draw, 100);
      setTimeout(() => {
        clearInterval(timer);
        rec.stop();
      }, 2000);
    }),
);
await browser.close();

const base64 = dataUrl.split(',')[1];
writeFileSync(OUT, Buffer.from(base64, 'base64'));
console.log(`fixture written: ${OUT} (${base64.length} b64 chars, ~${Math.round((base64.length * 3) / 4 / 1024)} KB)`);
