# 작업기록 — 지나간 지시서 보관함

이 폴더의 문서는 **그때그때 운영자가 준 작업 지시서**입니다. 이미 끝난 일의 기록이지,
지금 프로그램이 어떻게 동작하는지에 대한 설명이 아닙니다.

> **기준은 언제나 지금 동작하는 코드입니다.**
> 이 폴더의 문서와 코드가 다르면 **코드가 맞습니다.** 문서를 근거로 코드를 되돌리지 마세요.
> 지금의 설명은 `README.md`, 이어서 개발할 때의 원칙은 `docs/HANDOFF.md` 에 있습니다.

실제로 어긋난 예가 있습니다. `TASK-9-FAN-ACCOUNT.md` 는 「주소 없이도 저장되게 하라」고 적었고,
그것을 받아 고쳐 쓴 사본은 반대로 「주소는 계속 필수」라고 적었습니다. 지금 구현은 **주소 없이도
등록됩니다** — `source_videos.official_url` 은 스키마상 `NOT NULL` 이지만 빈 값으로 저장되고,
`test/url-entry` 의 「a video registered with no link saves, with official_url left empty」 가
그 동작을 지키고 있습니다. 어긋난 사본은 2026-11-28 에 지웠습니다.

| 문서 | 무엇을 시킨 것인가 |
|---|---|
| `UI-KO-TASK.md` | 화면 한글화 |
| `PERSONAL-TEST-MODE.md` | 개인 확인용 모드(권리 3종 건너뛰기) |
| `NEXT-TASKS.md` | 1~3순위 — 내보내기 폴더, 입력 규칙, 선곡 기준 v2.0 |
| `TASK-4-VIDEO-LAYOUT.md` | 4순위 — 영상 크기와 모양 |
| `TASK-5-UI-REBUILD.md` | 5순위 — 화면 다시 짜기 |
| `FIX-5-1-mini-express.md` `FIX-5-3-already-done.md` `FIX-5-4-video-picker.md` | 5순위 중 발견된 문제들 |
| `TASK-6-CLEANUP.md` | 6순위 — 자막 정리와 README |
| `TASK-7-SUBMIT-BUG.md` `TASK-7-ADDENDUM.md` | 7순위 — 저장이 막히는 문제 |
| `TASK-8-PURPOSE-FIX.md` | 8순위 — 프로그램의 목적 바로잡기 |
| `TASK-9-FAN-ACCOUNT.md` | 9순위 — 팬 계정 운영 도구로 전환 |
