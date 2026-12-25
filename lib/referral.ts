// ── 추천 프로그램 규칙 (2026-12-22 라이언님 확정, 12-26 보상 3개월·한도 없음) ──
//
//  · 친구: 연간 구독을 3개월 무료로 시작한다 (App Store 코드).
//  · 추천인: 월간·연간 구독자. 친구가 **연간 요금을 처음 결제하면** 3개월 무료 하나. 몇 명이든 한도 없음.
//  · 친구가 월간으로 결제하면 추천인에게는 계속 "Waiting"이다. 등록 후 12개월 안에 연간으로 바꿔 결제하면 인정.
//  · 확정은 애플이 서명해 보낸 알림(웹훅)으로만 한다. 앱이 하는 말로는 확정되지 않는다.
//  · 보상은 한 번에 하나만 예약한다 — 애플의 예약 칸이 하나뿐이라 두 번째가 첫 번째를 지운다 (12-22 시험).
//  · 예약이 풀리면(요금제 변경·해지) 보상은 "받을 수 있음"으로 돌아간다. 잃어버리지 않는다.
//
// 상태: waiting → confirmed → scheduled → used, 그리고 canceled.
// 모든 변경은 "지금 상태가 이것일 때만" 바꾼다 → 같은 알림이 여러 번 와도 결과는 한 번이다.

import { createHash, randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  JWSRenewalInfoDecodedPayload as RenewalPayload,
  JWSTransactionDecodedPayload as TransactionPayload,
} from '@apple/app-store-server-library'
import { ALL_REFERRAL_OFFERS, REFERRAL_OFFERS, REWARD_MONTHS } from './apple-offer'

export type Env = 'prod' | 'sandbox'
export const YEARLY = 'com.airlog10.app.yearly'
export const JOIN_DAYS = 14
export const SITE = 'https://airlog10.vercel.app'

const DAY = 86_400_000
/// 폰·애플·서버 시계가 조금씩 다를 수 있다
const SKEW = 5 * 60_000

// ── ID ──
// 헷갈리는 0·O·1·I·L과, 낱말이 만들어지지 않게 모음 A·E·U를 뺐다.
const LETTERS = '23456789BCDFGHJKMNPQRSTVWXYZ'
export const newCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
export function cleanCode(raw: unknown): string | null {
  const v = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
  return v.length === 6 && Array.from(v).every((c) => LETTERS.includes(c)) ? v : null
}

const hash = (s: string) => createHash('sha256').update(`airlog10-referral:${s}`).digest('hex')
export const memberId = (env: Env, appTransactionId: string) => hash(`${env}:app:${appTransactionId}`)
const transactionKey = (env: Env, id: string) => hash(`${env}:tx:${id}`)

function monthsLater(iso: string | number, months: number): number {
  const d = new Date(iso)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.getTime()
}
const iso = (ms: number) => new Date(ms).toISOString()
/// DB는 날짜를 +00:00 꼴로 준다. 앱에는 늘 같은 꼴(…Z)로 보낸다.
const sameShape = (v: string | null | undefined) => (v ? iso(Date.parse(v)) : null)

// ── 애플 서명에서 필요한 것만 ──

/// 구독 기간 하나 (거래)
export type Period = {
  key: string
  productId: string
  price: number        // 1/1000 단위. 0 = 무료
  from: number
  until: number
  ours: boolean        // 우리 추천 보상으로 시작된 기간
  valid: boolean       // 환불·가족 공유가 아닌 본인의 구독
}
/// 다음 갱신
export type Next = {
  productId: string | null
  ours: boolean        // 다음 갱신에 추천 보상(무료)이 예약돼 있다
  startsAt: number | null
  autoRenew: boolean
  retrying: boolean    // 결제 재시도 중
  graceUntil: number
  signedAt: number
}

const isOurs = (type: unknown, id: unknown) =>
  Number(type) === 2 && typeof id === 'string' && ALL_REFERRAL_OFFERS.includes(id)

