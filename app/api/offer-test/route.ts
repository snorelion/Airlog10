import { NextResponse, type NextRequest } from 'next/server'
import { getVerifiers } from '@/lib/app-auth'
import { offerSigner, REFERRAL_OFFERS } from '@/lib/apple-offer'

// ── 추천 보상 시험 (2026-12-22) — TestFlight에서 추천 보상(무료 기간)이 언제 시작되는지 보려고만 쓴다 ──
//
// 실제 회원에게는 닫혀 있다:
//  · OFFER_TEST_ENABLED=1 이 없으면 없는 주소(404)다. 시험이 끝나면 이 값을 지운다.
//  · 애플이 **Sandbox**로 서명한 앱(TestFlight)만 통과한다. 앱스토어 정식판의 서명은 여기서 거절된다.
//  · 서명은 그 시험 계정의 appTransactionId에 묶여 정식 구독에는 쓸 수 없다.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const HEADER = 'x-airlog10-app-transaction'

function answer(body: Record<string, string>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  if (process.env.OFFER_TEST_ENABLED?.trim() !== '1') return answer({ error: 'not_found' }, 404)

  const jws = req.headers.get(HEADER)
  if (!jws) return answer({ error: 'app_transaction_missing' }, 401)

  let appTransactionId: string | undefined
  try {
    appTransactionId = (await getVerifiers().sandbox.verifyAndDecodeAppTransaction(jws)).appTransactionId
  } catch (err) {
    const status = (err as { status?: unknown })?.status
    console.warn('[offer-test] app transaction rejected:', typeof status === 'number' ? `status ${status}` : String(err))
    return answer({ error: 'app_transaction_rejected' }, 401)
  }
  if (!appTransactionId) return answer({ error: 'app_transaction_id_missing' }, 422)

  const body: unknown = await req.json().catch(() => null)
  const productId = (body as { productId?: unknown } | null)?.productId
  if (typeof productId !== 'string' || !Object.prototype.hasOwnProperty.call(REFERRAL_OFFERS, productId)) {
    return answer({ error: 'unknown_product' }, 400)
  }

  const offerId = REFERRAL_OFFERS[productId]
  try {
    const sign = offerSigner()
    if (!sign) return answer({ error: 'signing_key_missing' }, 503)
    return answer({ offerId, jws: sign(productId, offerId, appTransactionId) })
  } catch (err) {
    // 키 모양이 틀렸을 때. 오류 이름만 남긴다 — 키 내용이 기록에 섞이지 않게.
    console.error('[offer-test] signing failed:', err instanceof Error ? err.name : 'unknown')
    return answer({ error: 'signing_failed' }, 500)
  }
}
