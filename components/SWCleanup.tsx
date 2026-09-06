'use client'

import { useEffect } from 'react'

// 3.0 웹 축소(2026-09-06) — 웹 로그북은 내려갔다. 예전에 이 사이트를 홈화면에 깔아 둔 폰에는
// 서비스워커와 캐시된 로그북 화면이 남아 있어서, 그대로 두면 오프라인에서 옛 화면이 열린다.
// 여기서 서비스워커를 전부 해제하고 캐시를 비운다. public/sw.js도 같은 일을 하는 킬스위치다.
export default function SWCleanup() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations()
        .then((rs) => Promise.all(rs.map((r) => r.unregister())))
        .catch(() => {})
    }
    if ('caches' in window) {
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {})
    }
  }, [])
  return null
}
