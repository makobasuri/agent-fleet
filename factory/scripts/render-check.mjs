#!/usr/bin/env node
// render-check.mjs — deterministic rendering gate supplement for UI tasks.
// Static checkers cannot see rendered layout; probe1 (2026-12-14) proved a
// gate-green + review-SHIP page can still overflow 96px at 320px width.
// This script loads <dir>/index.html in headless Chrome via CDP at each
// requested viewport width and reports horizontal overflow + page errors.
// No npm dependencies: Node >= 22 built-in WebSocket/fetch.
//
// Usage: node render-check.mjs <dir-with-index.html> [--widths 320,1280] [--port 9335]
// Browser discovery: RENDER_CHECK_BROWSER / CHROME_BIN env, then Playwright
// cache (~/.cache/ms-playwright), then chromium/chrome on PATH.
//
// Output: pure JSON on stdout {runDir, fileExists, browser, violations,
//   warnings, checks:[{width, scrollWidth, viewportWidth, overflowPx, offenders}]}.
// Exit: 0 = pass, 1 = violations (overflow > 1px or page errors),
//   2 = cannot run (no browser / no index.html / launch failure).
// Tolerance: overflow <= 1px is a warning (subpixel rounding), > 1px a violation.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
if (!args.length || args[0].startsWith('--')) {
  console.error('usage: node render-check.mjs <dir-with-index.html> [--widths 320,1280] [--port 9335]');
  process.exit(2);
}
const dir = path.resolve(args[0]);
const widthsIdx = args.indexOf('--widths');
const widths = (widthsIdx >= 0 ? args[widthsIdx + 1] : '320,1280')
  .split(',').map((w) => parseInt(w, 10)).filter((w) => Number.isFinite(w) && w > 0);
const portIdx = args.indexOf('--port');
const PORT = portIdx >= 0 ? parseInt(args[portIdx + 1], 10) : 9335;

const out = { runDir: dir, fileExists: false, browser: null, violations: [], warnings: [], checks: [] };
const finish = (code) => { console.log(JSON.stringify(out, null, 2)); process.exit(code); };

const file = path.join(dir, 'index.html');
if (!fs.existsSync(file)) { out.warnings.push('index.html not found in ' + dir); finish(2); }
out.fileExists = true;

function findBrowser() {
  const env = process.env.RENDER_CHECK_BROWSER || process.env.CHROME_BIN;
  if (env) return fs.existsSync(env) ? env : null;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    for (const entry of fs.readdirSync(cache).sort().reverse()) {
      for (const rel of [
        path.join(entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        path.join(entry, 'chrome-linux', 'chrome'),
      ]) {
        const p = path.join(cache, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'chrome']) {
    const r = spawnSync('which', [name], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

const BIN = findBrowser();
if (!BIN) { out.warnings.push('no headless browser found (set RENDER_CHECK_BROWSER or install chromium)'); finish(2); }
out.browser = BIN;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-check-'));
const chrome = spawn(BIN, [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, 'about:blank',
], { stdio: 'ignore' });
const watchdog = setTimeout(() => { out.warnings.push('render-check watchdog timeout (90s)'); cleanup(); finish(2); }, 90000);
function cleanup() { clearTimeout(watchdog); try { chrome.kill('SIGKILL'); } catch {} try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {} }

async function getJSON(p, method = 'GET') {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method });
  return r.json();
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener('message', (m) => {
      const j = JSON.parse(m.data);
      if (j.id && this.pending.has(j.id)) { this.pending.get(j.id)(j); this.pending.delete(j.id); }
      else if (j.method) this.events.push(j);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, (j) => j.error ? rej(new Error(method + ': ' + JSON.stringify(j.error))) : res(j.result));
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async waitEvent(method, ms = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const i = this.events.findIndex((e) => e.method === method);
      if (i >= 0) return this.events.splice(i, 1)[0];
      await sleep(50);
    }
    throw new Error('timeout waiting ' + method);
  }
}

const measureExpr = `(() => {
  // clientWidth = layout viewport (stable); window.innerWidth is the VISUAL
  // viewport, which mobile emulation expands to fit overflowing content.
  const innerW = document.documentElement.clientWidth;
  const scrollW = document.documentElement.scrollWidth;
  const offenders = [];
  if (scrollW > innerW + 1) {
    for (const e of document.querySelectorAll('body *')) {
      if (/^(SCRIPT|STYLE|LINK|META|TITLE)$/.test(e.tagName)) continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > innerW + 1 || r.left < -1) {
        offenders.push({ tag: e.tagName.toLowerCase(), id: e.id || null,
          cls: String(e.className || '').slice(0, 40) || null,
          left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) });
      }
    }
    offenders.sort((a, b) => b.width - a.width);
  }
  return JSON.stringify({ scrollW, innerW, offenders: offenders.slice(0, 8) });
})()`;

async function checkWidth(width) {
  const target = await getJSON('/json/new?about:blank', 'PUT');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', () => j(new Error('ws connect failed')), { once: true }); });
  const c = new CDP(ws);
  const errors = [];
  await c.send('Page.enable'); await c.send('Runtime.enable'); await c.send('Log.enable');
  const collect = () => {
    for (const e of c.events.splice(0)) {
      if (e.method === 'Runtime.exceptionThrown') errors.push('exception: ' + String(e.params.exceptionDetails?.exception?.description || e.params.exceptionDetails?.text || '').slice(0, 200));
      if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') errors.push('log: ' + e.params.entry.text.slice(0, 200));
      if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') errors.push('console: ' + (e.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
    }
  };
  await c.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 600 });
  await c.send('Page.navigate', { url: 'file://' + file });
  await c.waitEvent('Page.loadEventFired');
  await sleep(1500); // let rAF/canvas/IO settle
  collect();
  const m = JSON.parse((await c.send('Runtime.evaluate', { expression: measureExpr, returnByValue: true })).result.value);
  collect();
  ws.close();
  await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
  const overflowPx = Math.max(0, m.scrollW - m.innerW);
  const check = { width, scrollWidth: m.scrollW, viewportWidth: m.innerW, overflowPx, offenders: m.offenders };
  if (overflowPx > 1) out.violations.push(`horizontal overflow at ${width}px: scrollWidth ${m.scrollW} > viewport ${m.innerW} (+${overflowPx}px)`);
  else if (overflowPx === 1) out.warnings.push(`1px overflow at ${width}px (subpixel rounding; check .spec-toggle-style fixed widths)`);
  for (const e of [...new Set(errors)]) out.violations.push(`page error at ${width}px: ${e}`);
  return check;
}

try {
  // wait for the debug endpoint
  let up = false;
  for (let i = 0; i < 40; i++) {
    try { await getJSON('/json/version'); up = true; break; } catch { await sleep(250); }
  }
  if (!up) { out.warnings.push('browser debug endpoint never came up on port ' + PORT); cleanup(); finish(2); }
  for (const w of widths) out.checks.push(await checkWidth(w));
  cleanup();
  finish(out.violations.length ? 1 : 0);
} catch (e) {
  out.warnings.push('render-check failed: ' + e.message);
  cleanup();
  finish(2);
}
