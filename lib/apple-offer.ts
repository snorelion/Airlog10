// ── 애플 프로모션 오퍼 서명 (추천 프로그램, 2026-12-22) ──
//
// 추천 보상 "3개월 무료"는 애플의 프로모션 오퍼로 준다. 앱이 오퍼를 사려면 **우리 서버의 서명(JWS)** 이 있어야 하고,
// 서명 키는 여기(Vercel 환경변수)에만 있다. 앱에는 넣지 않는다.
//
// 환경변수 (App Store Connect → 사용자 및 액세스 → 통합 → 앱 내 구입):
//   APPLE_IAP_KEY_ID    키 ID
//   APPLE_IAP_ISSUER_ID 발급자 ID (같은 화면 위쪽)
//   APPLE_IAP_KEY       내려받은 .p8 파일의 내용 전체

import { PromotionalOfferV2SignatureCreator } from '@apple/app-store-server-library'
import { BUNDLE_ID } from './app-auth'

/// 보상 하나의 길이. 앱은 이 숫자를 서버에서 받아 화면에 쓴다(3.4.2부터).
/// 바꾸려면 App Store Connect에 새 오퍼부터 만들고 아래 식별자도 함께 바꾼다. 줄일 때는 이미 확정된 보상의
/// 길이를 줄마다 적어 두는 일이 먼저다 — 지금은 받는 순간의 길이로 준다.
export const REWARD_MONTHS = 3

/// 추천인은 월간·연간 구독자 모두 — 자기가 쓰는 상품의 3개월 무료를 받는다 (2026-12-26 라이언님, 처음엔 1개월).
/// 상품마다 오퍼가 따로 있어야 한다: 월간 회원이 연간 오퍼를 받으면 연간으로 바뀌어 버린다.
/// App Store Connect에 만든 프로모션 오퍼 식별자와 글자까지 같아야 한다.
export const REFERRAL_OFFERS: Record<string, string> = {
  'com.airlog10.app.monthly': 'referral_3m_monthly',
  'com.airlog10.app.yearly': 'referral_3m_yearly',
}
/// 예전에 준 오퍼까지 — 이미 예약했거나 쓰고 있는 1개월도 추천 보상으로 알아봐야 한다.
export const ALL_REFERRAL_OFFERS = [...Object.values(REFERRAL_OFFERS), 'referral_1m_monthly', 'referral_1m_yearly']

/// Vercel 칸에 붙여넣을 때 줄바꿈이 사라지거나 \n 글자로 바뀌어도 읽히게 다시 만든다.
export function toPem(raw: string): string {
  const body = raw
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/["'\s]/g, '')
  const lines = body.match(/.{1,64}/g) ?? []
  return `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----\n`
}

export type OfferSigner = (productId: string, offerId: string, appTransactionId: string) => string

/// 키가 아직 없으면 null.
export function offerSigner(env: Record<string, string | undefined> = process.env): OfferSigner | null {
  const keyId = env.APPLE_IAP_KEY_ID?.trim()
  const issuerId = env.APPLE_IAP_ISSUER_ID?.trim()
  const key = env.APPLE_IAP_KEY
  if (!keyId || !issuerId || !key?.trim()) return null
  const creator = new PromotionalOfferV2SignatureCreator(toPem(key), keyId, issuerId, BUNDLE_ID)
  // appTransactionId에 묶는다 — 그 애플 계정이 아니면 이 서명을 쓸 수 없다.
  return (productId, offerId, appTransactionId) => creator.createSignature(productId, offerId, appTransactionId)
}
