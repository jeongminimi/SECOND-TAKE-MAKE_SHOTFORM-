'use strict';
/**
 * 영상에 나가는 모습 — 색, 구분선, 그리고 영상에 구울 수 없는 글자.
 *
 * Two things the operator saw and reported, kept in one place because they are one surface:
 *
 *  1. The account name and the little tag box came out near-white. The colour was read from the word
 *     in that box alone, and "X-MAS 2026 D-27" matches no version word, so it fell through to the
 *     near-white default — and two of the shapes drew no line under the header at all.
 *  2. 🎄 came out as □. drawtext draws a line with one font and never falls back letter by letter,
 *     and the Korean font has no emoji in it.
 *
 * What is pinned here is the rule, not the pixels: a chosen colour is kept and used, the word still
 * chooses when nothing was, every shape with a header draws the line under it, and the emoji font is
 * used exactly when it can be — on a line with emoji and no Korean.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { makeEnv } = require('./helpers');
const { listTemplates, FilterBuilder, hasEmoji, hasCJK } = require('../src/render/templateEngine');
const { ACCENTS } = require('../src/render/renderReel');
const { ACCENT_KEYS, accentFromTag, shapeEdit, saveEdit } = require('../src/edit/editVideo');
const { createApp } = require('../src/web/server');
const T = require('../src/util/terms');

const TREE = String.fromCodePoint(0x1F384);
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'public', f), 'utf8');

/** A folder of its own with one real video in it, so a cut can be checked end to end. */
async function envWithClip() {
  const env = await makeEnv();
  if (!env.ffmpeg) return null;
  const dir = path.join(env.dir, 'videofolder');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(env.cfg.resolved.testAssets, 'sample_live_clip.mp4'), path.join(dir, 'stage.mp4'));
  env.cfg.resolved.video = dir;
  return env;
}

// ── 구분선: 제목 줄 아래 ─────────────────────────────────────────────────────────────────────────
test('look: every shape that draws the account name also draws the line under it', () => {
  const withHeader = listTemplates().filter((t) => t.elements.some((e) => e.bind === 'brand' && (e.y ?? 0) < 400));
  assert.ok(withHeader.length >= 5, `expected the shapes with a header, got ${withHeader.map((t) => t.id)}`);
  for (const tpl of withHeader) {
    const line = tpl.elements.find((e) => e.type === 'box' && e.color === 'accent');
    assert.ok(line, `${tpl.id}: no line under the header`);
    const brand = tpl.elements.find((e) => e.bind === 'brand');
    assert.ok(line.y > brand.y, `${tpl.id}: the line must sit under the name, not over it`);

    // and nothing may land on the line — the tag box used to start where the line now is
    const pill = tpl.elements.find((e) => e.type === 'pill');
    if (pill) assert.ok(pill.y >= line.y + line.h, `${tpl.id}: the tag box sits on the line (${pill.y} < ${line.y + line.h})`);
  }
});

// ── 색: 고른 색이 이긴다 ─────────────────────────────────────────────────────────────────────────
test('look: the word in the box still picks a colour, and a pressed swatch overrules it', () => {
  assert.equal(accentFromTag('COVER'), 'cover');
  assert.equal(accentFromTag('LIVE BAND VERSION'), 'band');
  // 보고된 경우가 이것이다 — 어느 말에도 맞지 않아 거의 흰색이 됐다.
  assert.equal(accentFromTag(`X-MAS 2026 D-27 ${TREE}`), 'live', 'a word that matches nothing falls back');
  assert.equal(accentFromTag(''), 'live');

  for (const key of ACCENT_KEYS) {
    assert.ok(ACCENTS[key], `the renderer has no colour for "${key}"`);
    assert.ok(T.ko('accent', key) !== key, `no Korean name for the colour "${key}"`);
  }
});

test('look: a chosen colour is stored, an invented one is not, and the renderer is told which', async (t) => {
  const env = await envWithClip();
  if (!env) return t.skip('FFmpeg not available');
  // The temp folder is outside the project, so the file is referred to the way listVideoFiles() would
  // report it there: by its own path.
  const base = {
    file_ref: path.join(env.cfg.resolved.video, 'stage.mp4'), file_name: 'stage.mp4', start_sec: 1, end_sec: 6,
    shape: 'clip-large', credit_on: 1, credit_text: 'Source: TEST', tag_text: `X-MAS 2026 D-27 ${TREE}`,
  };

  assert.equal(shapeEdit(env.cfg, { ...base, accent: 'cover' }).accent, 'cover');
  assert.equal(shapeEdit(env.cfg, { ...base, accent: 'turquoise' }).accent, null, 'a key the palette does not have is dropped');
  assert.equal(shapeEdit(env.cfg, base).accent, null, 'and no choice stays no choice, so the word keeps deciding');

  // the row round-trips, which is what the editor reopens
  const row = saveEdit(env.db, env.cfg, { ...base, accent: 'orchestra' });
  assert.equal(row.accent, 'orchestra');
  assert.equal(env.db.prepare('SELECT accent FROM edits WHERE id = ?').get(row.id).accent, 'orchestra');
});

