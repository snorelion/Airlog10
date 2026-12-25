// 추천 프로그램 시험.  node_modules가 있는 사본에서: ~/.local/node/bin/node scripts/test_referral.mjs
// 실제 라우트(/api/referral · /api/appstore/notifications)를 그대로 부른다. 가짜는 둘뿐이다:
//  · 애플 서명 확인 → 시험용 글(JSON)을 그대로 읽는다
//  · Supabase → 메모리 표. 012_referral.sql의 겹침 금지·자기 추천 금지·함께 지우기 규칙을 똑같이 지킨다
import assert from 'node:assert/strict'
import http2 from 'node:http2'
import { generateKeyPairSync } from 'node:crypto'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
registerHooks({
  resolve(spec, ctx, next) {
    if (/^next\/\w+$/.test(spec)) return next(spec + '.js', ctx)
    const base = spec.startsWith('@/') ? path.join(root, spec.slice(2))
      : spec.startsWith('./') && ctx.parentURL?.startsWith(pathToFileURL(root + '/lib').href) ? path.join(root, 'lib', spec.slice(2)) : null
    if (base && existsSync(base + '.ts')) return next(pathToFileURL(base + '.ts').href, ctx)
    return next(spec, ctx)
  },
})
const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' })
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k',
  APPLE_IAP_KEY_ID: 'K', APPLE_IAP_ISSUER_ID: 'I', APPLE_IAP_KEY: pem,
})

// ── 메모리 표 ──
let T, seq, failNext = 0
const reset = () => {
  T = { referral_settings: [{ id: 1, enabled: true, sandbox_enabled: true, friend_code: 'CREW3M' }], referral_members: [], referral_tokens: [], referrals: [] }
  seq = 0
}
const UNIQUE = {
  referral_settings: [['id']], referral_members: [['env', 'id'], ['code']], referral_tokens: [['token']],
  referrals: [['id'], ['env', 'friend'], ['env', 'referrer', 'no'], ['env', 'paid_key'], ['env', 'reward_key']],
}
const DEFAULTS = {
  referral_members: () => ({ notify: false }), referral_tokens: () => ({}),
  referrals: () => ({ id: ++seq, status: 'waiting', friend: null, free_until: null, confirmed_at: null, paid_key: null, signed_at: null, scheduled_at: null, starts_at: null, reward_key: null, used_from: null, used_until: null, cancel_reason: null }),
}
const violates = (table, row) => {
  const others = T[table].filter((r) => r !== row)
  if (UNIQUE[table].some((cols) => cols.every((c) => row[c] != null) && others.some((o) => cols.every((c) => o[c] === row[c])))) return '23505'
  if (table === 'referrals') {
    if (row.status === 'scheduled' && others.some((o) => o.status === 'scheduled' && o.env === row.env && o.referrer === row.referrer)) return '23505'
    if (row.friend && row.friend === row.referrer) return '23514'
    if (!T.referral_members.some((m) => m.env === row.env && m.id === row.referrer)) return '23503'
  }
  return null
}
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input)), table = url.pathname.split('/').pop(), method = init.method ?? 'GET'
  assert.equal(url.origin, 'https://db.test'); assert.equal(init.cache, 'no-store'); assert.ok(T[table], table)
  if (failNext > 0) { failNext--; return reply(401, { code: 'PGRST303', message: 'JWT issued at future' }) }
  const filters = [...url.searchParams].filter(([k]) => !['select', 'order', 'on_conflict', 'columns'].includes(k))
  const hit = (r) => filters.every(([k, v]) => { assert.ok(v.startsWith('eq.'), v); return String(r[k]) === v.slice(3) })
  const body = init.body ? JSON.parse(init.body) : null
  if (method === 'GET') {
    let rows = T[table].filter(hit)
    const o = url.searchParams.get('order')
    if (o) { const [c, d] = o.split('.'); rows = [...rows].sort((a, b) => (a[c] - b[c]) * (d === 'desc' ? -1 : 1)) }
    return reply(200, rows)
  }
  if (method === 'POST') {
    if (String(new Headers(init.headers).get('prefer')).includes('merge-duplicates')) T[table] = T[table].filter((r) => r.token !== body.token)
    const row = { ...DEFAULTS[table](), ...body }, bad = violates(table, row)
    if (bad) return reply(bad === '23505' ? 409 : 400, { code: bad, message: 'constraint' })
    T[table].push(row)
    return reply(201)
  }
  if (method === 'PATCH') {
    const rows = T[table].filter(hit)
    for (const r of rows) {
      const before = { ...r }
      Object.assign(r, body)
      const bad = violates(table, r)
      if (bad) { Object.assign(r, before); return reply(409, { code: bad, message: 'constraint' }) }
    }
    return reply(200, rows)
  }
  if (method === 'DELETE') {
    const gone = T[table].filter(hit)
    T[table] = T[table].filter((r) => !gone.includes(r))
    if (table === 'referral_members') for (const m of gone) {
      T.referrals = T.referrals.filter((r) => !(r.env === m.env && r.referrer === m.id))
      T.referral_tokens = T.referral_tokens.filter((r) => !(r.env === m.env && r.member === m.id))
    }
    return reply(204)
  }
  throw new Error(method)
}

