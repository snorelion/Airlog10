// 미국 D-ATIS를 잠깐 연결해서 받는다 (FAA SWIM · SCDS · STDDS).
// 연결 조건: 압축을 켤 것, 같은 구독을 겹쳐 쓰지 말 것(글이 나뉘어 온다).
// FAA는 지금 유효한 ATIS를 1분마다 되풀이해 보내므로 65초면 한 바퀴를 다 받는다.
import { randomBytes } from 'node:crypto'
import dns from 'node:dns'
import net from 'node:net'
import solace from 'solclientjs'
import { parseDatis, type Datis } from './atis'

const RECEIVE_MS = 65_000 // 연결된 뒤 받는 시간
const CLOSE_MS = 1_500

export type FaaConfig = { url: string; vpn: string; user: string; password: string; queue: string }

export type FaaResult = {
  datis: Datis[]
  messages: number
  unreadable: number
  connected: boolean
  loginRefused: boolean
  error: string | null
}

/** 환경 변수가 하나라도 없으면 null. 값에 메일 주소가 들어 있어 코드에 적지 않는다. */
export function faaConfig(): FaaConfig | null {
  const { FAA_SWIM_USER: user, FAA_SWIM_QUEUE: queue, FAA_SWIM_PASSWORD: password } = process.env
  if (!user || !queue || !password) return null
  return {
    url: process.env.FAA_SWIM_URL || 'tcps://ems4.swim.faa.gov:55443',
    vpn: 'STDDS',
    user,
    queue,
    password,
  }
}

let ready = false
function setup() {
  if (ready) return // Vercel은 같은 프로세스를 다시 쓴다. 두 번 부르지 않는다
  // 노드가 IPv6·IPv4를 동시에 시도하면 solclientjs의 TLS 소켓에서 노드 자체가 죽는다
  // (SIGSEGV, TLSWrap::EncOut, 2026-12-21 재현). 지우지 말 것.
  net.setDefaultAutoSelectFamily(false)
  dns.setDefaultResultOrder('ipv4first')
  const p = new solace.SolclientFactoryProperties()
  p.profile = solace.SolclientFactoryProfiles.version10_5
  p.logLevel = solace.LogLevel.ERROR
  solace.SolclientFactory.init(p)
  ready = true
}

function textOf(msg: solace.Message): string {
  if (msg.getType() === solace.MessageType.TEXT) {
    const c = msg.getSdtContainer()
    if (c) return String(c.getValue())
  }
  const bin = msg.getBinaryAttachment()
  if (bin && bin.length) return typeof bin === 'string' ? bin : Buffer.from(bin).toString('utf8')
  return msg.getXmlContentDecoded() || msg.getXmlContent() || ''
}

// 다시 시도해도 소용없는 거절. 5분마다 두드리면 계정이 잠길 수 있어 멈춘다.
const REFUSED = [
  solace.ErrorSubcode.LOGIN_FAILURE,
  solace.ErrorSubcode.CLIENT_USERNAME_IS_SHUTDOWN,
  solace.ErrorSubcode.BASIC_AUTHENTICATION_IS_SHUTDOWN,
]

const why = (e: unknown) => {
  const x = e as { infoStr?: string; message?: string } | undefined
  return String(x?.infoStr || x?.message || 'unknown').slice(0, 200)
}

/** 던지지 않는다. 중간에 끊겨도 그때까지 받은 것은 돌려준다. endAt = 이 시각 안에 끝낸다. */
export function receiveFaa(cfg: FaaConfig, endAt: number): Promise<FaaResult> {
  return new Promise((resolve) => {
    const out: FaaResult = { datis: [], messages: 0, unreadable: 0, connected: false, loginRefused: false, error: null }
    let session: solace.Session | null = null
    let sessionUp = false
    let done = false
    let receiveTimer: ReturnType<typeof setTimeout> | undefined

    const finish = (error: string | null) => {
      if (done) return
      done = true
      clearTimeout(receiveTimer)
      clearTimeout(totalTimer)
      out.error = error
      const s = session
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        try { s?.dispose() } catch { /* 이미 닫힘 */ }
        resolve(out)
      }
      if (!s || !sessionUp) return close()
      // 작별 인사를 하고 닫는다. 안 하면 FAA 쪽에 연결이 남아 다음 연결과 글을 나눠 갖는다
      s.on(solace.SessionEventCode.DISCONNECTED, close)
      setTimeout(close, CLOSE_MS)
      try { s.disconnect() } catch { close() }
    }
    const totalTimer = setTimeout(() => finish(out.connected ? null : 'connect timeout'), endAt - Date.now())

    try {
      setup()
      const s = solace.SolclientFactory.createSession({
        url: cfg.url,
        vpnName: cfg.vpn,
        userName: cfg.user,
        password: cfg.password,
        clientName: `airlog10-atis-${randomBytes(4).toString('hex')}`,
        compressionLevel: 1,
        sslValidateCertificate: true,
        connectRetries: 0,
        reconnectRetries: 2,
        reconnectRetryWaitInMsecs: 3_000,
        connectTimeoutInMsecs: 20_000,
      })
      session = s
      const C = solace.SessionEventCode
      s.on(C.CONNECT_FAILED_ERROR, (e: solace.SessionEvent) => {
        out.loginRefused = REFUSED.includes(e.errorSubcode)
        finish(`connect failed: ${why(e)}`)
      })
      s.on(C.DOWN_ERROR, (e: solace.SessionEvent) => finish(`connection lost: ${why(e)}`))
      s.on(C.DISCONNECTED, () => finish('disconnected'))
      s.on(C.UP_NOTICE, () => {
        if (done) return
        sessionUp = true
        try {
          const consumer = s.createMessageConsumer({
            queueDescriptor: { name: cfg.queue, type: solace.QueueType.QUEUE },
            acknowledgeMode: solace.MessageConsumerAcknowledgeMode.CLIENT,
            createIfMissing: false,
          })
          const E = solace.MessageConsumerEventName
          consumer.on(E.UP, () => {
            if (done || out.connected) return
            out.connected = true
            receiveTimer = setTimeout(() => finish(null), RECEIVE_MS)
          })
          consumer.on(E.CONNECT_FAILED_ERROR, (e: solace.OperationError) => finish(`queue refused: ${why(e)}`))
          consumer.on(E.DOWN_ERROR, (e: solace.OperationError) => finish(`queue lost: ${why(e)}`))
          consumer.on(E.DOWN, () => finish('queue closed'))
          consumer.on(E.MESSAGE, (msg: solace.Message) => {
            if (done) return
            out.messages++
            try {
              const d = parseDatis(textOf(msg))
              if (d) out.datis.push(d)
              else out.unreadable++
              msg.acknowledge()
            } catch { out.unreadable++ }
          })
          consumer.connect()
        } catch (e) { finish(`queue error: ${why(e)}`) }
      })
      s.connect()
    } catch (e) { finish(`setup error: ${why(e)}`) }
  })
}
