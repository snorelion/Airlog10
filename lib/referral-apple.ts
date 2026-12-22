// 애플이 서명한 것만 믿는다 — 앱이 보낸 서명과 웹훅에서 필요한 값을 꺼낸다.
import type { SignedDataVerifier } from '@apple/app-store-server-library'
import { getVerifiers } from './app-auth'
import { readNext, readPeriod, type Env, type Next, type Period } from './referral'

export const APP_HEADER = 'x-airlog10-app-transaction'

/// 정식판 서명인지 먼저 보고, 아니면 TestFlight(Sandbox) 서명인지 본다. 둘 다 아니면 null.
export async function verified<T>(check: (v: SignedDataVerifier) => Promise<T>): Promise<{ env: Env; value: T } | null> {
  const { prod, sandbox } = getVerifiers()
  try { return { env: 'prod', value: await check(prod) } } catch { /* 아래에서 다시 본다 */ }
  try { return { env: 'sandbox', value: await check(sandbox) } } catch { return null }
}

export type Caller = { env: Env; appTransactionId: string; gotAppAt?: number }

/// 로그인이 없는 앱이라, 애플이 이 계정·이 앱에 준 번호로 사람을 구분한다.
export async function identify(jws: string | null): Promise<Caller | null> {
  if (!jws) return null
  const app = await verified((v) => v.verifyAndDecodeAppTransaction(jws))
  if (!app?.value.appTransactionId) return null
  return { env: app.env, appTransactionId: app.value.appTransactionId, gotAppAt: app.value.originalPurchaseDate }
}

/// 앱이 함께 보낸 구독 거래와 갱신 정보. 다른 계정·다른 환경의 것이면 없는 것으로 친다.
export async function readSubscription(who: Caller, transaction: unknown, renewal: unknown): Promise<{ period: Period | null; next: Next | null }> {
  const v = getVerifiers()[who.env]
  const mine = (id: string | undefined) => id === undefined || id === who.appTransactionId
  let period: Period | null = null
  let next: Next | null = null
  if (typeof transaction === 'string') {
    const t = await v.verifyAndDecodeTransaction(transaction).catch(() => null)
    if (t && mine(t.appTransactionId)) period = readPeriod(who.env, t)
  }
  if (period && typeof renewal === 'string') {
    const r = await v.verifyAndDecodeRenewalInfo(renewal).catch(() => null)
    if (r && mine(r.appTransactionId)) next = readNext(r)
  }
  return { period, next }
}