export function readPeriod(env: Env, t: TransactionPayload): Period | null {
  if (!t.transactionId || !t.productId || !(t.productId in REFERRAL_OFFERS) || !t.purchaseDate || !t.expiresDate) return null
  return {
    key: transactionKey(env, t.transactionId),
    productId: t.productId,
    // 금액을 모르면 결제로도 무료로도 치지 않는다
    price: typeof t.price === 'number' ? t.price : NaN,
    from: t.purchaseDate,
    until: t.expiresDate,
    ours: isOurs(t.offerType, t.offerIdentifier),
    valid: !t.revocationDate && t.inAppOwnershipType !== 'FAMILY_SHARED',
  }
}

export function readNext(r: RenewalPayload): Next {
  return {
    productId: r.autoRenewProductId ?? null,
    ours: isOurs(r.offerType, r.offerIdentifier) && !r.renewalPrice,
    startsAt: r.renewalDate ?? null,
    autoRenew: Number(r.autoRenewStatus) === 1,
    retrying: r.isInBillingRetryPeriod === true,
    graceUntil: r.gracePeriodExpiresDate ?? 0,
    signedAt: r.signedDate ?? 0,
  }
}

const isActive = (p: Period | null, n: Next | null, now: number) =>
  !!p && p.valid && (p.until > now || (n?.graceUntil ?? 0) > now)

// ── DB ──

type Status = 'waiting' | 'confirmed' | 'scheduled' | 'used' | 'canceled'
type Row = {
  id: number; env: Env; referrer: string; friend: string | null; no: number; status: Status
  registered_at: string; free_until: string | null; confirmed_at: string | null; paid_key: string | null
  signed_at: string | null; scheduled_at: string | null; starts_at: string | null
  reward_key: string | null; used_from: string | null; used_until: string | null
  cancel_reason: 'ended' | 'refunded' | 'limit' | 'deleted' | null
}
type Answer<T> = { data: T; error: { code?: string; message: string } | null }
const DUPLICATE = '23505'

/// DB가 순간적으로 거절할 때가 있어(JWT issued at future) 한 번만 더 묻는다. 겹침(23505)은 답이므로 그대로 준다.
async function ask<T>(query: () => PromiseLike<Answer<T>>): Promise<Answer<T>> {
  const first = await query()
  if (!first.error || first.error.code === DUPLICATE) return first
  console.warn(`[referral] retry: ${first.error.message}`)
  await new Promise((done) => setTimeout(done, 1_000))
  return query()
}
async function must<T>(query: () => PromiseLike<Answer<T>>): Promise<T> {
  const { data, error } = await ask(query)
  if (error) throw new Error(`referral db: ${error.message}`)
  return data
}

/// 규칙에 어긋난 부탁. 앱은 code를 보고 안내 문구를 고른다.
export class Refused extends Error {
  code: string
  status: number
  constructor(code: string, status = 409) {
    super(code)
    this.code = code
    this.status = status
  }
}

export class Referral {
  private db: SupabaseClient
  private env: Env
  private now: number
  constructor(db: SupabaseClient, env: Env, now: number = Date.now()) {
    this.db = db
    this.env = env
    this.now = now
  }

  // ── 스위치 ──
  async settings(): Promise<{ open: boolean; friendCode: string | null }> {
    const s = await must<{ enabled: boolean; sandbox_enabled: boolean; friend_code: string | null } | null>(() =>
      this.db.from('referral_settings').select('enabled,sandbox_enabled,friend_code').eq('id', 1).maybeSingle())
    return { open: !!(this.env === 'prod' ? s?.enabled : s?.sandbox_enabled), friendCode: s?.friend_code?.trim() || null }
  }

  private async rows(column: 'referrer' | 'friend' | 'paid_key', value: string): Promise<Row[]> {
    return (await must<Row[] | null>(() =>
      this.db.from('referrals').select('*').eq('env', this.env).eq(column, value).order('no', { ascending: false }))) ?? []
  }
  /// 지금 상태가 row와 같을 때만 바꾼다. 바뀌었으면 true.
  private async move(row: Row, change: Partial<Row>): Promise<boolean> {
    const { data, error } = await ask<{ id: number }[] | null>(() =>
      this.db.from('referrals').update(change).eq('id', row.id).eq('status', row.status).select('id'))
    if (error?.code === DUPLICATE) return false
    if (error) throw new Error(`referral db: ${error.message}`)
    if (!data?.length) return false
    Object.assign(row, change)
    return true
  }
  private member(id: string) {
    return must<{ code: string; notify: boolean } | null>(() =>
      this.db.from('referral_members').select('code,notify').eq('env', this.env).eq('id', id).maybeSingle())
  }

