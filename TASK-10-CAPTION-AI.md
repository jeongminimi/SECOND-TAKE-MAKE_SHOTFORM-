# 10순위 — 게시글 문구를 프로그램 안에서 받기 (Gemini 연동)

작성 2026-11-30

---

## 0. 왜 하는가

운영자는 지금 제미나이 웹을 열어 **6번 주고받아** 게시글을 만듭니다. 곡 느낌 묻고, 오늘 요일과 엮고, D-day 확인하고, 문구 4개 받고, 영어 다듬고.

그중 **프로그램이 이미 알고 있어서 물어볼 필요가 없는 것**이 대부분입니다 — 공연자·곡명·공연 유형·구간·채널·오늘 날짜·요일. 그걸 프로그램이 넘기면 **운영자는 한 줄만 치고 버튼 한 번**이면 됩니다.

하루 한 편만 만드므로 호출량은 문제가 되지 않습니다.

---

## 1. 이미 있는 것 — 그대로 따라가세요

새 방식을 만들지 마세요. 이 프로젝트에 이미 자리 잡은 방식이 있습니다.

| 할 일 | 그대로 따라갈 곳 |
|---|---|
| 외부 API 키 보관 | `config/default.json` 의 `youtube` 블록 (`apiKey: null` + `_apiKeyNote` + `_quotaNote`) |
| 외부 호출 모듈 | `src/ingest/youtubeSearch.js` — `fetchImpl` 주입, `AbortController`, `timeoutMs = 8000` |
| 라우트 응답 | `res.json` · `res.status` **만** 씁니다. `mini-express.js` 에 있는 것은 `json·send·sendFile·set·status·statusCode·type` 뿐입니다 |
| 캡션이 들어가는 곳 | `edit.js` 의 `E.caption` → `<textarea id="caption">` (2200자) |
| 운영자 해시태그 | `performance_candidates.extra_hashtags` 컬럼 (이미 있음) |

---

## 2. 운영자가 쓰는 글의 틀 — 이게 결과물입니다

```
🎷Starting Monday with Louis Armstrong☕️✨                           ← ① 영어 제목줄
Why dread Monday morning when you can start counting down            ← ② 영어 설명 한 줄
   D-25 to Christmas instead? 🎅🎶
🎷Louis Armstrong과 함께 시작하는 월요일 ☕️✨                         ← ③ ①의 한국어판
월요일 아침이라고 우울해할 게 뭐 있어? 크리스마스 D-25 카운트다운      ← ④ ②의 한국어판
   핑계로 신나게 시작하면 되는데!🎅🎶
#christmasjazz #louisarmstrong #mondaymotivation …                   ← ⑤ 해시태그
```

**이모지 규칙이 핵심입니다.**

- 제목줄(①③)은 **앞뒤로 같은 이모지**를 감쌉니다 — `🎷 … ☕️✨`
- 설명줄(②④)은 **끝에 같은 이모지**를 붙입니다 — `🎅🎶`
- **영어와 한국어가 반드시 같은 이모지를 씁니다.** 짝이 어긋나면 틀이 깨집니다.
- 곡 분위기에 맞춰 고릅니다 (재즈 🎷, 겨울 ❄️, 커피 ☕️).

③④는 ①②의 **번역이 아니라 같은 뜻의 한국어판**입니다. 직역하면 어색합니다.

---

# 10-1. 키 보관

`config/default.json` 에 `gemini` 블록을 추가합니다. **`youtube` 블록과 똑같은 모양으로** 쓰세요.

```json
"gemini": {
  "apiKey": null,
  "model": "gemini-3.8-flash",
  "_apiKeyNote": "Google AI Studio(aistudio.google.com)에서 받은 키. 여기에 적지 말고 config/local.json 또는 GEMINI_API_KEY 환경변수에 넣으세요 — 이 파일은 Git에 올라갑니다. 키가 없으면 「문구 받기」 버튼만 꺼지고 나머지는 그대로 동작합니다.",
  "_quotaNote": "무료 등급. 2026-11-30 확인 시점에 출처마다 수치가 달랐습니다(하루 20회~1,500회). 본인 프로젝트의 실제 한도는 AI Studio에서 확인하세요. 하루 한 편이면 어느 쪽이든 넉넉합니다. 초과하면 429가 오고, 그때는 과금 없이 다음날까지 멈춥니다.",
  "_groundingNote": "Google Search grounding 은 무료 등급 API에서 쓸 수 없습니다. 그래서 해시태그는 모델이 아는 범위의 추천이며 조사 결과가 아닙니다. 화면에 그렇게 표시해야 합니다."
}
```

`.gitignore` 가 `config/local.json` 을 이미 막고 있습니다. **확인만 하고 건드리지 마세요.**

---

# 10-2. 서버 모듈 — `src/ingest/geminiCaption.js` (신규)

`src/ingest/youtubeSearch.js` 의 구조를 그대로 가져가세요.

```js
async function draftCaption(ctx, { cfg, fetchImpl = fetch, timeoutMs = 20000 } = {})
```

