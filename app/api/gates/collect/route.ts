import { NextRequest, NextResponse } from 'next/server'
import {
  GATE_SOURCES, isDue, mergeGates, readGates, readTaiwan, toGatePayload, type GateSource, type StoredGate,
} from '@/lib/gates'
import { createAdminClient } from '@/lib/supabase-admin'

// 10분마다 Vercel Cron이 부른다 (vercel.json). 공항의 출발편 목록을 받아 gate_feeds 에 채운다.
// 켜고 끄기: gate_feeds.enabled. 한 곳이 실패하거나 열쇠가 없어도 다른 곳은 그대로 받는다. 대만(tdx)만 30분마다.
// 열쇠(DATA_GO_KR_KEY · TDX_CLIENT_ID · TDX_CLIENT_SECRET)는 Vercel에만 둔다. 앱에도 로그에도 남기지 않는다.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const ANSWER_WITHIN_MS = 10_000
const READ_WITHIN_MS = 45_000 // 남은 시간은 표에 적는 데 쓴다

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const korea = process.env.DATA_GO_KR_KEY?.trim()
  const tdxId = process.env.TDX_CLIENT_ID?.trim()
  const tdxSecret = process.env.TDX_CLIENT_SECRET?.trim()

  const db = createAdminClient({ noStore: true })
  const feeds = await db.from('gate_feeds').select('source,flights,last_ok_at').eq('enabled', true)
  if (feeds.error) {
    console.error(`[gates] read: ${feeds.error.message}`)
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }

  const stopAt = Date.now() + READ_WITHIN_MS
  const get = async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const left = Math.min(ANSWER_WITHIN_MS, stopAt - Date.now())
    if (left <= 0) throw new DOMException('', 'TimeoutError')
    const r = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(left) })
    return { status: r.status, body: await r.text() }
  }

  const read = (source: GateSource, now: number) => {
    if (source === 'tdx') return tdxId && tdxSecret ? readTaiwan(tdxId, tdxSecret, get, now) : null
    return korea ? readGates(source, korea, get, now) : null
  }

  const on = feeds.data.filter(
    (f) => GATE_SOURCES.includes(f.source as GateSource) && isDue(f.source as GateSource, f.last_ok_at, Date.now())
  )
  const reports = await Promise.all(on.map(async (f) => {
    const now = Date.now()
    const got = await read(f.source as GateSource, now)
    if (!got) return { source: f.source, error: null, skipped: 'no key' }
    const flights = got.rows.length ? mergeGates((f.flights ?? []) as StoredGate[], got.rows, now) : null
    const saved = await db
      .from('gate_feeds')
      .update({
        last_error: got.error,
        ...(flights ? { flights } : {}),
        ...(got.error ? {} : { last_ok_at: new Date(now).toISOString() }),
      })
      .eq('source', f.source)
    const error = got.error ?? (saved.error ? `write: ${saved.error.message}` : null)
    const report = {
      source: f.source,
      seconds: Math.round((Date.now() - now) / 1000),
      calls: got.calls,
      total: got.total,
      flights: got.rows.length,
      withGate: got.rows.filter((r) => r.gate).length,
      airports: Array.from(new Set(got.rows.map((r) => r.airport))).sort().join(' '),
      changed: flights?.filter((x) => x.was).length ?? 0,
      orange: flights ? toGatePayload(flights, now).filter((x) => x.was).length : 0, // 앱에 '바뀜'으로 나가는 편
      dropped: got.dropped,
      fields: got.fields.join(' '),
      error,
    }
    const line = `[gates] ${JSON.stringify(report)}`
    if (error) console.error(line)
    else console.log(line)
    return report
  }))
  return NextResponse.json({ reports }, { status: reports.some((r) => r.error) ? 502 : 200 })
}