  // ── 추천인 ──

  async createLink(me: string, period: Period | null, next: Next | null) {
    if (await this.member(me)) return
    if (!(await this.settings()).open) throw new Refused('closed')
    if (!isActive(period, next, this.now)) throw new Refused('not_subscribed')
    for (let i = 0; i < 5; i++) {
      const { error } = await ask(() => this.db.from('referral_members').insert({ env: this.env, id: me, code: newCode() }))
      if (!error) return
      if (error.code !== DUPLICATE) throw new Error(`referral db: ${error.message}`)
      if (await this.member(me)) return   // 두 기기에서 동시에 눌렀다
    }
    throw new Error('referral: no free code')
  }

  /// 보상이 예약됐는지·시작됐는지·풀렸는지를 애플 서명으로 맞춘다. 앱이 물을 때와 웹훅이 올 때 모두 여기로 온다.
  /// 방금 무료 기간이 시작됐고 받을 보상이 더 있으면 true → 웹훅이 "다음 것도 받으세요"를 알린다.
  /// 받지 않고 이 기간이 끝나면 원래 요금이 나가기 때문이다.
  async applyReward(me: string, period: Period | null, next: Next | null): Promise<boolean> {
    let more = false
    const rows = await this.rows('referrer', me)
    const scheduled = () => rows.find((r) => r.status === 'scheduled')
    /// 서명을 내준 보상 가운데 가장 나중 것
    const signed = () => rows.filter((r) => r.status === 'confirmed' && r.signed_at)
      .sort((a, b) => Date.parse(b.signed_at!) - Date.parse(a.signed_at!))[0]

    // 1) 무료 기간이 시작됐다 → used
    if (period?.ours && period.valid && !rows.some((r) => r.reward_key === period.key)) {
      const row = scheduled() ?? signed()
      if (row && period.from >= Date.parse(row.signed_at ?? row.scheduled_at!) - SKEW) {
        const started = await this.move(row, { status: 'used', reward_key: period.key, used_from: iso(period.from), used_until: iso(period.until) })
        more = !!started && !next?.ours && rows.some((r) => r !== row && r.status === 'confirmed')
      }
    }
    if (!next) return more

    // 2) 다음 갱신에 예약돼 있다 → scheduled
    const booked = scheduled()
    if (next.ours) {
      const startsAt = next.startsAt ?? period?.until ?? null
      if (booked) {
        if (startsAt && Date.parse(booked.starts_at ?? '') !== startsAt) await this.move(booked, { starts_at: iso(startsAt) })
        return more
      }
      const row = signed()
      if (row && next.signedAt >= Date.parse(row.signed_at!) - SKEW) {
        await this.move(row, { status: 'scheduled', scheduled_at: iso(this.now), starts_at: startsAt ? iso(startsAt) : null })
      }
      return more
    }

    // 3) 예약이 사라졌다 → 다시 받을 수 있게. 갱신이 처리되는 중이거나 결제 재시도 중이면 기다린다.
    if (booked && period && next.signedAt > Date.parse(booked.scheduled_at!)) {
      const ended = period.until <= this.now && !next.autoRenew && !next.retrying
      if (period.until > this.now || ended) {
        await this.move(booked, { status: 'confirmed', signed_at: null, scheduled_at: null, starts_at: null })
      }
    }
    return more
  }

