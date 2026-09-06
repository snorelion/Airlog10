// AirLog10 서비스워커 — 3.0 웹 축소(2026-09-06) 이후의 **킬스위치**.
// 웹 로그북·오프라인 캐시는 내려갔다(앱은 iPhone·iPad 전용, 계정 없음). 예전 워커(v6)를 단 폰이
// 이 파일을 갱신으로 받으면: 설치 즉시 활성화 → 캐시 전부 삭제 → 스스로 해제 → 열린 창은 새로고침.
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    } catch {}
    try { await self.registration.unregister() } catch {}
    try {
      const clients = await self.clients.matchAll({ type: 'window' })
      clients.forEach((c) => c.navigate(c.url))
    } catch {}
  })())
})
