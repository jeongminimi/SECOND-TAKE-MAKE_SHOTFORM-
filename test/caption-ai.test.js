'use strict';
/**
 * 게시글 문구를 제미나이에서 받아 오는 부분.
 *
 * 진짜 키도, 네트워크도 쓰지 않는다 — fetchImpl 을 가짜로 주입해 모든 경우를 검사한다. youtube-search
 * 테스트와 같은 방식이다. 검사하는 것: 키가 없으면 네트워크를 건드리지 않고 조용히 거절하는지, 429 를
 * 한도 초과로 읽는지, 받은 안을 형식대로 걸러 내는지, 라우트가 실패해도 200 으로 돌려주는지, 어떤
 * 경우에도 DB 를 건드리지 않는지, 그리고 보내는 맥락에 가사 칸이 없는지.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { makeEnv, count } = require('./helpers');
const { createApp } = require('../src/web/server');
const {
  draftCaption, buildCaptionContext, validateOptions, mergeHashtags, hasApiKey,
} = require('../src/ingest/geminiCaption');

const cfgWithKey = { gemini: { apiKey: 'TEST-KEY-NOT-REAL', model: 'gemini-test' } };

/** 모델이 잘 돌려줬을 때의 응답 — candidates[0].content.parts[].text 안에 JSON 문자열. */
const geminiOk = (obj) => ({
  ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }),
});

const fourGood = {
  options: Array.from({ length: 4 }, (_, i) => ({
    title_en: `🎷 Title ${i} ☕️✨`,
    line_en: `Line ${i} 🎅🎶`,
    title_ko: `🎷 제목 ${i} ☕️✨`,
    line_ko: `설명 ${i} 🎅🎶`,
    hashtags: ['christmasjazz', 'louisarmstrong', 'mondaymotivation'],
  })),
};

/** GEMINI_API_KEY 가 이 PC 에 실제로 있을 수 있으니, 키 없는 경우를 검사할 땐 잠시 지운다. */
function withoutEnvKey(fn) {
  const before = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  return Promise.resolve(fn()).finally(() => { if (before !== undefined) process.env.GEMINI_API_KEY = before; });
}

// ── 1: 키가 없으면 네트워크를 건드리지 않고 조용히 거절한다 ────────────────────────────────────────
test('caption: no key means no_key — and not a single network call', async () => {
  await withoutEnvKey(async () => {
    assert.equal(hasApiKey({}), false);
    assert.equal(hasApiKey(cfgWithKey), true);

    let called = false;
    const spy = async () => { called = true; return geminiOk(fourGood); };
    const r = await draftCaption(buildCaptionContext({ title: 'x' }), { cfg: {}, fetchImpl: spy });
    assert.deepEqual(r, { ok: false, reason: 'no_key' });
    assert.equal(called, false, 'the key is checked before anything is sent');
  });
});

// ── 2: 429 는 한도 초과다 ─────────────────────────────────────────────────────────────────────────
test('caption: a 429 is read as quota, not a generic failure', async () => {
  const refuse = async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'RESOURCE_EXHAUSTED' } }) });
  const r = await draftCaption(buildCaptionContext({ title: 'x' }), { cfg: cfgWithKey, fetchImpl: refuse });
  assert.deepEqual(r, { ok: false, reason: 'quota' });
});

// ── 3: 정상 응답이면 네 안이, 각 안에 네 줄과 해시태그가 ──────────────────────────────────────────
test('caption: a good answer becomes four options, each with four lines and hashtags', async () => {
  const captured = {};
  const fetchImpl = async (url, opts) => { captured.url = String(url); captured.opts = opts; return geminiOk(fourGood); };
  const r = await draftCaption(buildCaptionContext({ title: 'Louis Armstrong', mood: 'warm' }), { cfg: cfgWithKey, fetchImpl });

  assert.equal(r.ok, true);
  assert.equal(r.options.length, 4);
  for (const o of r.options) {
    for (const k of ['title_en', 'line_en', 'title_ko', 'line_ko']) assert.ok(o[k], `${k} is filled`);
    assert.ok(Array.isArray(o.hashtags) && o.hashtags.length, 'hashtags come back as a list');
    assert.ok(o.hashtags.every((h) => !h.startsWith('#')), 'tags are stored without the # sign');
  }
  // 요청은 POST 이고, 응답 형식을 JSON 으로 고정한다.
  assert.equal(captured.opts.method, 'POST');
  const sent = JSON.parse(captured.opts.body);
  assert.equal(sent.generationConfig.responseMimeType, 'application/json');
  assert.ok(sent.generationConfig.responseSchema, 'a schema pins the shape of the answer');
  assert.match(captured.url, /:generateContent\?key=/, 'the official generateContent method');
  assert.ok(captured.url.includes('TEST-KEY-NOT-REAL'), 'the key travels in the request URL, not the body');
});

