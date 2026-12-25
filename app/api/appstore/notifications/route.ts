import { NextResponse, type NextRequest } from 'next/server'
import { sendPush } from '@/lib/apns'
import { REWARD_MONTHS } from '@/lib/apple-offer'
import { memberId, readNext, readPeriod, Referral } from '@/lib/referral'
import { verified } from '@/lib/referral-apple'
import { getVerifiers } from '@/lib/app-auth'
import { createAdminClient } from '@/lib/supabase-admin'

// ── App Store Server Notifications V2 (웹훅) — 추천 보상이 확정되는 유일한 곳 (2026-12-22) ──
//
//  · App Store Connect → 앱 정보 → App Store 서버 알림의 정식·샌드박스 주소에 이 주소를 넣는다.
//  · 애플 서명이 아니면 401. 서명은 겉봉투와 안의 거래를 각각 확인한다.
//  · 추천과 관계없는 회원의 소식은 읽고 버린다. 아무것도 저장하지 않는다.
//  · 저장에 실패하면 500을 준다 → 애플이 다시 보낸다(정식은 5번). 같은 소식이 여러 번 와도 보상은 한 번이다.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const answer = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status })

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { signedPayload?: unknown } | null
  const signed = body?.signedPayload
  if (typeof signed !== 'string') return answer({ error: 'bad_request' }, 400)

  const note = await verified((v) => v.verifyAndDecodeNotification(signed))
  if (!note) return answer({ error: 'signature_rejected' }, 401)
  const { env, value } = note
  const type = String(value.notificationType ?? '')
  const info = value.data
  if (!info?.signedTransactionInfo) return answer({ ok: true })   // 시험 알림(TEST) 등

  try {
    const v = getVerifiers()[env]
    const transaction = await v.verifyAndDecodeTransaction(info.signedTransactionInfo)
    const renewal = info.signedRenewalInfo ? await v.verifyAndDecodeRenewalInfo(info.signedRenewalInfo) : null
    const period = readPeriod(env, transaction)
    const appTransactionId = transaction.appTransactionId ?? renewal?.appTransactionId
    if (!period || !appTransactionId) return answer({ ok: true })

    const referral = new Referral(createAdminClient({ noStore: true }), env)
    const me = memberId(env, appTransactionId)
    // 이 사람이 누군가의 친구일 수도, 추천인일 수도 있다
    const winner = await referral.friendNews(me, type, period)
    const more = await referral.applyReward(me, period, renewal && readNext(renewal))
    if (winner) await tell(referral, winner, `${REWARD_MONTHS} months free are ready`, 'Thanks for inviting a friend. Tap to get them.')
    // 무료 기간이 시작됐고 보상이 더 남았다 — 끝나기 전에 받아야 요금 없이 이어진다
    if (more) await tell(referral, me, `${REWARD_MONTHS} more months free are ready`, 'Get them before your current free months end.')
    return answer({ ok: true })
  } catch (err) {
    console.error(`[appstore] ${type}:`, err instanceof Error ? `${err.name}: ${err.message}` : 'unknown')
    return answer({ error: 'unavailable' }, 500)
  }
}

/// 추천인에게 "3개월 무료가 준비됐어요". 실패해도 보상은 앱에 그대로 있다.
async function tell(referral: Referral, referrer: string, title: string, body: string) {
  try {
    for (const token of await referral.tokens(referrer)) {
      const result = await sendPush(token, { title, body, link: 'airlog10://invite' })
      if (result === 'gone') await referral.dropToken(token)
    }
  } catch (err) {
    console.warn('[appstore] push:', err instanceof Error ? err.message : 'unknown')
  }
}
