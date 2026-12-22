import { NextResponse, type NextRequest } from 'next/server'
import { offerSigner, REFERRAL_OFFERS } from '@/lib/apple-offer'
import { memberId, Referral, Refused } from '@/lib/referral'
import { APP_HEADER, identify, readSubscription } from '@/lib/referral-apple'
import { createAdminClient } from '@/lib/supabase-admin'

// 앱의 추천 화면이 부르는 곳. 규칙은 lib/referral.ts.
//  · 누구인지는 애플이 서명한 앱 거래(헤더)로만 안다. 이름·이메일·기기 번호는 받지 않는다.
//  · 앱이 보내는 말로는 보상이 확정되지 않는다 — 확정은 /api/appstore/notifications 에서만.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const database = () => createAdminClient({ noStore: true })

/// 프로그램이 열려 있나 — 앱이 "Invite friends" 줄을 보일지 정한다. 누가 묻는지는 받지 않는다.
export async function GET() {
  try {
    const [prod, test] = await Promise.all([new Referral(database(), 'prod').settings(), new Referral(database(), 'sandbox').settings()])
    return NextResponse.json({ open: prod.open, testOpen: test.open }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } })
  } catch (err) {
    console.error('[referral]', String(err))
    return answer({ error: 'unavailable' }, 503)
  }
}

export async function POST(req: NextRequest) {
  const who = await identify(req.headers.get(APP_HEADER))
  if (!who) return answer({ error: 'app_rejected' }, 401)
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const me = memberId(who.env, who.appTransactionId)

  try {
    const { period, next } = await readSubscription(who, body.transaction, body.renewal)
    const referral = new Referral(database(), who.env)
    switch (body.action) {
      case 'sync':
        await referral.applyReward(me, period, next)
        break
      case 'create':
        await referral.createLink(me, period, next)
        break
      case 'join':
        await referral.join(me, body.code, who.gotAppAt, period)
        break
      case 'notify': {
        const token = typeof body.token === 'string' && /^[0-9a-f]{64,200}$/i.test(body.token) ? body.token.toLowerCase() : null
        await referral.setNotify(me, body.on === true, token)
        break
      }
      case 'forget':
        await referral.forget(me)
        break
      case 'claim': {
        const sign = offerSigner()
        if (!sign) return answer({ error: 'unavailable' }, 503)
        const productId = await referral.claim(me, period, next)
        const offerId = REFERRAL_OFFERS[productId]
        return answer({ productId, offerId, jws: sign(productId, offerId, who.appTransactionId) })
      }
      default:
        return answer({ error: 'unknown_action' }, 400)
    }
    return answer(await referral.view(me, who.gotAppAt))
  } catch (err) {
    if (err instanceof Refused) return answer({ error: err.code }, err.status)
    console.error(`[referral] ${String(body.action)}:`, err instanceof Error ? `${err.name}: ${err.message}` : 'unknown')
    return answer({ error: 'unavailable' }, 503)
  }
}
