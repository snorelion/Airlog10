import { NextResponse } from 'next/server'
import { toPayload, type AtisRow } from '@/lib/atis'
import { createAdminClient } from '@/lib/supabase-admin'

// 앱의 Weather 화면이 받는 최신 ATIS 목록. 공항을 고르지 않고 통째로 준다 —
// 누가 어느 공항으로 가는지 서버가 알 수 없게 하려는 것이다. 공항을 받는 옵션을 만들지 말 것.
export const dynamic = 'force-dynamic'

const RETRY_AFTER_MS = 1_000

export async function GET() {
  const db = createAdminClient({ noStore: true })
  const read = () => Promise.all([
    db.from('atis_status').select('source,last_ok_at').eq('enabled', true),
    db.from('atis_latest').select('airport,kind,source,code,observed_at,issued_at,body').order('airport').order('kind'),
  ])
  let [status, latest] = await read()
  if (status.error || latest.error) {
    // DB가 순간적으로 거절할 때가 있다 (JWT issued at future, 2026-12-21). 잠깐 뒤 한 번만 더 묻는다
    console.warn(`[atis] list retry: ${(status.error ?? latest.error)?.message}`)
    await new Promise((done) => setTimeout(done, RETRY_AFTER_MS))
    ;[status, latest] = await read()
  }
  if (status.error || latest.error) {
    console.error(`[atis] list: ${(status.error ?? latest.error)?.message}`)
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }

  // 꺼진 곳의 ATIS는 빼고 준다. 앱은 updatedAt이 30분 넘게 지나면 "ATIS is not updating"을 보인다.
  const on = status.data.map((s) => s.source as string)
  const rows = (latest.data as AtisRow[]).filter((r) => on.includes(r.source))
  return NextResponse.json(
    {
      sources: status.data.map((s) => ({ id: s.source, updatedAt: s.last_ok_at })),
      atis: toPayload(rows, Date.now()),
    },
    // 모두에게 같은 답이라 Vercel이 1분 동안 대신 준다. 폰에는 저장하지 않고 매번 묻게 한다.
    { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } }
  )
}
