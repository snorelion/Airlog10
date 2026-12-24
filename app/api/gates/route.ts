import { NextResponse } from 'next/server'
import { GATE_AIRPORTS, toGatePayload, type GateSource, type StoredGate } from '@/lib/gates'
import { createAdminClient } from '@/lib/supabase-admin'

// 앱의 위젯·잠금화면 카드가 쓰는 출발 게이트 목록. ATIS와 같은 규칙: 공항도 편명도 받지 않고 통째로 준다 —
// 누가 어느 편을 타는지 서버가 알 수 없게 하려는 것이다. 고르는 옵션을 만들지 말 것.
export const dynamic = 'force-dynamic'

const RETRY_AFTER_MS = 1_000

export async function GET() {
  const db = createAdminClient({ noStore: true })
  const read = () => db.from('gate_feeds').select('source,flights').eq('enabled', true).order('source')
  let feeds = await read()
  if (feeds.error) {
    // DB가 순간적으로 거절할 때가 있다 (ATIS 목록과 같음). 잠깐 뒤 한 번만 더 묻는다
    console.warn(`[gates] list retry: ${feeds.error.message}`)
    await new Promise((done) => setTimeout(done, RETRY_AFTER_MS))
    feeds = await read()
  }
  if (feeds.error) {
    console.error(`[gates] list: ${feeds.error.message}`)
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }

  const now = Date.now()
  return NextResponse.json(
    {
      // 자료가 있는 출발 공항. 앱은 다음 편이 여기서 떠날 때만 목록을 받는다
      airports: feeds.data.flatMap((f) => GATE_AIRPORTS[f.source as GateSource] ?? []),
      gates: feeds.data.flatMap((f) => toGatePayload((f.flights ?? []) as StoredGate[], now)),
    },
    // 모두에게 같은 답이라 Vercel이 1분 동안 대신 준다. 폰에는 저장하지 않고 매번 묻게 한다.
    { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } }
  )
}
