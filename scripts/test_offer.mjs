// 추천 보상 서명(/api/offer-test) 시험.  node_modules가 있는 사본에서: ~/.local/node/bin/node scripts/test_offer.mjs
// 임시 키를 그 자리에서 만들어 쓴다 — 진짜 애플 키는 필요 없다.
import assert from 'node:assert/strict'
import { generateKeyPairSync, createPublicKey, verify } from 'node:crypto'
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
const { getVerifiers } = await import('../lib/app-auth.ts')
const { toPem, offerSigner } = await import('../lib/apple-offer.ts')
const { POST } = await import('../app/api/offer-test/route.ts')
const { NextRequest } = await import('next/server.js')

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })
const pub = createPublicKey(privateKey)
const keyEnv = { APPLE_IAP_KEY_ID: 'TESTKEY001', APPLE_IAP_ISSUER_ID: 'issuer-1', APPLE_IAP_KEY: pem }
const set = (o) => { for (const k of ['OFFER_TEST_ENABLED', ...Object.keys(keyEnv)]) delete process.env[k]; Object.assign(process.env, o) }
const call = async (headers, body) => {
  const r = await POST(new NextRequest('https://x.test/api/offer-test', { method: 'POST', headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }))
  assert.equal(r.headers.get('cache-control'), 'no-store')
  return [r.status, await r.json()]
}
const H = { 'X-AirLog10-App-Transaction': 'fake' }, monthly = { productId: 'com.airlog10.app.monthly' }
let n = 0
const t = async (name, f) => { await f(); n++; console.log('통과', name) }
const quiet = async (f) => { const w = console.warn, e = console.error, out = []; console.warn = console.error = (...a) => out.push(a.join(' ')); try { return [await f(), out.join('\n')] } finally { console.warn = w; console.error = e } }
const read = (jws) => {
  const [h, b, s] = jws.split('.')
  assert.ok(verify('sha256', Buffer.from(`${h}.${b}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), '서명')
  return [JSON.parse(Buffer.from(h, 'base64url')), JSON.parse(Buffer.from(b, 'base64url'))]
}

await t('스위치가 없거나 1이 아니면 없는 주소(404)', async () => {
  for (const o of [{}, { OFFER_TEST_ENABLED: '0' }, { OFFER_TEST_ENABLED: 'true' }]) { set({ ...keyEnv, ...o }); assert.deepEqual(await call(H, monthly), [404, { error: 'not_found' }]) }
})
await t('애플 서명이 없거나 가짜면 401', async () => {
  set({ ...keyEnv, OFFER_TEST_ENABLED: '1' })
  assert.equal((await call({}, monthly))[0], 401)
  for (const bad of ['fake', 'a.b.c', 'e30.e30.e30']) assert.deepEqual((await quiet(() => call({ 'X-AirLog10-App-Transaction': bad }, monthly)))[0], [401, { error: 'app_transaction_rejected' }])
})
// 여기부터는 애플 확인을 통과했다고 친다
const box = getVerifiers().sandbox
let app = { appTransactionId: '704000000000001' }
box.verifyAndDecodeAppTransaction = async () => app
await t('월간·연간: 애플 문서의 모양대로, 그 계정에 묶어 서명한다', async () => {
  for (const [productId, offerId] of [['com.airlog10.app.monthly', 'referral_1m_monthly'], ['com.airlog10.app.yearly', 'referral_1m_yearly']]) {
    const [status, body] = await call(H, { productId })
    assert.equal(status, 200); assert.equal(body.offerId, offerId)
    const [h, b] = read(body.jws)
    assert.deepEqual(h, { alg: 'ES256', typ: 'JWT', kid: 'TESTKEY001' })
    assert.deepEqual([b.iss, b.aud, b.bid, b.productId, b.offerIdentifier, b.transactionId], ['issuer-1', 'promotional-offer', 'com.airlog10.app', productId, offerId, '704000000000001'])
    assert.ok(Math.abs(b.iat - Date.now() / 1000) < 5); assert.match(b.nonce, /^[0-9a-f-]{36}$/); assert.ok(!('exp' in b), '애플: exp를 넣으면 실패')
  }
})
await t('같은 요청도 매번 다른 일회용 번호', async () => {
  const a = read((await call(H, monthly))[1].jws)[1].nonce, b = read((await call(H, monthly))[1].jws)[1].nonce
  assert.notEqual(a, b)
})
await t('모르는 상품·깨진 요청은 400', async () => {
  for (const b of [{}, { productId: 'x' }, { productId: 'toString' }, { productId: 1 }, null, [], 'x{', undefined]) assert.deepEqual(await call(H, b), [400, { error: 'unknown_product' }])
})
await t('계정 번호가 없으면 서명하지 않는다', async () => { app = {}; assert.equal((await call(H, monthly))[0], 422); app = { appTransactionId: '7' } })
await t('키가 없으면 503, 틀린 키면 500 — 키 내용은 기록에 남지 않는다', async () => {
  for (const k of Object.keys(keyEnv)) { set({ ...keyEnv, OFFER_TEST_ENABLED: '1', [k]: ' ' }); assert.deepEqual(await call(H, monthly), [503, { error: 'signing_key_missing' }]) }
  set({ ...keyEnv, OFFER_TEST_ENABLED: '1', APPLE_IAP_KEY: 'SECRETSECRET' })
  const [r, out] = await quiet(() => call(H, monthly))
  assert.deepEqual(r, [500, { error: 'signing_failed' }]); assert.ok(!out.includes('SECRET'))
})
await t('붙여넣다 줄바꿈이 깨진 키도 읽는다', async () => {
  for (const k of [pem, pem.replace(/\n/g, '\\n'), pem.replace(/\n/g, ' '), pem.replace(/\n/g, ''), `"${pem}"`, pem.replace(/\n/g, '\r\n'), pem.split('\n').slice(1, -2).join('')]) {
    assert.equal(toPem(k), pem); read(offerSigner({ ...keyEnv, APPLE_IAP_KEY: k })('p', 'o', '1'))
  }
})
console.log(`✅ ${n}개 통과`)
