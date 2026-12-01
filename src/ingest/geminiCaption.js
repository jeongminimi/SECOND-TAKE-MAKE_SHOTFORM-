'use strict';
/**
 * 게시글 문구 초안을 제미나이에서 받는다 — 운영자가 제미나이 웹을 여러 번 오가는 일을 대신한다.
 *
 * src/ingest/youtubeSearch.js 와 같은 모양이다: fetchImpl 을 주입받고, AbortController + timeoutMs 로
 * 끊고, 키가 없으면 던지지 않고 { ok:false, reason:'no_key' } 를 돌려준다. 생성은 검색보다 느리므로
 * timeoutMs 는 20초로 둔다.
 *
 * 엔드포인트 주소와 요청 모양은 공식 문서(ai.google.dev)의 generateContent 를 따른다. 경로·파라미터
 * 이름이 판올림마다 바뀌므로 모델 이름은 config(gemini.model)로 빼 두었다 — AI Studio 에서 쓸 수 있는
 * 이름으로 바꾸면 된다. 이 파일이 정하는 것은 "무엇을 보내고 무엇을 받을지"뿐이다.
 *
 * 이 파일은 DB 에 아무것도 쓰지 않는다. 운영자가 고른 안만 화면이 캡션 칸에 넣는다. 받은 문구는
 * 검사를 거친다 — 모델은 지시를 어길 수 있어서, 네 줄 중 하나라도 빈 안은 버리고, 하나도 안 남으면
 * 실패로 돌려준다.
 *
 * 가사는 보내지도 받지도 않는다. ctx 에 가사 칸이 없고(whitelist), 프롬프트는 가사를 쓰지 말라고
 * 분명히 건다. 자동으로 가사를 가려내는 검사는 두지 않았다 — 믿을 만하게 가려낼 방법이 없다.
 */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-3.8-flash';

/** config/local.json (git-ignored) 먼저, 그다음 환경변수. config/default.json 은 절대 아니다. */
const apiKeyFor = (cfg) => cfg?.gemini?.apiKey || process.env.GEMINI_API_KEY || null;
const hasApiKey = (cfg) => Boolean(apiKeyFor(cfg));

/** `#K-Pop!` → `kpop`. # 없는 소문자 영숫자(+밑줄)로. 인스타그램이 못 담는 글자는 버린다. */
const normTag = (s) => String(s ?? '').trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]+/gu, '').toLowerCase();

/**
 * 제미나이에 보내는 맥락. 화면이 이미 아는 것만 담는다 — 운영자가 다시 타이핑하지 않는다.
 *
 * whitelist 다: 들어온 객체에 무엇이 들어 있든 여기 적힌 칸만 나간다. 그래서 가사 같은 것이 섞여
 * 들어와도 모델에 전달되지 않는다(test 8 이 이것을 단언한다).
 */
function buildCaptionContext(input = {}) {
  const str = (v) => { const s = String(v ?? '').trim(); return s || null; };
  const cd = input.countdown;
  const countdown = cd && Number.isFinite(Number(cd.days)) && Number(cd.days) >= 0
    ? { days: Math.round(Number(cd.days)), date: str(cd.date) }
    : null;
  return {
    title: str(input.title),
    performer: str(input.performer),
    why: str(input.why),
    source: str(input.source),
    segment_sec: Number.isFinite(Number(input.segment_sec)) ? Math.round(Number(input.segment_sec)) : null,
    today: str(input.today),
    weekday_ko: str(input.weekday_ko),
    countdown,
    mood: str(input.mood),
    angle: str(input.angle),
  };
}

/** 응답 형식을 고정한다. 자유 형식으로 받으면 매번 모양이 달라져 화면에 꽂을 수 없다. */
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    options: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title_en: { type: 'string' },
          line_en: { type: 'string' },
          title_ko: { type: 'string' },
          line_ko: { type: 'string' },
          hashtags: { type: 'array', items: { type: 'string' } },
        },
        required: ['title_en', 'line_en', 'title_ko', 'line_ko', 'hashtags'],
      },
    },
  },
  required: ['options'],
};

