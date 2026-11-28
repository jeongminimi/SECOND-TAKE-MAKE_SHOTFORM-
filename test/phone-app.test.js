'use strict';
/**
 * 폰 홈 화면 앱 — 아이콘을 눌러 주소창 없이 열리게 하는 부분.
 *
 * Nothing here changes what the program does: the PC still runs FFmpeg and still holds the videos.
 * What is pinned is the handful of files a phone reads before it will offer "install", because every
 * one of them is easy to break by accident and the breakage only shows on a phone, where no test runs.
 *
 * The one thing worth remembering: a browser only installs over a secure connection, so the service
 * worker registration must stay behind that check — and the worker must stay empty, or a stale copy
 * of the screen would be served after the program on the PC has moved on.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { makeEnv } = require('./helpers');
const { createApp } = require('../src/web/server');

const pub = (f) => path.join(__dirname, '..', 'src', 'web', 'public', f);
const read = (f) => fs.readFileSync(pub(f), 'utf8');

/** PNG 머리말에서 실제 크기를 읽습니다 — 선언한 크기와 다르면 폰이 아이콘을 버립니다. */
function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.subarray(1, 4).toString(), 'PNG', `${file} is not a PNG`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

async function serve(fn) {
  const env = await makeEnv();
  const server = http.createServer(createApp(env.cfg, env.db));
  await new Promise((r) => server.listen(0, r));
  try { await fn(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); }
}

test('phone: the manifest is served as a manifest, and says what a home-screen app needs', async () => {
  await serve(async (base) => {
    const res = await fetch(`${base}/manifest.webmanifest`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /application\/manifest\+json/,
      'served as plain text, a phone ignores it');

    const m = await res.json();
    assert.equal(m.start_url, '/');
    assert.equal(m.scope, '/');
    assert.equal(m.display, 'standalone', 'otherwise it opens as a browser tab, not as an app');
    assert.ok(m.name && m.short_name, 'the name under the icon');
    for (const key of ['theme_color', 'background_color']) {
      assert.match(m[key], /^#[0-9a-fA-F]{6}$/, `${key} is what the phone paints around the screen`);
    }
    const sizes = m.icons.map((i) => i.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'both sizes or no install offer');
    assert.ok(m.icons.some((i) => String(i.purpose).includes('maskable')),
      'without a maskable icon Android crops the mark into its own shape');
  });
});

test('phone: every icon the manifest promises exists, at the size it claims', async () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  await serve(async (base) => {
    for (const icon of m.icons) {
      const res = await fetch(base + icon.src);
      assert.equal(res.status, 200, `${icon.src} is listed but not served`);
      assert.match(res.headers.get('content-type') ?? '', /image\/png/);
      const [w, h] = icon.sizes.split('x').map(Number);
      assert.deepEqual(pngSize(pub(icon.src.replace(/^\//, ''))), { w, h }, `${icon.src} is not ${icon.sizes}`);
    }
    // 아이폰은 manifest 를 보지 않고 이 한 줄을 봅니다.
    assert.equal((await fetch(`${base}/apple-touch-icon.png`)).status, 200);
    assert.deepEqual(pngSize(pub('apple-touch-icon.png')), { w: 180, h: 180 });
  });
});

test('phone: the page tells both kinds of phone how to install it', () => {
  const page = read('index.html');
  for (const marker of [
    'rel="manifest" href="/manifest.webmanifest"',
    'rel="apple-touch-icon"',
    'name="apple-mobile-web-app-capable" content="yes"',   // 아이폰: 주소창 없이
    'name="mobile-web-app-capable" content="yes"',         // 안드로이드
    'name="theme-color" content="#101014"',
    'viewport-fit=cover',                                  // 노치 아래까지 그리고
  ]) {
    assert.ok(page.includes(marker), `the page is missing ${marker}`);
  }
  // …그리고 그 자리를 비워 둡니다. 둘 중 하나만 있으면 시계가 글자를 덮습니다.
  const css = read('style.css');
  assert.match(css, /@media \(display-mode: standalone\)/);
  assert.match(css, /env\(safe-area-inset-top/);
});

test('phone: the worker is registered only where install is possible, and caches nothing', () => {
  const page = read('index.html');
  assert.match(page, /window\.isSecureContext/,
    'registering over plain http throws, and the error is the operator’s to read for nothing');
  assert.match(page, /navigator\.serviceWorker\.register\('\/sw\.js'\)/);

  const sw = read('sw.js');
  assert.match(sw, /addEventListener\('fetch'/, 'no fetch handler, no install offer');
  for (const forbidden of ['caches.open', 'cache.put', 'cache.addAll', 'respondWith']) {
    assert.ok(!sw.includes(forbidden),
      `sw.js uses ${forbidden} — a cached screen outlives the program it came from`);
  }
});

test('phone: the built-in server also knows what a manifest is', () => {
  const mini = fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'mini-express.js'), 'utf8');
  assert.match(mini, /'\.webmanifest': 'application\/manifest\+json'/,
    'on a machine without Express the phone would be handed a file it ignores');
});
