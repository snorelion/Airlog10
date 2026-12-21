import { createClient } from '@supabase/supabase-js'

// 서버 전용 — RLS를 우회하는 service role 클라이언트 (공항 시딩 등 관리 작업에만 사용)
// noStore: Next가 조회 결과를 얼려 두지 못하게 한다 (자주 바뀌는 표를 읽을 때 — ATIS)
export function createAdminClient(opts?: { noStore?: boolean }) {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false },
      ...(opts?.noStore && {
        global: { fetch: (url: RequestInfo | URL, init?: RequestInit) => fetch(url, { ...init, cache: 'no-store' }) },
      }),
    }
  )
}