/** 모델에 거는 규칙. ctx 는 값만 담고, 지켜야 할 것은 여기에 글로 적는다. */
function buildPrompt(ctx) {
  const lines = [
    'You write the caption that goes under one Instagram reel for a music account that reposts live stages and covers.',
    'Return FOUR different options at once, as JSON only — no prose, no markdown, no code fence.',
    '',
    'Each option is four lines plus hashtags, in this exact shape:',
    '  title_en : a SHORT English headline line. Wrap it front and back with the SAME emoji (e.g. "🎷 … ☕️✨").',
    '  line_en  : one English line of description. End it with the SAME emoji on the end (e.g. "…🎅🎶").',
    '  title_ko : the Korean version of title_en — the same meaning, written naturally in Korean, NOT a literal translation. Use the SAME emoji as title_en.',
    '  line_ko  : the Korean version of line_en, natural Korean, with the SAME ending emoji as line_en.',
    '  hashtags : 8 to 10 tags, lowercase English, WITHOUT the # sign.',
    '',
    'Emoji rules are the whole point of the format:',
    '- The English line and its Korean version MUST use the SAME emoji. If the pair drifts the format is broken.',
    '- Pick emoji that fit the mood of the song (jazz 🎷, winter ❄️, coffee ☕️).',
    'Keep the English title short — it is the top line of a post, and a long one is not read.',
    '',
    'Hard rules:',
    '- Do NOT write, quote, translate or paraphrase any song LYRICS. The mood comes only from the title and the operator\'s note below.',
    '- Do NOT invent facts. Do not state a year, an album, who else performed, or anything not given below.',
    '- Use only the facts given here. Leave out what you are not told.',
  ];
  const put = (label, v) => { if (v) lines.push(`${label}: ${v}`); };
  lines.push('', 'What this reel is:');
  put('- Song / headline', ctx.title);
  put('- Performer', ctx.performer);
  put('- The operator\'s one-line note on why this version is worth watching', ctx.why);
  put('- Source credit shown on the video', ctx.source);
  if (ctx.segment_sec) lines.push(`- Clip length: about ${ctx.segment_sec} seconds`);
  put('- Today', ctx.today);
  put('- Today is (weekday, Korean)', ctx.weekday_ko);
  if (ctx.countdown) {
    lines.push(`- The operator is counting down ${ctx.countdown.days} days${ctx.countdown.date ? ` to ${ctx.countdown.date}` : ''}. If that date is a widely known public occasion you may name it; otherwise just use the number of days. Do not invent an occasion.`);
  }
  put('- The feeling of the song (operator\'s words)', ctx.mood);
  put('- What the operator wants to tie today to', ctx.angle);
  return lines.join('\n');
}

/** candidates[0] 의 text 조각들을 이어 붙여 JSON 으로 읽는다. ```json 같은 감싸개가 있으면 벗긴다. */
function extractOptions(body) {
  const parts = body?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p) => String(p?.text ?? '')).join('').trim();
  if (!text) return [];
  const unfenced = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed;
  try { parsed = JSON.parse(unfenced); } catch { return []; }
  return Array.isArray(parsed?.options) ? parsed.options : [];
}

/** 네 줄이 모두 찬 안만 남긴다. 해시태그는 # 없는 소문자로 다듬고 중복을 없앤다. */
function validateOptions(options) {
  const out = [];
  for (const o of options ?? []) {
    const four = ['title_en', 'line_en', 'title_ko', 'line_ko'].map((k) => String(o?.[k] ?? '').trim());
    if (four.some((v) => !v)) continue; // 한 칸이라도 비면 그 안은 버린다
    const hashtags = [...new Set((Array.isArray(o?.hashtags) ? o.hashtags : []).map(normTag).filter(Boolean))];
    out.push({ title_en: four[0], line_en: four[1], title_ko: four[2], line_ko: four[3], hashtags });
  }
  return out;
}

/**
 * 사실/운영자 태그가 앞, AI 추천이 뒤, 중복 제거. 모두 # 없는 소문자로 돌려준다.
 * 편집기에는 자동 생성 태그가 없으므로 "앞"은 운영자가 이미 쓴 해시태그다.
 */
function mergeHashtags(existing, aiTags) {
  const out = [];
  const push = (s) => { const t = normTag(s); if (t && !out.includes(t)) out.push(t); };
  for (const s of existing ?? []) push(s);
  for (const s of aiTags ?? []) push(s);
  return out;
}

/**
 * 네 안을 한 번에 받아 온다.
 *
 * @returns {Promise<{ok:true, options:Array}|{ok:false, reason:'no_key'|'quota'|'failed', detail?:string}>}
 */
async function draftCaption(ctx, { cfg, fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const key = apiKeyFor(cfg);
  if (!key) return { ok: false, reason: 'no_key' }; // 던지지 않고, 네트워크도 건드리지 않는다

  const model = String(cfg?.gemini?.model || DEFAULT_MODEL);
  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const payload = {
    contents: [{ role: 'user', parts: [{ text: buildPrompt(ctx) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA, temperature: 1 },
  };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
  } catch {
    return { ok: false, reason: 'failed', detail: 'network' };
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 429) return { ok: false, reason: 'quota' };
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 키는 요청에만 있고 응답 본문에는 없지만, 혹시 되돌아와도 지운다.
    const detail = String(body?.error?.message ?? res.status).split(key).join('<키>');
    return { ok: false, reason: 'failed', detail };
  }

  const options = validateOptions(extractOptions(body));
  if (!options.length) return { ok: false, reason: 'failed', detail: 'no_valid_options' };
  return { ok: true, options };
}

module.exports = {
  draftCaption, buildCaptionContext, buildPrompt, validateOptions, extractOptions,
  mergeHashtags, normTag, hasApiKey, apiKeyFor, API_BASE, DEFAULT_MODEL, RESPONSE_SCHEMA,
};
