// ── 아이폰 푸시 (추천 보상이 생겼을 때만 쓴다, 2026-12-22) ──
//
// 환경변수: APNS_KEY_ID · APNS_TEAM_ID · APNS_KEY(.p8 내용 전체). 없으면 조용히 보내지 않는다 —
// 앱을 열면 보상은 그대로 보이므로 푸시는 있으면 좋은 것이다.
// 애플 푸시 서버는 HTTP/2만 받아서 fetch를 못 쓴다.
import http2 from 'node:http2'
import { createPrivateKey, sign } from 'node:crypto'
import { BUNDLE_ID } from './app-auth'
import { toPem } from './apple-offer'

export type Push = { title: string; body: string; link: string }
export type PushResult = 'sent' | 'gone' | 'failed' | 'no_key'

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
/// 애플은 같은 표를 20~60분 다시 쓰라고 한다 (너무 자주 새로 만들면 거절)
let pass: { jwt: string; keyId: string; madeAt: number } | null = null

function bearer(now: number): string | null {
  const keyId = process.env.APNS_KEY_ID?.trim(), team = process.env.APNS_TEAM_ID?.trim(), key = process.env.APNS_KEY
  if (!keyId || !team || !key?.trim()) return null
  if (pass && pass.keyId === keyId && now - pass.madeAt < 40 * 60_000) return pass.jwt
  const head = `${b64({ alg: 'ES256', kid: keyId })}.${b64({ iss: team, iat: Math.floor(now / 1000) })}`
  const mark = sign('sha256', Buffer.from(head), { key: createPrivateKey(toPem(key)), dsaEncoding: 'ieee-p1363' })
  pass = { jwt: `${head}.${mark.toString('base64url')}`, keyId, madeAt: now }
  return pass.jwt
}

export async function sendPush(token: string, push: Push, origin = 'https://api.push.apple.com'): Promise<PushResult> {
  let jwt: string | null
  try { jwt = bearer(Date.now()) } catch (err) {
    console.error('[apns] key unreadable:', err instanceof Error ? err.name : 'unknown')   // 키 내용은 남기지 않는다
    return 'failed'
  }
  if (!jwt) return 'no_key'

  return new Promise<PushResult>((resolve) => {
    const client = http2.connect(origin)
    let done = false
    const finish = (r: PushResult, why?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (why) console.warn('[apns]', why)
      client.destroy()
      resolve(r)
    }
    const timer = setTimeout(() => finish('failed', 'timeout'), 8_000)
    client.on('error', (e) => finish('failed', e.message))
    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${jwt}`,
      'apns-topic': BUNDLE_ID,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 7 * 86_400),   // 비행 중이면 일주일 안에 켤 때 받는다
    })
    let status = 0, text = ''
    req.setEncoding('utf8')
    req.on('response', (h) => { status = Number(h[':status']) })
    req.on('data', (d) => { text += d })
    req.on('error', (e) => finish('failed', e.message))
    req.on('end', () => {
      if (status === 200) return finish('sent')
      // 앱을 지웠거나 주소가 바뀐 폰
      const gone = status === 410 || text.includes('BadDeviceToken') || text.includes('DeviceTokenNotForTopic')
      finish(gone ? 'gone' : 'failed', `status ${status} ${text.slice(0, 80)}`)
    })
    req.end(JSON.stringify({ aps: { alert: { title: push.title, body: push.body }, sound: 'default' }, link: push.link }))
  })
}
