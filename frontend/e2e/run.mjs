// Browser end-to-end suite. Usage: npm run build && npm run e2e   (set CHROME_PATH to use your own Chrome/Chromium)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const PORT = Number(process.env.E2E_PORT || 4175), BASE = process.env.E2E_URL || `http://127.0.0.1:${PORT}`, OUT = fileURLToPath(new URL('./out/', import.meta.url));
fs.mkdirSync(OUT, { recursive: true });
let server;
if (!process.env.E2E_URL) { server = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)), 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { stdio: 'ignore' }); for (let i = 0; i < 60; i++) { try { await fetch(BASE); break; } catch { await new Promise((r) => setTimeout(r, 500)); } } }
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-sandbox'];
let executablePath = process.env.CHROME_PATH, launchArgs = args;
if (!executablePath && process.platform === 'win32') {
  const candidates = [
    process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
    process.env['PROGRAMFILES(X86)'] && `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
    process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    process.env['PROGRAMFILES(X86)'] && `${process.env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
    process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Microsoft\\Edge\\Application\\msedge.exe`,
  ];
  executablePath = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  if (!executablePath) throw new Error('No Chrome or Edge installation found. Set CHROME_PATH to your browser executable.');
}
if (!executablePath) { const c = (await import('@sparticuz/chromium')).default; executablePath = await c.executablePath(); launchArgs = [...c.args, ...args]; }
const browser = await puppeteer.launch({ executablePath, args: launchArgs, headless: 'shell' });
const ONLY = (process.env.E2E_ONLY || '1,2,3,4,5').split(',').map(Number); const want = (n) => ONLY.includes(n);
let pass = 0, fail = 0; const failures = [];
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓', name, extra); } else { fail++; failures.push(name); console.log('  ✗', name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(path, { w = 1440, h = 900, settings = {} } = {}) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, isMobile: w < 600, hasTouch: w < 600 });
  await page.evaluateOnNewDocument((s) => { if (!localStorage.getItem('astroverity-settings')) localStorage.setItem('astroverity-settings', JSON.stringify({ state: { quality: 'low', motion: 'full', cursor: false, ...s }, version: 2 })); }, settings);
  const errors = []; page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /sky|WebGL|GL_/.test(m.text()))) errors.push(m.text().slice(0, 200)); }); page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url().slice(0, 100)}`); });
  await page.goto(BASE + path, { waitUntil: 'networkidle2', timeout: 90000 }); await sleep(1200); page.errors = errors; return page;
}
const click = (page, re, sel = 'button,a') => page.evaluate((src, s) => { const el = [...document.querySelectorAll(s)].find((b) => new RegExp(src, 'i').test(b.textContent || b.getAttribute('aria-label') || '')); if (el) { el.click(); return true; } return false; }, re, sel);
const std = (a) => { let m = 0; for (const v of a) m += v; m /= a.length; let s = 0; for (const v of a) s += (v - m) ** 2; return Math.sqrt(s / a.length); };