  /// "3개월 무료 받기" — 서명해도 되는지 보고 어떤 상품인지 돌려준다.
  async claim(me: string, period: Period | null, next: Next | null): Promise<string> {
    if (!period || !period.valid) throw new Refused('not_subscribed')
    await this.applyReward(me, period, next)
    const rows = await this.rows('referrer', me)
    // 애플에 이미 예약이 있으면 우리 기록과 상관없이 막는다 — 서명하면 그 예약이 지워진다
    if (next?.ours || rows.some((r) => r.status === 'scheduled')) throw new Refused('scheduled')
    const row = rows.filter((r) => r.status === 'confirmed').pop()   // 가장 먼저 온 친구부터
    if (!row || !(await this.move(row, { signed_at: iso(this.now) }))) throw new Refused('no_reward')
    // 회원이 다음에 낼 상품으로 준다. 다른 상품의 오퍼를 주면 요금제가 바뀌어 버린다.
    return next?.productId && next.productId in REFERRAL_OFFERS ? next.productId : period.productId
  }

  async setNotify(me: string, on: boolean, token: string | null) {
    await must(() => this.db.from('referral_members').update({ notify: on }).eq('env', this.env).eq('id', me))
    if (token && !on) await must(() => this.db.from('referral_tokens').delete().eq('token', token))
    if (token && on && (await this.member(me))) {
      await must(() => this.db.from('referral_tokens').upsert({ token, env: this.env, member: me, updated_at: iso(this.now) }))
    }
  }

  /// 내 추천 기록 지우기. 내 링크·친구 목록·받지 않은 보상이 사라진다.
  /// 내가 친구로 등록된 줄은 추천인의 보상이 걸려 있어, 내 표시만 지운다.
  async forget(me: string) {
    for (const row of await this.rows('friend', me)) {
      await this.move(row, { friend: null, free_until: null, ...(row.status === 'waiting' && { status: 'canceled', cancel_reason: 'deleted' }) })
    }
    await must(() => this.db.from('referral_members').delete().eq('env', this.env).eq('id', me))
  }

  // ── 친구 ──

  async join(me: string, rawCode: unknown, gotAppAt: number | undefined, period: Period | null) {
    if (!(await this.settings()).open) throw new Refused('closed')
    const code = cleanCode(rawCode)
    const owner = code && await must<{ id: string } | null>(() =>
      this.db.from('referral_members').select('id').eq('env', this.env).eq('code', code).maybeSingle())
    if (!owner) throw new Refused('unknown_id', 404)
    if (owner.id === me) throw new Refused('own_id')
    if ((await this.rows('friend', me)).length) throw new Refused('already')
    if (!this.canJoin(gotAppAt)) throw new Refused('too_late')
    if (period && !(period.price === 0)) throw new Refused('paid')

    for (let i = 0; i < 5; i++) {
      const last = await this.rows('referrer', owner.id)
      const { error } = await ask(() => this.db.from('referrals').insert({
        env: this.env, referrer: owner.id, friend: me, no: (last[0]?.no ?? 0) + 1, registered_at: iso(this.now),
        free_until: period?.valid && period.productId === YEARLY && period.until > this.now ? iso(period.until) : null,
      }))
      if (!error) return
      if (error.code !== DUPLICATE) throw new Error(`referral db: ${error.message}`)
      if ((await this.rows('friend', me)).length) throw new Refused('already')
      // 같은 순간에 다른 친구가 같은 번호를 받았다 → 다음 번호로
    }
    throw new Error('referral: no free number')
  }

  /// 앱을 받은 지 14일 이내. TestFlight에서는 애플이 늘 2013년을 주므로 보지 않는다.
  canJoin(gotAppAt: number | undefined): boolean {
    return this.env === 'sandbox' || (!!gotAppAt && this.now - gotAppAt <= JOIN_DAYS * DAY)
  }

