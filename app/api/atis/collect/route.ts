import { NextRequest, NextResponse } from 'next/server'
import { planChanges, type AtisRow } from '@/lib/atis'
import { faaConfig, receiveFaa } from '@/lib/atis-faa'
import { createAdminClient } from '@/lib/supabase-admin'

// 5분마다 Vercel Cron이 부른다 (vercel.json). FAA에 65초 연결해 최신 ATIS를 표에 채운다.
// 켜고 끄기: atis_status.enabled. FAA가 로그인을 거절하면 paused_reason을 적고 멈춘다 —
// 비밀번호를 고친 뒤 paused_reason을 비워야 다시 시작한다.
// 도는 곳은 vercel.json의 functions.regions (미국 동부). preferredRegion은 Vercel이 무시한다.
export const dynamic = 'force-dynamic'
export const maxDuration = 90

const SOURCE = 'us'
const RECEIVE_BY_MS = 80_000 // 남은 10초는 표에 적는 시간
const LOCK_MS = 100_000 // maxDuration보다 길게. 죽어도 다음 5분 차례에는 풀려 있다

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const cfg = faaConfig()
  if (!cfg) return fail('FAA settings missing')

  const db = createAdminClient({ noStore: true })
  const started = Date.now()

  // 한 문장으로 '켜져 있고, 멈추지 않았고, 아무도 안 돌고 있으면' 내 차례로 만든다
  const lock = await db
    .from('atis_status')
    .update({ running_until: iso(started + LOCK_MS), last_run_at: iso(started) })
    .eq('source', SOURCE)
    .eq('enabled', true)
    .is('paused_reason', null)
    .lt('running_until', iso(started))
    .select('source')
  if (lock.error) return fail(`lock: ${lock.error.message}`)
  if (!lock.data.length) return NextResponse.json({ skipped: 'off, paused or already running' })

  const got = await receiveFaa(cfg, started + RECEIVE_BY_MS)
  const received = Date.now()

  let dbError: string | null = null
  let counts = { airports: 0, updated: 0, removed: 0, badTime: 0, unavailable: [] as string[] }
  if (got.datis.length) {
    const now = await db
      .from('atis_latest')
      .select('airport,kind,source,code,observed_at,issued_at,body')
      .eq('source', SOURCE)
    if (now.error) dbError = `read: ${now.error.message}`
    else {
      const plan = planChanges(SOURCE, now.data as AtisRow[], got.datis, received)
      counts = {
        airports: plan.airports,
        updated: plan.upserts.length,
        removed: plan.deletes.length,
        badTime: plan.badTime,
        unavailable: plan.unavailable,
      }
      if (plan.upserts.length) {
        const r = await db
          .from('atis_latest')
          .upsert(plan.upserts.map((x) => ({ ...x, updated_at: iso(received) })), { onConflict: 'airport,kind' })
        if (r.error) dbError = `write: ${r.error.message}`
      }
      for (const kind of ['C', 'D', 'A']) {
        const gone = plan.deletes.filter((x) => x.kind === kind).map((x) => x.airport)
        if (dbError || !gone.length) continue
        const r = await db.from('atis_latest').delete().eq('source', SOURCE).eq('kind', kind).in('airport', gone)
        if (r.error) dbError = `delete: ${r.error.message}`
      }
    }
  }

  const error = dbError || got.error || (got.datis.length ? null : 'nothing received')
  const status = await db
    .from('atis_status')
    .update({
      running_until: iso(Date.now()),
      last_error: error,
      ...(got.datis.length && !dbError ? { last_ok_at: iso(received) } : {}),
      ...(got.loginRefused ? { paused_reason: 'FAA refused the login' } : {}),
    })
    .eq('source', SOURCE)

  const report = {
    region: process.env.VERCEL_REGION ?? null,
    seconds: Math.round((Date.now() - started) / 1000),
    messages: got.messages,
    unreadable: got.unreadable,
    ...counts,
    error: error ?? (status.error ? `status: ${status.error.message}` : null),
    paused: got.loginRefused,
  }
  const line = `[atis] ${JSON.stringify(report)}`
  if (report.error) console.error(line)
  else console.log(line)
  return NextResponse.json(report, { status: report.error ? 502 : 200 })
}

const iso = (t: number) => new Date(t).toISOString()

function fail(error: string) {
  console.error(`[atis] ${error}`)
  return NextResponse.json({ error }, { status: 500 })
}