try {
  if (want(1)) { console.log('\n1. Every route renders cleanly on desktop and phone');
  for (const [vp, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) for (const r of ['/', '/studio', '/lab', '/learn', '/plates', '/settings', '/nope']) {
    const p = await open(r, { w, h }); const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(`${vp} ${r} no console errors`, p.errors.length === 0, p.errors.join(' | ')); ok(`${vp} ${r} no horizontal overflow`, ov <= 1, `(${ov}px)`);
    await p.screenshot({ path: `${OUT}${vp}_${r === '/' ? 'home' : r.slice(1)}.png` }); await p.close();
  } }

  if (want(2)) { console.log('\n2. Home: WebGL sky and scroll story');
  { const p = await open('/'); const c = await p.evaluate(() => { const c = document.querySelector('canvas.home__sky'); return c ? [c.clientWidth, c.clientHeight, c.width] : null; });
    ok('sky canvas mounted and sized', !!c && c[0] > 500 && c[2] > 100, JSON.stringify(c));
    const chapters = await p.evaluate(() => document.querySelectorAll('.chap').length); ok('five story chapters', chapters === 5);
    await p.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight * 0.5, behavior: 'instant' })); await sleep(800); await p.screenshot({ path: OUT + 'home_scrolled.png' });
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await sleep(600);
    ok('CTA button navigates to the studio', (await click(p, 'Open the studio')) && (await p.waitForFunction(() => location.pathname === '/studio', { timeout: 8000 }).then(() => true).catch(() => false))); await p.close(); } }

  if (want(3)) { console.log('\n3. Studio: single frame, real GPU processing, quality vs ground truth');
  { const p = await open('/studio?e2e=1&sample=single&ss=s'); await p.waitForSelector('.frame', { timeout: 60000 }); await p.waitForFunction(() => window.__av, { timeout: 20000 });
    ok('sample loaded into the filmstrip', (await p.$$eval('.frame', (e) => e.length)) === 1);
    ok('viewer has an image', await p.evaluate(() => window.__av.studio.hasImage()));
    await click(p, 'Clean this sky'); await p.waitForSelector('.vtool', { timeout: 280000 });
    const m = await p.evaluate(() => { const { studio, sample } = window.__av; const [W, H] = sample.sampleDims(); const sc = sample.makeScene(W, H, 11); const A = studio.readPlanes('A'), B = studio.readPlanes('B');
      const hp = (P) => { const r = new Float32Array(W * H); for (let i = 0; i < W * H; i++) r[i] = P[1][i] - sc.clean[1][i]; const o = []; const x1 = Math.floor(W * 0.28), y1 = Math.floor(H * 0.3); for (let y = 6; y < y1; y++) for (let x = 6; x < x1; x++) { let m = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) m += r[(y + j) * W + x + i]; o.push(r[y * W + x] - m / 25); } return o; };
      const sd = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
      return { before: sd(hp(A)), after: sd(hp(B)), probe: studio.probe(100, 100) !== null }; });
    ok('noise vs ground truth drops by at least 2x', m.after < m.before / 2, `(σ ${m.before.toFixed(4)} → ${m.after.toFixed(4)}, ${(m.before / m.after).toFixed(1)}x)`);
    ok('pixel probe works', m.probe);
    const rep = await p.$eval('.insp__body', (e) => e.textContent); ok('report shows pixel classes', /Measured/.test(rep) && /Cleaned/.test(rep));
    ok('classes sum to ~100%', await p.evaluate(() => { const r = window.__av.store.getState().result.report; return Math.abs(r.pixelsMeasuredPct + r.pixelsDenoisedPct + r.pixelsInpaintedPct + r.pixelsUncertainPct - 100) < 0.5; }));
    // live strength slider
    const before = await p.evaluate(() => window.__av.store.getState().result.report.pixelsDenoisedPct); await click(p, '^Fix$'); await sleep(200);
    await p.evaluate(() => { const r = document.querySelector('input[type=range]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '0.3'); r.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(2500);
    ok('strength slider re-processes live', await p.evaluate(() => window.__av.store.getState().strength === 0.3));
    for (const tab of ['Trust map', 'Uncertainty', 'Compare']) { ok(`view "${tab}"`, await click(p, '^' + tab + '$')); await sleep(500); } await p.screenshot({ path: OUT + 'studio_single.png' });
    // zoom + keyboard
    await p.evaluate(() => document.querySelector('.viewer').focus()); const z0 = await p.evaluate(() => window.__av.studio.zoom); await p.keyboard.press('+'); await sleep(400); ok('keyboard zoom', (await p.evaluate(() => window.__av.studio.zoom)) > z0);
    // exports
    const sizes = await p.evaluate(async () => { const s = window.__av.studio; const out = {}; for (const k of ['A', 'B', 'prov', 'unc']) out[k] = (await s.toBlob(k)).size; return out; });
    ok('PNG exports are non-empty', Object.values(sizes).every((v) => v > 1000), JSON.stringify(sizes));
    ok('FITS export round-trips', await p.evaluate(async () => { const { studio, fits, fitsWriter } = window.__av; const pl = studio.readPlanes('B'); const buf = await fitsWriter.writeFits(pl, studio.w, studio.h).arrayBuffer(); const im = fits.parseFits(buf); return im.width === studio.w && im.height === studio.h && Math.abs(im.planes[1][1000] - pl[1][1000]) < 1e-6; }));
    // save + plates + reopen
    await click(p, '^Export$'); await sleep(200); await click(p, 'Save to Plates'); await p.waitForFunction(() => /Saved to Plates/.test(document.body.textContent), { timeout: 30000 }); ok('saved to Plates', true);
    await p.goto(BASE + '/plates?e2e=1', { waitUntil: 'networkidle2' }); await p.waitForSelector('.plate', { timeout: 15000 }); ok('plate appears in the archive', (await p.$$eval('.plate', (e) => e.length)) >= 1);
    await p.screenshot({ path: OUT + 'plates.png' }); await click(p, '^Open$'); await p.waitForSelector('.vtool', { timeout: 30000 }); ok('saved plate reopens in the viewer', true); await sleep(800); await p.screenshot({ path: OUT + 'plate_reopened.png' });
    ok('no console errors in the whole studio flow', p.errors.length === 0, p.errors.join(' | ')); await p.close(); } }

  if (want(4)) { console.log('\n4. Studio: 8-frame stack (alignment + trail rejection)');
  { const p = await open('/studio?e2e=1&sample=stack&ss=s'); await p.waitForSelector('.frame', { timeout: 60000 }); await sleep(2000); ok('8 frames loaded', (await p.$$eval('.frame', (e) => e.length)) === 8);
    ok('mode auto-switched to stack', await p.evaluate(() => window.__av.store.getState().mode === 'stack'));
    await click(p, 'Clean this sky'); await p.waitForSelector('.vtool', { timeout: 290000 });
    const r = await p.evaluate(() => window.__av.store.getState().result.report); ok('stack report has 8 frames', r.frames === 8); ok('outlier (trail) frame detected', (r.trailsRemoved ?? 0) >= 1, `(trail frames: ${r.trailsRemoved})`);
    await p.screenshot({ path: OUT + 'studio_stack.png' }); ok('no console errors', p.errors.length === 0, p.errors.join(' | ')); await p.close(); } }

  if (want(5)) { console.log('\n5. Preferences, language, palette');
  { const p = await open('/settings'); await click(p, '^Paper$'); await sleep(300); ok('theme switches to paper', await p.evaluate(() => document.documentElement.dataset.theme === 'light')); await p.screenshot({ path: OUT + 'settings_paper.png' });
    await click(p, '^Large$'); await sleep(200); ok('text size scales', await p.evaluate(() => document.documentElement.style.getPropertyValue('--text-scale') === '1.125'));
    await click(p, 'हिन्दी'); await sleep(300); ok('language switches to Hindi', await p.evaluate(() => /स्टूडियो/.test(document.querySelector('.nav__links').textContent)));
    await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await sleep(400); ok('command palette opens with Ctrl+K', await p.evaluate(() => document.querySelector('dialog.palette')?.open === true));
    await p.keyboard.type('lab'); await p.keyboard.press('Enter'); ok('palette navigates', await p.waitForFunction(() => location.pathname === '/lab', { timeout: 8000 }).then(() => true).catch(() => false)); await p.close(); }
  { const p = await open('/lab'); await sleep(500); ok('Trust Lab never shows unmeasured numbers', (await p.$$eval('.wait', (e) => e.length)) >= 6); await p.screenshot({ path: OUT + 'lab_empty.png' });
    const f = { noise_reduction_factor: 3.2, psnr_raw_db: 28, psnr_ours_db: 38, psnr_gauss_db: 31, psnr_nlm_db: 34, null_test_texture_ratio: 0.1, null_test_false_sources: 0 };
    const h = await p.$('input[type=file]'); fs.writeFileSync(OUT + 'summary.json', JSON.stringify(f)); await h.uploadFile(OUT + 'summary.json'); await sleep(800);
    ok('loading a results file fills the charts', /Measured results loaded/.test(await p.evaluate(() => document.body.textContent)) && (await p.$$eval('.bars', (e) => e.length)) >= 1); await p.screenshot({ path: OUT + 'lab_loaded.png' }); await p.close(); }
  { const p = await open('/learn'); ok('Learn level switch changes the text', await (async () => { const a = await p.$eval('.concept p', (e) => e.textContent); await click(p, 'Young explorer'); await sleep(300); return a !== (await p.$eval('.concept p', (e) => e.textContent)); })()); await p.screenshot({ path: OUT + 'learn.png' }); await p.close(); } }
} catch (e) { fail++; failures.push('crash: ' + e.message); console.error(e); }
await browser.close(); server?.kill();
console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log('Failed:', failures.join('; ')); process.exit(1); }