// ── 애플 서명 흉내: { env, ... } JSON ──
const { getVerifiers } = await import('../lib/app-auth.ts')
const V = getVerifiers()
for (const env of ['prod', 'sandbox']) {
  const read = async (s) => { const v = JSON.parse(s); if (v.env !== env) throw new Error('env'); return v }
  for (const f of ['verifyAndDecodeAppTransaction', 'verifyAndDecodeTransaction', 'verifyAndDecodeRenewalInfo', 'verifyAndDecodeNotification']) V[env][f] = read
}
const { Referral, newCode, cleanCode, memberId } = await import('../lib/referral.ts')
const api = await import('../app/api/referral/route.ts')
const hook = await import('../app/api/appstore/notifications/route.ts')
const { sendPush } = await import('../lib/apns.ts')
const { NextRequest } = await import('next/server.js')

const DAY = 86_400_000
let clock = Date.UTC(2027, 0, 10, 3)
Date.now = () => clock
const day = (n) => clock + n * DAY
const Y = 'com.airlog10.app.yearly', M = 'com.airlog10.app.monthly'
let tx = 1000
/// 구독 기간 하나 + 다음 갱신
const sub = (o = {}) => {
  const { product = Y, price = 24990, from = clock - DAY, days = 365, offer, code, next, nextPrice = 24990, renew = 1, id = String(++tx), signed = clock, ...rest } = o
  const until = from + days * DAY
  return {
    t: { transactionId: id, productId: product, price, purchaseDate: from, expiresDate: until, ...(offer && { offerType: 2, offerIdentifier: offer }), ...(code && { offerType: 3, offerIdentifier: code }), ...rest },
    r: { autoRenewProductId: product, autoRenewStatus: renew, renewalDate: until, renewalPrice: next ? 0 : nextPrice, signedDate: signed, ...(next && { offerType: 2, offerIdentifier: next }) },
  }
}
const call = async (who, action, extra = {}, s) => {
  const env = who.env ?? 'prod'
  const res = await api.POST(new NextRequest('https://x.test/api/referral', {
    method: 'POST',
    headers: { 'X-AirLog10-App-Transaction': JSON.stringify({ env, appTransactionId: who.id, originalPurchaseDate: who.got ?? clock - 400 * DAY }) },
    body: JSON.stringify({ action, ...extra, ...(s && { transaction: JSON.stringify({ env, appTransactionId: who.id, ...s.t }), renewal: JSON.stringify({ env, appTransactionId: who.id, ...s.r }) }) }),
  }))
  assert.equal(res.headers.get('cache-control'), 'no-store')
  return [res.status, await res.json()]
}
const news = async (who, type, s, env = who.env ?? 'prod') => {
  const wrap = (o) => JSON.stringify({ env, appTransactionId: who.id, ...o })
  const res = await hook.POST(new NextRequest('https://x.test/api/appstore/notifications', { method: 'POST', body: JSON.stringify({ signedPayload: JSON.stringify({ env, notificationType: type, data: { signedTransactionInfo: wrap(s.t), signedRenewalInfo: wrap(s.r) } }) }) }))
  return res.status
}
const quiet = async (f) => { const w = console.warn, e = console.error; console.warn = console.error = () => {}; try { return await f() } finally { console.warn = w; console.error = e } }
let n = 0
const t = async (name, f) => { reset(); failNext = 0; clock = Date.UTC(2027, 0, 10, 3); await f(); n++; console.log('통과', name) }