**엔드포인트 주소와 요청 모양은 제 기억에서 가져오지 말고, 지금 공식 문서(ai.google.dev)를 보고 쓰세요.** 경로와 파라미터 이름이 판올림마다 바뀝니다. 이 지시서는 "무엇을 보내고 무엇을 받을지"만 정합니다.

- `AbortController` + `timeoutMs`. 생성은 검색보다 느리므로 20초로 둡니다.
- `fetchImpl` 을 주입받습니다 — 테스트가 실제 네트워크를 쓰지 않습니다.
- 키가 없으면 **던지지 말고** `{ ok: false, reason: 'no_key' }` 를 돌려줍니다.
- 429 는 `{ ok: false, reason: 'quota' }`, 그 외 실패는 `{ ok: false, reason: 'failed', detail }`.
- **DB에 아무것도 쓰지 않습니다.**

## 보내는 맥락 (`ctx`)

프로그램이 이미 아는 것만 담습니다. 운영자가 다시 타이핑하지 않습니다.

```
performer_en, title_en, original_artist_en, performance_type, arrangement_tags,
channel_name, segment_start_sec, segment_end_sec,
today (YYYY-MM-DD), weekday_ko ('월요일'),
countdown: { label: '크리스마스', days: 25 } | null,
mood: '운영자가 한 줄로 쓴 곡 느낌',
angle: '오늘 엮고 싶은 것' | null
```

## 모델에 거는 규칙 (프롬프트)

반드시 들어가야 하는 지시입니다.

1. **JSON만** 돌려줄 것. 설명 문장 금지. 응답 형식을 `responseMimeType: 'application/json'` 과 `responseSchema` 로 고정하세요 — 자유 형식으로 받으면 매번 모양이 달라져 화면에 꽂을 수 없습니다.
   **그 파라미터를 이 모델이 안 받으면** 프롬프트 안에서 JSON만 쓰라고 지시하고, 받은 뒤 ```json 같은 감싸개를 벗겨내는 방식으로 가세요. 어느 쪽이든 **10-2 끝의 형식 검사는 반드시 거칩니다** — 모델은 지시를 어길 수 있습니다.
2. **안 4개**를 한 번에.
3. 이모지 짝 맞추기 규칙(위 2장)을 그대로.
4. 영어 제목줄은 **짧게** — 영상이 아니라 글 맨 윗줄이지만, 길면 읽히지 않습니다.
5. **가사를 쓰지 말 것.** 인용도, 번역도, 비슷하게 바꿔 쓰는 것도 금지. 곡의 분위기는 운영자가 써준 `mood` 와 곡 제목에서만 가져옵니다.
6. **사실을 지어내지 말 것.** 공연 연도, 앨범, 누가 함께 불렀는지 등 `ctx` 에 없는 사실은 쓰지 않습니다.
7. 해시태그 8~10개. `#` 없이 소문자 영문으로.

## 돌려받는 모양

```json
{ "options": [
  { "title_en": "🎷Starting Monday with Louis Armstrong☕️✨",
    "line_en":  "Why dread Monday morning when you can start counting down D-25 to Christmas instead? 🎅🎶",
    "title_ko": "🎷Louis Armstrong과 함께 시작하는 월요일 ☕️✨",
    "line_ko":  "월요일 아침이라고 우울해할 게 뭐 있어? …🎅🎶",
    "hashtags": ["christmasjazz", "louisarmstrong", "mondaymotivation"] } ,
  { … }, { … }, { … }
] }
```

받은 뒤 서버에서 **형식을 검사**하세요. 네 칸 중 하나라도 비었거나 `options` 가 4개가 아니면 그 안은 버립니다. 하나도 안 남으면 `{ ok: false, reason: 'failed' }`.

---

# 10-3. 라우트

```
POST /api/caption/draft
body: { candidate_id | 화면이 들고 있는 ctx, mood, angle, countdown_date }
→ 200 { ok: true, options: [ … ] }
→ 200 { ok: false, reason: 'no_key' | 'quota' | 'failed', message: '<한글 안내>' }
```

- **실패도 200으로 돌려주고 `ok: false` 로 구분하세요.** 500을 던지면 화면이 "등록 실패"로 오해합니다.
- `message` 는 운영자가 읽을 한글입니다.
  - `no_key` → `제미나이 키가 없습니다. config/local.json 에 넣으면 이 버튼이 켜집니다.`
  - `quota` → `오늘 한도를 다 썼습니다. 직접 쓰시거나 제미나이 웹을 쓰세요.`
  - `failed` → `문구를 받지 못했습니다. 직접 쓰셔도 됩니다.`
- **DB에 쓰지 않습니다.**
- `res.json` · `res.status` 만 씁니다.

---

# 10-4. 화면 — ② 구간과 문구

캡션 칸(`#caption`) 바로 위에 넣습니다.