// ── 4: 한 칸이라도 빈 안은 버린다 ─────────────────────────────────────────────────────────────────
test('caption: an option with an empty line is dropped, the rest are kept', async () => {
  const mixed = { options: [
    { title_en: 'a', line_en: 'b', title_ko: 'ㄷ', line_ko: '', hashtags: ['x'] }, // line_ko 비었음 → 버림
    ...fourGood.options.slice(0, 3),
  ] };
  const r = await draftCaption(buildCaptionContext({ title: 'x' }), { cfg: cfgWithKey, fetchImpl: async () => geminiOk(mixed) });
  assert.equal(r.ok, true);
  assert.equal(r.options.length, 3, 'the broken one is gone, the three good ones stay');

  // validateOptions 자체도 같은 규칙으로 검사한다 (단위)
  assert.equal(validateOptions(mixed.options).length, 3);
});

// ── 5: 네 안이 다 망가졌으면 실패 ─────────────────────────────────────────────────────────────────
test('caption: when nothing survives the check, it fails cleanly', async () => {
  const allBroken = { options: Array.from({ length: 4 }, () => ({ title_en: 'only one line', hashtags: [] })) };
  const r = await draftCaption(buildCaptionContext({ title: 'x' }), { cfg: cfgWithKey, fetchImpl: async () => geminiOk(allBroken) });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'failed');

  // 아예 JSON 이 아니어도(모델이 산문을 돌려줘도) 터지지 않고 failed 로 온다.
  const prose = { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'here are some ideas…' }] } }] }) };
  const r2 = await draftCaption(buildCaptionContext({ title: 'x' }), { cfg: cfgWithKey, fetchImpl: async () => prose });
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'failed');
});

// ── 6 & 7: 라우트는 실패해도 200 + ok:false 로 오고, 어떤 경우에도 DB 행 수는 그대로다 ─────────────
test('caption route: failure is 200 + ok:false, and the database is never written to', async () => {
  const { db, cfg } = await makeEnv({ gemini: { apiKey: null } }, { seed: false });
  await withoutEnvKey(async () => {
    const server = http.createServer(createApp(cfg, db));
    await new Promise((r) => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const before = count(db, 'edits');
      const res = await fetch(`${base}/api/caption/draft`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Louis Armstrong', mood: 'warm', countdown_date: '2026-12-25' }),
      });
      assert.equal(res.status, 200, 'never 500 — the screen must not read this as "등록 실패"');
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(body.reason, 'no_key');
      assert.match(body.message, /config\/local\.json/, 'the message tells the operator where the key goes');
      assert.equal(count(db, 'edits'), before, 'drafting a caption writes no row');

      // 화면은 키가 없을 때 버튼을 꺼야 하므로, shapes 가 그 사실을 알려 준다.
      const shapes = await (await fetch(`${base}/api/edit/shapes`)).json();
      assert.equal(shapes.captionAi, false, 'no key → the button stays off');
    } finally { server.close(); }
  });
});

// ── 8: 보내는 맥락에 가사 칸이 없다 ───────────────────────────────────────────────────────────────
test('caption: the context carries no lyrics — whatever is passed in', () => {
  const ctx = buildCaptionContext({
    title: 'Louis Armstrong', performer: 'Louis Armstrong', why: 'you stop hearing the original',
    mood: 'southern christmas', angle: 'monday', segment_sec: 25,
    lyrics: 'I see trees of green…', 가사: '푸른 나무가 보이네', text: 'whatever',
  });
  assert.ok(!('lyrics' in ctx) && !('가사' in ctx), 'no lyrics field reaches the model');
  assert.ok(!JSON.stringify(ctx).includes('trees of green') && !JSON.stringify(ctx).includes('푸른 나무'),
    'and nothing that was pasted as lyrics survives the whitelist');
  // 보내야 하는 칸은 그대로 있다.
  for (const k of ['title', 'performer', 'why', 'mood', 'angle', 'segment_sec']) assert.ok(k in ctx);
});

// ── 9: 해시태그 합치기 — 사실/운영자가 앞, AI 가 뒤, 중복 제거 ────────────────────────────────────
test('caption: hashtags merge with the operator\'s own first, AI after, no duplicates', () => {
  const merged = mergeHashtags(['#livemusic', 'louisarmstrong'], ['louisarmstrong', 'christmasjazz', 'MondayMotivation']);
  assert.deepEqual(merged, ['livemusic', 'louisarmstrong', 'christmasjazz', 'mondaymotivation'],
    'existing kept in place, AI appended, the repeat dropped, all lowercased without #');
  assert.deepEqual(mergeHashtags([], []), []);
});

// ── 10: 화면은 조사 결과가 아니라 추천임을 분명히 말한다 ──────────────────────────────────────────
test('caption screen: the editor labels the tags a recommendation, and wires the pieces', () => {
  const editJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'public', 'edit.js'), 'utf8');
  assert.match(editJs, /AI 추천입니다 — 인스타그램 검색창에서 게시물 수를 확인하세요/,
    'it must not look like research');
  assert.match(editJs, /data-usecap/, '「이걸로 넣기」 puts a chosen option into the caption');
  assert.match(editJs, /이미 쓴 글이 있습니다/, 'it asks before overwriting an existing caption');
  assert.match(editJs, /\/api\/caption\/draft/, 'and it calls the draft route');
});