const lion = { id: 'lion' }
let people = 0
const fresh = (o = {}) => ({ id: `friend${++people}`, got: clock - DAY, ...o })
const link = async (who = lion, s = sub()) => { const [st, v] = await call(who, 'create', {}, s); assert.equal(st, 200, JSON.stringify(v)); return v.link.code }
/// 친구가 등록하고, 무료 뒤 연간을 결제한다
const paidFriend = async (code, who = fresh()) => {
  assert.equal((await call(who, 'join', { code }))[0], 200)
  const s = sub({ from: clock + 1000 })
  assert.equal(await news(who, 'DID_RENEW', s), 200)
  return { who, s }
}
const look = async (s = sub(), who = lion) => (await call(who, 'sync', {}, s))[1]

await t('ID: 헷갈리는 글자·모음 없이 6자, 붙여 넣은 글도 읽는다', async () => {
  for (let i = 0; i < 500; i++) assert.match(newCode(), /^[2-9BCDFGHJKMNPQRSTVWXYZ]{6}$/)
  assert.equal(cleanCode(' k7m2qx '), 'K7M2QX')
  for (const bad of ['K7M2Q', 'K7M2QXX', 'K7M2Q0', 'K7M2QA', '', null, 7, {}]) assert.equal(cleanCode(bad), null)
})
await t('서명이 없거나 가짜면 401, 모르는 동작은 400', async () => {
  for (const h of [{}, { 'X-AirLog10-App-Transaction': 'x' }, { 'X-AirLog10-App-Transaction': '{"env":"xcode"}' }, { 'X-AirLog10-App-Transaction': '{"env":"prod"}' }]) {
    const r = await api.POST(new NextRequest('https://x.test/api/referral', { method: 'POST', headers: h, body: '{"action":"sync"}' }))
    assert.equal(r.status, 401)
  }
  assert.equal((await call(lion, 'win'))[0], 400)
  const post = (b) => hook.POST(new NextRequest('https://x.test/n', { method: 'POST', body: b }))
  assert.equal((await post('{}')).status, 400); assert.equal((await post('x{')).status, 400); assert.equal((await post('{"signedPayload":"fake"}')).status, 401)
  assert.equal((await post(JSON.stringify({ signedPayload: '{"env":"prod","notificationType":"TEST"}' }))).status, 200)
})
await t('링크: 구독 중이면(월간·연간·무료 체험) 만들고, 두 번 눌러도 같은 링크', async () => {
  for (const [i, s] of [sub(), sub({ product: M, days: 30 }), sub({ price: 0, days: 60, offerType: 1 })].entries()) {
    const who = { id: `m${i}` }, a = await link(who, s)
    assert.equal(await link(who, s), a)
  }
  assert.equal(T.referral_members.length, 3)
  assert.ok(!JSON.stringify(T).includes('"m0"'), '번호 원문은 저장하지 않는다')
})
await t('링크: 구독이 없거나 끝났거나 환불됐거나 가족 공유면 안 된다', async () => {
  for (const s of [undefined, sub({ from: day(-40), days: 30 }), sub({ revocationDate: clock }), sub({ inAppOwnershipType: 'FAMILY_SHARED' }), sub({ product: 'other' }), sub({ appTransactionId: 'someone' })]) {
    assert.deepEqual(await call(lion, 'create', {}, s), [409, { error: 'not_subscribed' }])
  }
})
await t('친구 등록: 한 번만, 14일 안, 결제 전에만. 자기 ID와 없는 ID는 거절', async () => {
  const code = await link()
  assert.deepEqual(await call(lion, 'join', { code }), [409, { error: 'own_id' }])
  assert.deepEqual(await call(fresh(), 'join', { code: 'ZZZZZZ' }), [404, { error: 'unknown_id' }])
  assert.deepEqual(await call(fresh(), 'join', {}), [404, { error: 'unknown_id' }])
  assert.deepEqual(await call(fresh({ got: day(-15) }), 'join', { code }), [409, { error: 'too_late' }])
  assert.deepEqual(await call({ id: 'nodate', got: null }, 'join', { code }), [409, { error: 'too_late' }])
  assert.deepEqual(await call(fresh(), 'join', { code }, sub()), [409, { error: 'paid' }])
  assert.deepEqual(await call(fresh(), 'join', { code }, sub({ product: M, days: 30, price: 2990 })), [409, { error: 'paid' }])
  const f = fresh()
  const [st, v] = await call(f, 'join', { code })
  assert.equal(st, 200); assert.equal(v.joined, true); assert.equal(v.canJoin, false); assert.equal(v.link, null)
  assert.deepEqual(await call(f, 'join', { code }), [409, { error: 'already' }])
  assert.equal(T.referrals.length, 1)
})
await t('3개월 무료 코드: ID를 넣은 친구에게만. TestFlight이거나 멈추면 주지 않는다', async () => {
  const code = await link(), f = fresh()
  assert.equal((await call(f, 'sync'))[1].friendCode, null)
  assert.equal((await call(f, 'join', { code }))[1].friendCode, 'CREW3M')
  assert.equal((await call(lion, 'sync'))[1].friendCode, null)
  T.referral_settings[0].enabled = false
  assert.equal((await call(f, 'sync'))[1].friendCode, null)
})
await t('ID만 넣어서는 아무 보상도 없다. 추천인에게는 이름 없이 Friend 1', async () => {
  const code = await link(); await call(fresh(), 'join', { code })
  const v = await look()
  assert.deepEqual([v.ready, v.rewards, v.scheduled], [0, 0, false])
  assert.deepEqual(v.friends, [{ no: 1, status: 'waiting', date: null, limit: false }])
  assert.deepEqual(await call(lion, 'claim', {}, sub()), [409, { error: 'no_reward' }])
})
await t('무료 3개월은 확정되지 않고 끝나는 날만 보인다 → 첫 연간 결제에서 확정', async () => {
  const code = await link(), f = fresh()
  await call(f, 'join', { code })
  const free = sub({ price: 0, days: 90, code: 'CREW3M', from: clock })
  assert.equal(await news(f, 'SUBSCRIBED', free), 200)
  let v = await look()
  assert.deepEqual(v.friends[0], { no: 1, status: 'waiting', date: new Date(free.t.expiresDate).toISOString(), limit: false })
  clock += 90 * DAY
  await news(f, 'DID_RENEW', sub({ from: clock }))
  v = await look()
  assert.deepEqual([v.friends[0].status, v.friends[0].date, v.ready, v.rewards], ['confirmed', null, 1, 1])
})
await t('등록 전에 무료를 시작했어도 끝나는 날이 보인다', async () => {
  const code = await link(), free = sub({ price: 0, days: 90, code: 'CREW3M' })
  assert.equal((await call(fresh(), 'join', { code }, free))[0], 200)
  assert.equal((await look()).friends[0].date, new Date(free.t.expiresDate).toISOString())
})
await t('월간 결제는 알리지 않고 Waiting 그대로. 12개월 안에 연간으로 바꾸면 인정, 넘으면 끝', async () => {
  const code = await link(), a = fresh(), b = fresh()
  await call(a, 'join', { code }); await call(b, 'join', { code })
  for (const f of [a, b]) { await news(f, 'SUBSCRIBED', sub({ product: M, price: 0, days: 30 })); await news(f, 'DID_RENEW', sub({ product: M, price: 2990, days: 30 })); await news(f, 'EXPIRED', sub({ product: M, price: 2990, days: 30 })) }
  assert.deepEqual((await look()).friends.map((f) => [f.status, f.date]), [['waiting', null], ['waiting', null]])
  clock = Date.UTC(2028, 0, 9)
  await news(a, 'DID_CHANGE_RENEWAL_PREF', sub({ from: clock }))
  clock = Date.UTC(2028, 0, 12)
  await news(b, 'DID_CHANGE_RENEWAL_PREF', sub({ from: clock }))
  assert.deepEqual((await look()).friends.map((f) => f.status), ['canceled', 'confirmed'])
})
await t('같은 웹훅이 열 번, 동시에 와도 보상은 하나', async () => {
  const code = await link(), { who, s } = await paidFriend(code)
  await Promise.all(Array.from({ length: 10 }, () => news(who, 'DID_RENEW', s)))
  await news(who, 'DID_RENEW', sub({ from: day(365) }))
  const v = await look()
  assert.deepEqual([v.ready, v.rewards, v.friends.length], [1, 1, 1])
})
await t('금액이 0이거나 모르거나, 가족 공유이거나, 등록 전 결제면 확정하지 않는다', async () => {
  const code = await link(), f = fresh(); await call(f, 'join', { code })
  for (const o of [{ price: 0 }, { price: undefined }, { inAppOwnershipType: 'FAMILY_SHARED' }, { from: clock - DAY }]) { const s = sub({ from: clock + 1000, ...o }); if ('price' in o && o.price === undefined) delete s.t.price; await news(f, 'DID_RENEW', s) }
  assert.equal((await look()).ready, 0)
})
await t('무료만 쓰고 떠나면 Canceled. 12개월 안에 돌아와 연간을 결제하면 확정', async () => {
  const code = await link(), f = fresh(); await call(f, 'join', { code })
  await news(f, 'EXPIRED', sub({ price: 0, days: 90, from: day(-90) }))
  assert.equal((await look()).friends[0].status, 'canceled')
  clock += 30 * DAY
  await news(f, 'SUBSCRIBED', sub({ from: clock }))
  assert.equal((await look()).ready, 1)
})
await t('환불: 받기 전이면 취소, 환불이 뒤집히면 되살아난다. 예약한 뒤에는 그대로', async () => {
  const code = await link(), { who, s } = await paidFriend(code)
  const refund = { t: { ...s.t, revocationDate: clock }, r: s.r }
  await news(who, 'REFUND', refund)
  let v = await look()
  assert.deepEqual([v.ready, v.rewards, v.friends[0].status], [0, 0, 'canceled'])
  await news(who, 'DID_RENEW', s)
  assert.equal((await look()).ready, 0, '취소된 결제가 다시 와도 확정되지 않는다')
  await news(who, 'REFUND_REVERSED', s)
  assert.equal((await look()).ready, 1)
  const mine = sub(); await call(lion, 'claim', {}, mine)
  mine.r = { ...mine.r, offerType: 2, offerIdentifier: 'referral_3m_yearly', renewalPrice: 0 }
  await news(lion, 'OFFER_REDEEMED', mine)
  await news(who, 'REFUND', refund)
  assert.equal((await look(mine)).friends[0].status, 'scheduled')
})
await t('받기: 자기 상품의 오퍼로 서명 → 예약 → 시작되면 Used. 그동안 두 번째는 막힌다', async () => {
  const code = await link(); await paidFriend(code); await paidFriend(code)
  const mine = sub({ product: M, price: 2990, days: 30 })
  const [st, c] = await call(lion, 'claim', {}, mine)
  assert.equal(st, 200); assert.deepEqual([c.productId, c.offerId], [M, 'referral_3m_monthly'])
  assert.equal(JSON.parse(Buffer.from(c.jws.split('.')[1], 'base64url')).transactionId, 'lion')
  assert.deepEqual([(await look(mine)).ready, (await look(mine)).scheduled], [2, false], '서명만으로는 예약이 아니다')

  const booked = { t: mine.t, r: { ...mine.r, offerType: 2, offerIdentifier: 'referral_3m_monthly', renewalPrice: 0 } }
  let v = await look(booked)
  assert.deepEqual([v.ready, v.scheduled, v.scheduledFor], [1, true, new Date(mine.t.expiresDate).toISOString()])
  assert.deepEqual(v.friends.map((f) => f.status), ['confirmed', 'scheduled'], '먼저 온 친구의 보상부터')
  assert.deepEqual(await call(lion, 'claim', {}, booked), [409, { error: 'scheduled' }])
  assert.deepEqual(await call(lion, 'claim', {}, mine), [409, { error: 'scheduled' }])

  clock = mine.t.expiresDate + 1000
  const free = sub({ product: M, price: 0, days: 30, from: mine.t.expiresDate, offer: 'referral_3m_monthly' })
  await news(lion, 'DID_RENEW', free); await news(lion, 'DID_RENEW', free)
  v = await look(free)
  assert.deepEqual([v.ready, v.scheduled, v.freeUntil], [1, false, new Date(free.t.expiresDate).toISOString()])
  assert.deepEqual(v.friends.map((f) => f.status), ['confirmed', 'used'])

  // 무료 기간 중에 두 번째를 받는다 → 끝나는 날에 이어 붙는다
  assert.equal((await call(lion, 'claim', {}, free))[0], 200)
  const again = { t: free.t, r: { ...free.r, offerType: 2, offerIdentifier: 'referral_3m_monthly', renewalPrice: 0, signedDate: clock } }
  v = await look(again)
  assert.deepEqual([v.ready, v.scheduled, v.friends[1].status], [0, true, 'used'])
  clock = free.t.expiresDate + 1000
  await look(sub({ product: M, price: 0, days: 30, from: free.t.expiresDate, offer: 'referral_3m_monthly' }))
  assert.deepEqual((await look()).friends.map((f) => f.status), ['used', 'used'])
})
await t('무료 기간 동안 애플이 같은 오퍼 이름을 계속 보여 줘도 다음 보상을 쓰지 않는다', async () => {
  const code = await link(); await paidFriend(code); await paidFriend(code)
  await call(lion, 'claim', {}, sub())
  const free = sub({ price: 0, days: 30, from: clock + 1000, offer: 'referral_3m_yearly' })
  await look(free)
  await look({ t: free.t, r: { ...free.r, offerType: 2, offerIdentifier: 'referral_3m_yearly', renewalPrice: 24990 } })
  await look({ t: free.t, r: { ...free.r, offerType: 2, offerIdentifier: 'referral_3m_yearly', renewalPrice: 0 } })
  assert.deepEqual((await look()).friends.map((f) => f.status), ['confirmed', 'used'])
})
await t('창만 닫으면 보상은 그대로, 다시 받을 수 있다', async () => {
  const code = await link(); await paidFriend(code)
  for (let i = 0; i < 3; i++) assert.equal((await call(lion, 'claim', {}, sub()))[0], 200)
  assert.equal((await look()).ready, 1)
})
await t('예약이 풀리면(요금제 변경·해지 후 만료) 보상이 돌아온다. 옛 소식으로는 풀리지 않는다', async () => {
  const code = await link(); await paidFriend(code)
  const mine = sub({ days: 20 }), on = { offerType: 2, offerIdentifier: 'referral_3m_yearly', renewalPrice: 0 }
  await call(lion, 'claim', {}, mine)
  const book = () => look({ t: mine.t, r: { ...mine.r, ...on, signedDate: clock } })
  assert.equal((await book()).scheduled, true)
  assert.equal((await look({ t: mine.t, r: { ...mine.r, signedDate: clock - DAY } })).scheduled, true, '예약 전에 받아 둔 옛 정보')
  clock += DAY
  assert.deepEqual([(await look({ t: mine.t, r: { ...mine.r, signedDate: clock } }))].map((v) => [v.scheduled, v.ready]), [[false, 1]])
  // 다시 예약하고 자동 갱신을 끈다
  await call(lion, 'claim', {}, mine); await book()
  await news(lion, 'DID_CHANGE_RENEWAL_STATUS', { t: mine.t, r: { ...mine.r, ...on, autoRenewStatus: 0, signedDate: clock + 1 } })
  assert.equal((await look({ t: mine.t, r: { ...mine.r, ...on, signedDate: clock } })).scheduled, true)
  clock = mine.t.expiresDate + DAY
  await news(lion, 'DID_FAIL_TO_RENEW', { t: mine.t, r: { ...mine.r, isInBillingRetryPeriod: true, signedDate: clock } })
  assert.equal(T.referrals[0].status, 'scheduled', '결제 재시도 중에는 기다린다')
  await news(lion, 'EXPIRED', { t: mine.t, r: { ...mine.r, autoRenewStatus: 0, signedDate: clock } })
  assert.equal(T.referrals[0].status, 'confirmed')
  // 구독이 끝난 뒤에도 받을 수 있고, 바로 시작된다
  assert.equal((await call(lion, 'claim', {}, { t: mine.t, r: { ...mine.r, autoRenewStatus: 0 } }))[0], 200)
  assert.ok((await look(sub({ price: 0, days: 30, from: clock + 500, offer: 'referral_3m_yearly' }))).freeUntil)
})
await t('다음 달에 요금제를 바꾸기로 한 회원은 바뀔 상품의 오퍼를 받는다', async () => {
  const code = await link(); await paidFriend(code)
  const s = sub(); s.r.autoRenewProductId = M
  assert.equal((await call(lion, 'claim', {}, s))[1].offerId, 'referral_3m_monthly')
})
await t('한도 없음: 30명이면 보상도 30번. 옛 앱(3.3~3.4.1)이 읽는 칸도 그대로 있다', async () => {
  const code = await link()
  for (let i = 0; i < 30; i++) await paidFriend(code)
  let v = await look()
  assert.deepEqual([v.ready, v.rewardMonths], [30, 3])
  assert.ok(v.friends.every((f) => f.status === 'confirmed' && f.limit === false))
  assert.deepEqual([v.rewards, v.limit], [30, 30])
  clock = Date.UTC(2028, 0, 11)
  await paidFriend(code)
  v = await look()
  assert.deepEqual([v.ready, v.rewards, v.limit], [31, 1, 12], '1년이 지난 보상도 그대로 남아 있다')
})
await t('예전 1개월 오퍼로 예약했거나 쓰던 사람도 그대로 이어진다', async () => {
  const code = await link(); await paidFriend(code); await paidFriend(code)
  const mine = sub({ days: 20 }); await call(lion, 'claim', {}, mine)
  assert.equal((await look({ t: mine.t, r: { ...mine.r, offerType: 2, offerIdentifier: 'referral_1m_yearly', renewalPrice: 0 } })).scheduled, true)
  clock = mine.t.expiresDate + 1000
  const v = await look(sub({ price: 0, days: 30, from: mine.t.expiresDate, offer: 'referral_1m_yearly' }))
  assert.deepEqual([v.friends.map((f) => f.status), v.ready], [['confirmed', 'used'], 1])
})
await t('스위치를 끄면 새 링크·새 등록은 멈추고, 확정된 보상은 받을 수 있다', async () => {
  const code = await link(); await paidFriend(code)
  T.referral_settings[0].enabled = false
  assert.deepEqual(await call({ id: 'late' }, 'create', {}, sub()), [409, { error: 'closed' }])
  assert.deepEqual(await call(fresh(), 'join', { code }), [409, { error: 'closed' }])
  assert.equal((await look()).open, false)
  assert.equal((await call(lion, 'claim', {}, sub()))[0], 200)
  const r = await api.GET(); assert.deepEqual(await r.json(), { open: false, testOpen: true })
})
await t('TestFlight와 정식판은 섞이지 않는다', async () => {
  const code = await link(), tester = { id: 'lion', env: 'sandbox' }
  const testCode = await link(tester)
  assert.notEqual(code, testCode)
  assert.deepEqual(await call(fresh({ env: 'sandbox' }), 'join', { code }), [404, { error: 'unknown_id' }])
  const f = fresh({ env: 'sandbox', got: Date.UTC(2013, 7, 1) })
  assert.equal((await call(f, 'join', { code: testCode }))[0], 200, '시험에서는 14일을 보지 않는다')
  await news(f, 'DID_RENEW', sub({ from: clock + 1 }))
  assert.deepEqual([(await look()).ready, (await look(sub(), tester)).ready], [0, 1])
})
await t('기록 지우기: 추천인은 전부, 친구는 자기 표시만. 확정된 보상은 추천인에게 남는다', async () => {
  const code = await link(), { who, s } = await paidFriend(code), w = fresh()
  await call(w, 'join', { code })
  await call(who, 'forget'); await call(w, 'forget')
  const v = await look()
  assert.deepEqual(v.friends.map((f) => f.status), ['canceled', 'confirmed']); assert.equal(v.ready, 1)
  assert.ok(T.referrals.every((r) => r.friend === null))
  assert.deepEqual(await call(who, 'join', { code }, s), [409, { error: 'paid' }])
  await call(lion, 'notify', { on: true, token: 'a'.repeat(64) })
  await call(lion, 'forget')
  assert.deepEqual([T.referral_members.length, T.referrals.length, T.referral_tokens.length], [0, 0, 0])
})
await t('DB가 한 번 거절하면 다시 묻고, 계속 안 되면 웹훅은 500(애플이 다시 보낸다)', async () => {
  const code = await link(), f = fresh(); await call(f, 'join', { code })
  const s = sub({ from: clock + 1 })
  await quiet(async () => {
    failNext = 1; assert.equal(await news(f, 'DID_RENEW', s), 200)
    failNext = 2; assert.equal(await news(f, 'DID_RENEW', s), 500)
    failNext = 0; assert.equal(await news(f, 'DID_RENEW', s), 200)
  })
  assert.equal((await look()).ready, 1)
})
await t('추천과 관계없는 회원의 소식은 아무것도 저장하지 않는다', async () => {
  await link(); const before = JSON.stringify(T)
  for (const type of ['SUBSCRIBED', 'DID_RENEW', 'EXPIRED', 'REFUND', 'OFFER_REDEEMED']) assert.equal(await news({ id: 'stranger' }, type, sub()), 200)
  assert.equal(JSON.stringify(T), before)
})
await t('알림: 켠 사람의 폰에만. 사라진 폰은 지우고, 키가 없으면 조용히', async () => {
  const code = await link()
  assert.equal((await call(lion, 'notify', { on: true, token: 'ab'.repeat(32) }))[1].link.notify, true)
  const r = new Referral((await import('../lib/supabase-admin.ts')).createAdminClient({ noStore: true }), 'prod')
  assert.deepEqual(await r.tokens(memberId('prod', 'lion')), ['ab'.repeat(32)])
  await call(lion, 'notify', { on: false, token: 'ab'.repeat(32) })
  assert.deepEqual(await r.tokens(memberId('prod', 'lion')), []); assert.equal(T.referral_tokens.length, 0)
  await call(lion, 'notify', { on: true, token: 'x/../y' }); assert.equal(T.referral_tokens.length, 0)

  const push = { title: 'T', body: 'B', link: 'airlog10://invite' }
  assert.equal(await sendPush('t', push), 'no_key')
  Object.assign(process.env, { APNS_KEY_ID: 'P', APNS_TEAM_ID: 'TEAM', APNS_KEY: pem })
  const seen = []
  const server = http2.createServer().on('stream', (s, h) => {
    let b = ''; s.on('data', (d) => { b += d }).on('end', () => {
      seen.push([h, JSON.parse(b)])
      const bad = h[':path'].endsWith('gone') ? 410 : h[':path'].endsWith('busy') ? 429 : 200
      s.respond({ ':status': bad }); s.end(bad === 200 ? '' : '{"reason":"Unregistered"}')
    })
  })
  await new Promise((d) => server.listen(0, '127.0.0.1', d))
  const at = `http://127.0.0.1:${server.address().port}`
  await quiet(async () => assert.deepEqual([await sendPush('ok', push, at), await sendPush('gone', push, at), await sendPush('busy', push, at)], ['sent', 'gone', 'failed']))
  server.close()
  assert.deepEqual([seen[0][0]['apns-topic'], seen[0][0]['apns-push-type'], seen[0][1].aps.alert.title, seen[0][1].link], ['com.airlog10.app', 'alert', 'T', 'airlog10://invite'])
  assert.equal(seen[0][0].authorization, seen[1][0].authorization, '같은 표를 다시 쓴다')
  await quiet(async () => assert.equal(await sendPush('ok', push, 'http://127.0.0.1:1'), 'failed'))
  for (const k of ['APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_KEY']) delete process.env[k]
})
await t('푸시 문구: 확정되면 한 번, 무료가 시작됐는데 더 남았으면 다음 것을 받으라고 한 번', async () => {
  Object.assign(process.env, { APNS_KEY_ID: 'P', APNS_TEAM_ID: 'TEAM', APNS_KEY: pem })
  const seen = [], real = http2.connect
  const server = http2.createServer().on('stream', (s) => { let b = ''; s.on('data', (d) => { b += d }).on('end', () => { seen.push(JSON.parse(b).aps.alert); s.respond({ ':status': 200 }); s.end() }) })
  await new Promise((d) => server.listen(0, '127.0.0.1', d))
  http2.connect = () => real(`http://127.0.0.1:${server.address().port}`)
  const titles = () => seen.splice(0).map((a) => a.title)
  try {
    const code = await link(); await call(lion, 'notify', { on: true, token: 'ab'.repeat(32) })
    await paidFriend(code); await paidFriend(code)
    assert.deepEqual(titles(), ['3 months free are ready', '3 months free are ready'])
    let mine = sub({ days: 30 })
    for (const more of [['3 more months free are ready'], []]) {   // 첫 번째가 시작될 땐 하나 남았고, 두 번째가 시작될 땐 없다
      assert.equal((await call(lion, 'claim', {}, mine))[0], 200)
      await news(lion, 'OFFER_REDEEMED', { t: mine.t, r: { ...mine.r, offerType: 2, offerIdentifier: 'referral_3m_yearly', renewalPrice: 0 } })
      assert.deepEqual(titles(), [])
      clock = mine.t.expiresDate + 1000
      mine = sub({ price: 0, days: 90, from: mine.t.expiresDate, offer: 'referral_3m_yearly' })
      await news(lion, 'DID_RENEW', mine); await news(lion, 'DID_RENEW', mine)
      assert.deepEqual(titles(), more)
    }
  } finally {
    http2.connect = real; server.close()
    for (const k of ['APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_KEY']) delete process.env[k]
  }
})
console.log(`✅ ${n}개 통과`)