```
이 곡·무대의 느낌   [ 눈 대신 목련과 재즈가 있는 남부의 크리스마스        ]
오늘 엮고 싶은 것   [ 월요일인데 크리스마스가 25일 남았다는 것            ]  (비워도 됨)
세는 날             [ 2026-12-25 ]  → 오늘부터 D-25     (비우면 요일만 씁니다)

세 칸 모두 **그 자리에서만 쓰는 값입니다. DB에 저장하지 마세요** — 컬럼을 새로 만들 일이 없습니다. 화면을 새로 고치면 비어도 됩니다.

                    [ 문구 받기 ]
```

누르면 **4개 안이 카드로** 나옵니다. 각 카드에 네 줄과 해시태그, 그리고 **「이걸로 넣기」** 버튼.

누르면 `#caption` 에 이 순서로 들어갑니다.

```
title_en
line_en
title_ko
line_ko
(빈 줄)
해시태그
```

**기존 캡션을 덮어쓰기 전에 물어보세요.** 이미 쓴 글이 있는데 말없이 지우면 안 됩니다.

해시태그 아래에 작게 **「AI 추천입니다 — 인스타그램 검색창에서 게시물 수를 확인하세요」** 를 넣으세요. 조사 결과처럼 보이면 안 됩니다.

## 버튼이 꺼져 있어야 할 때

- 키가 없을 때 (서버가 `no_key` 를 알려주면 버튼을 끄고 이유를 옆에 표시)
- 공연자·곡명이 비었을 때 — 보낼 맥락이 없습니다
- 요청이 도는 중 (두 번 눌러 한도를 낭비하지 않게)

---

# 10-5. 해시태그 합치기

지금 `src/copy/templates.js` 의 `hashtags()` 가 공연 유형·공연자·곡명에서 **사실 기반 태그**를 자동으로 만듭니다. AI 것이 여기에 겹칩니다.

```
자동 생성 (사실)   #cover #livemusic #louisarmstrong        ← 그대로 둡니다
AI 추천 (분위기)   #christmasjazz #mondaymotivation          ← 뒤에 붙입니다
운영자 입력        extra_hashtags                            ← 맨 뒤
```

**중복은 제거하고, 순서는 사실 → AI → 운영자.** 운영자가 고른 안의 해시태그는 `extra_hashtags` 에 저장해 다음에도 남게 하세요.

---

# 11. 절대 지킬 것

1. **AI가 채우면 안 되는 칸이 있습니다.**

| AI가 써도 되는 것 | AI가 절대 건드리면 안 되는 것 |
|---|---|
| 캡션의 네 줄 | 공연자명 · 곡명 · 원곡자 |
| 해시태그 제안 | 출처·근거 칸 (`name_evidence` 등) |
| | 채널명 · 공개일 · 링크 |

오른쪽은 **공식 표기를 옮겨 적는 자리**입니다. 지어낸 값이 들어가면 틀린 정보가 조용히 저장됩니다.

2. **가사를 보내지도, 받지도, 저장하지도 마세요.** 가사는 별도 저작물입니다. 영상 자막에 가사를 넣지 않기로 한 것과 같은 이유입니다. 모델이 가사를 섞어 보내면 그 안은 버리세요.

3. **해시태그를 "조사했다"고 표시하지 마세요.** 무료 등급 API에는 검색 기능이 없고, 애초에 인스타그램 해시태그 성과는 구글 검색에 없는 데이터입니다. "추천"입니다.

4. 기존 캡션 초안(`captionDraft()`)과 **사실 부분(출처 링크·채널 표기)은 그대로** 둡니다.

5. 출처 확인 규칙, 발행 차단, 선곡 v2.0 — 손대지 마세요.

6. **push 금지.**

---

# 12. 테스트 — `test/caption-ai.test.js` (신규)

`fetchImpl` 을 가짜로 주입해 **네트워크를 쓰지 않고** 검사하세요.

1. 키가 없으면 → `{ ok: false, reason: 'no_key' }`, 네트워크 호출이 **일어나지 않는지**
2. 429 응답 → `reason: 'quota'`
3. 정상 응답 → 안 4개, 각 안에 네 칸과 해시태그가 있는지
4. 한 칸이 빈 안은 **버려지는지**
5. 네 안이 다 망가졌으면 → `reason: 'failed'`
6. `POST /api/caption/draft` 가 실패해도 **200 + `ok:false`** 로 오는지
7. 어떤 경우에도 **DB 행 수가 그대로인지**
8. 보내는 맥락에 **가사가 들어가지 않는지** (`ctx` 에 가사 칸이 없음을 단언)
9. 해시태그 합치기 — 사실 태그가 앞, AI 가 뒤, 중복 제거
10. 화면 코드에 **「AI 추천입니다」 안내 문구가 있는지**

**기존 테스트가 전부 통과해야 합니다.** 이번엔 의도된 변경이 없습니다.

---

# 13. 보고

- 바뀐 파일, 테스트 결과
- 실제 키로 한 번 호출해본 결과 (가능하면 안 4개의 첫 줄만)
- 지시서와 다르게 한 것과 그 이유
