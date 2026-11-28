/**
 * 홈 화면 앱으로 설치되기 위한 최소한의 일꾼입니다. **아무것도 저장하지 않습니다.**
 *
 * A browser will only offer "install" when the page has a service worker with a fetch handler, so
 * one has to exist. It deliberately does nothing else: this program is useless without the PC that
 * runs FFmpeg, so there is nothing worth showing offline — and a cache would quietly serve an old
 * screen after the program on the PC has been changed, which is worse than no cache at all.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// 요청에 손대지 않습니다 — 브라우저가 평소대로 PC 에 직접 물어봅니다.
self.addEventListener('fetch', () => {});