test('look: the screen is handed the renderer’s own colours, not a second copy of them', async () => {
  const env = await makeEnv();
  const server = http.createServer(createApp(env.cfg, env.db));
  await new Promise((r) => server.listen(0, r));
  try {
    const r = await (await fetch(`http://127.0.0.1:${server.address().port}/api/edit/shapes`)).json();
    assert.ok(Array.isArray(r.accents) && r.accents.length >= 5, 'the palette comes with the shapes');
    for (const a of r.accents) {
      assert.equal(a.color.toLowerCase(), `#${String(ACCENTS[a.key]).replace(/^0x/, '').toLowerCase()}`,
        `${a.key}: the swatch is not the colour the file gets`);
      assert.ok(/[가-힣]/.test(a.ko), `${a.key}: the operator reads this name, so it is Korean`);
    }
    const colors = r.accents.map((a) => a.color);
    assert.equal(new Set(colors).size, colors.length, 'two swatches of one colour would be two buttons for one choice');
  } finally { server.close(); }
});

test('look: the frame on screen uses the chosen colour the way the filter does', () => {
  const compose = read('compose.js');
  assert.match(compose, /function accentFor\(tagText, chosen = null, palette = null\)/);
  assert.match(compose, /if \(chosen && table\[chosen\]\) return table\[chosen\]/, 'a pressed swatch wins on screen too');
  assert.match(compose, /accentFor\(data\.tag, data\.accent, palette\)/, 'and the frame is drawn with it');
  const edit = read('edit.js');
  assert.match(edit, /accent: E\.accent/, 'the choice is sent with the cut');
  assert.match(edit, /E\.accent = E\.accent === sw\.dataset\.accent \? null : sw\.dataset\.accent/,
    'pressing the colour that is already on hands the choice back to the word in the box');
});

// ── 영상은 화면에 남고, 글자 칸만 내려간다 ─────────────────────────────────────
test('look: the picture stays on screen while the panel beside it is scrolled', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'public', 'style.css'), 'utf8');
  const main = (css.match(/^\.editMain \{[^}]*\}/m) ?? [''])[0];
  assert.match(main, /position: sticky/, 'the left column must follow the scroll');
  assert.match(main, /top: var\(--stickTop/, 'and start under the top bar, whose height is measured');
  assert.match(main, /max-height: calc\(100vh/, 'otherwise its lower half scrolls out of reach');

  // 한 줄로 쌓이는 좁은 화면에서는 꺼진다 — 글자 칸 위를 덮으면 안 되기 때문이다.
  const narrow = css.slice(css.indexOf('@media (max-width: 1000px)'));
  assert.match(narrow.slice(0, 400), /\.editMain \{ position: static/, 'stacked, there is nothing to stick to');

  const edit = read('edit.js');
  assert.match(edit, /setProperty\('--stickTop'/, 'the real height of the top bar is what the offset is');
  assert.match(edit, /window\.innerHeight - around/, 'and the picture gives up the room the controls need');
});

// ── 이모지: 구울 수 있을 때만 굽는다 ──────────────────────────────────────────────────────────────
test('look: the emoji font draws a line with emoji and no Korean, and nothing else', () => {
  const fb = new FilterBuilder('.', 'C:/fonts/korean.ttf', 'C:/fonts/emoji.ttf');
  assert.equal(fb.fontFor(`X-MAS 2026 D-27 ${TREE}`), 'C:/fonts/emoji.ttf', 'emoji with no Korean: the emoji font draws it');
  assert.equal(fb.fontFor(`크리스마스 ${TREE}`), 'C:/fonts/korean.ttf', 'mixed: Korean wins and the emoji comes out as a box');
  assert.equal(fb.fontFor('LUMINA – Starlight Avenue'), 'C:/fonts/korean.ttf', 'no emoji: nothing changes');
  assert.equal(fb.fontFor('공연자 – 곡명'), 'C:/fonts/korean.ttf');

  // a machine with no emoji font keeps working, drawing □ as before
  assert.equal(new FilterBuilder('.', 'C:/fonts/korean.ttf').fontFor(`X-MAS ${TREE}`), 'C:/fonts/korean.ttf');

  assert.ok(hasEmoji(TREE) && !hasCJK(TREE));
  assert.ok(hasCJK('한글') && !hasEmoji('한글'));
});

test('look: the screen warns about the text it cannot burn, in the block it was typed in', () => {
  const common = read('common.js');
  assert.match(common, /function emojiNote\(text\)/);
  assert.match(common, /한글과 같이 쓴 이모지는 영상에서 네모/, 'the mixed case is named for what it is');

  // the same two tests the renderer draws by, so the warning cannot say one thing and the file do another
  const engine = fs.readFileSync(path.join(__dirname, '..', 'src', 'render', 'templateEngine.js'), 'utf8');
  for (const re of ['const EMOJI_RE = ', 'const CJK_RE = ']) {
    const line = (s) => s.split('\n').find((l) => l.startsWith(re));
    assert.equal(line(common), line(engine), `${re}differs between the screen and the renderer`);
  }

  const edit = read('edit.js');
  assert.match(edit, /const note = emojiNote\(E\.text\[b\.field\]\)/, 'every text block is checked');
  assert.match(edit, /emj\.hidden = !note/, 'and the warning appears and disappears as it is typed');
});