  /// 친구의 구독 소식 (웹훅만). 새로 확정됐으면 알림을 보낼 추천인을 돌려준다.
  async friendNews(me: string, type: string, p: Period): Promise<string | null> {
    if (type === 'REFUND' || type === 'REVOKE' || type === 'REFUND_REVERSED') {
      const back = type === 'REFUND_REVERSED'
      for (const row of await this.rows('paid_key', p.key)) {
        // 이미 예약했거나 쓴 보상은 빼앗지 않는다
        if (!back && row.status === 'confirmed') await this.move(row, { status: 'canceled', cancel_reason: 'refunded' })
        if (back && row.status === 'canceled' && row.cancel_reason === 'refunded') await this.move(row, { status: 'confirmed', cancel_reason: null })
      }
      return null
    }
    const row = (await this.rows('friend', me))[0]
    const open = row && (row.status === 'waiting' || (row.status === 'canceled' && row.cancel_reason === 'ended'))
    if (!open || !p.valid || p.productId !== YEARLY) return null   // 월간 결제는 추천인에게 알리지 않는다
    if (p.from > monthsLater(row.registered_at, 12)) return null

    if (type === 'EXPIRED' || type === 'GRACE_PERIOD_EXPIRED') {
      if (row.status === 'waiting') await this.move(row, { status: 'canceled', cancel_reason: 'ended', free_until: null })
      return null
    }
    if (p.price === 0) {
      if (p.until > this.now) await this.move(row, { status: 'waiting', cancel_reason: null, free_until: iso(p.until) })
      return null
    }
    // 여기부터 연간 첫 결제. 등록하기 전의 결제는 세지 않는다.
    if (!(p.price > 0) || p.from < Date.parse(row.registered_at)) return null
    const won = await this.move(row, { paid_key: p.key, free_until: null, status: 'confirmed', cancel_reason: null, confirmed_at: iso(this.now) })
    return won ? row.referrer : null
  }

  /// 알림을 켠 추천인의 폰 주소
  async tokens(me: string): Promise<string[]> {
    if (!(await this.member(me))?.notify) return []
    const list = await must<{ token: string }[] | null>(() =>
      this.db.from('referral_tokens').select('token').eq('env', this.env).eq('member', me))
    return (list ?? []).map((t) => t.token)
  }
  async dropToken(token: string) {
    await must(() => this.db.from('referral_tokens').delete().eq('token', token))
  }

  // ── 앱에 보여 줄 것 ── 친구의 이름·결제·월간 여부는 싣지 않는다.

  async view(me: string, gotAppAt: number | undefined) {
    const [{ open, friendCode }, member, rows, joined] = await Promise.all([
      this.settings(), this.member(me), this.rows('referrer', me), this.rows('friend', me),
    ])
    const since = monthsLater(this.now, -12)
    const recent = rows.filter((r) => ['confirmed', 'scheduled', 'used'].includes(r.status) && Date.parse(r.confirmed_at ?? '') > since).length
    const current = rows.find((r) => r.status === 'used' && Date.parse(r.used_until ?? '') > this.now)
    return {
      open,
      link: member && { code: member.code, url: `${SITE}/r/${member.code}`, notify: member.notify },
      rewardMonths: REWARD_MONTHS,
      // 3.3~3.4.1 앱은 이 둘이 없으면 답을 못 읽는다. "3 of 12 in the last 12 months"로 보인다 — 한도는 이제 없으므로 넘지 않게만 준다.
      limit: Math.max(12, recent),
      rewards: recent,
      ready: rows.filter((r) => r.status === 'confirmed').length,
      scheduledFor: sameShape(rows.find((r) => r.status === 'scheduled')?.starts_at),
      scheduled: rows.some((r) => r.status === 'scheduled'),
      freeUntil: sameShape(current?.used_until),
      friends: rows.map((r) => this.friendView(r)),
      joined: joined.length > 0,
      canJoin: open && !joined.length && this.canJoin(gotAppAt),
      // 초대 페이지에 있는 것과 같은 공개 코드. TestFlight에는 주지 않는다 — 누르면 진짜 App Store 구독이 시작된다.
      friendCode: open && joined.length && this.env === 'prod' ? friendCode : null,
    }
  }

  private friendView(r: Row) {
    // 12개월이 지나도 연간 결제가 없으면 끝난 것으로 보인다
    const over = r.status === 'waiting' && monthsLater(r.registered_at, 12) < this.now
    const status: Status = over ? 'canceled' : r.status
    const date = status === 'waiting' ? r.free_until : status === 'scheduled' ? r.starts_at : status === 'used' ? r.used_from : null
    return { no: r.no, status, date: sameShape(date), limit: r.cancel_reason === 'limit' }
  }
}
