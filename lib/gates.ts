// 공항 탑승구(게이트) — 공항이 공개한 출발편 목록을 읽고, 앞 목록과 합쳐 '바뀐 게이트'를 알아낸다.
// 받는 함수(fetch)를 밖에서 넣어 주므로 인터넷·DB 없이 시험한다 (scripts/test_gates.mjs).
//
// 자료: 공공데이터포털(data.go.kr), 둘 다 무료 · 이용허락범위 제한 없음
//  · icn 인천국제공항공사 15112968 getPassengerDeparturesDeOdp — 하루 500번까지(개발계정)
//  · kac 한국공항공사 15158625 flight-status/info — 하루 5,000번까지(개발계정)
//    ⚠️ 같은 서비스의 /depart 에는 게이트 칸이 없다. 게이트는 /info 와 /detail 에만 있다 (2026-12-24 공식 명세)
// 10분마다 부른다. MAX_PAGES 를 올리기 전에 위 한도(하루 144회 × 쪽수)를 다시 셈할 것.
//
// 대만은 교통부 TDX(tdx.transportdata.tw) — 무료 회원, 쓰는 목적 제한 없음.
//  · tdx 한 번 부르면 대만 공항 전부. **출처를 꼭 밝혀야 한다**: 「交通部運輸資料流通服務平臺」 (이용약관 4절에 있다)
//  · 무료 = 한 달 3점. 1,500번 부르면 1점 + 150MB 받으면 1점, 둘을 더한다. 넘으면 돈이 나가지 않고 그달만 멈춘다
//  · 그래서 30분마다, 12시간 치만 받는다 (2026-12-29: 하루 약 1,090편 × 316바이트 → 가장 나쁘게 셈해도 2.7점)

type KoreaSource = 'icn' | 'kac'
export type GateSource = KoreaSource | 'tdx'

/** 앱이 '받을 필요가 있나'를 정할 때 쓰는, 자료가 있는 출발 공항 (IATA) */
export const GATE_AIRPORTS: Record<GateSource, string[]> = {
  icn: ['ICN'],
  kac: ['GMP', 'PUS', 'CJU', 'TAE', 'CJJ', 'KWJ', 'RSU', 'USN', 'MWX', 'YNY', 'KUV', 'HIN', 'WJU', 'KPO'],
  tdx: ['TPE', 'TSA', 'KHH', 'RMQ', 'TNN', 'KNH', 'MZG', 'TTT'], // 화롄 등 다른 대만 공항은 게이트를 비워 둔다
}
export const GATE_SOURCES = Object.keys(GATE_AIRPORTS) as GateSource[]

const MAX_PAGES: Record<KoreaSource, number> = { icn: 3, kac: 30 } // 하루 432번 · 4,320번
const MIN = 60_000
const HOUR = 60 * MIN
const KST = 9 * HOUR
const TAIPEI = 8 * HOUR

/** 출발 예정이 이만큼 지난 편은 뺀다 */
const KEEP_AFTER_STD = 3 * HOUR
/** 목록에서 사라진 편은 이만큼 두었다가 뺀다 (취소·편명 변경. 잠깐 빠졌다 돌아오는 일도 있다) */
const KEEP_UNSEEN = 3 * HOUR
/**
 * 출발 예정이 이만큼 안으로 다가온 뒤에 바뀐 게이트만 앱에 '바뀜'(주황, was …)으로 알린다 (2026-12-24 라이언님 결정).
 * 인천은 오후 4시쯤 다음 날 게이트를 한꺼번에 다시 짜서, 전부 알리면 네 편 중 한 편이 주황이 된다.
 * 그 전에 바뀐 편도 새 게이트는 그대로 준다 — 파란색으로 보일 뿐이다.
 */
const TELL_CHANGE_WITHIN = 3 * HOUR

/** 이번에 읽은 출발편 하나 */
export type GateRow = { airport: string; flight: string; dest: string; std: number; gate: string }

/** 표에 두는 모양. 시각은 모두 1970년부터 센 초 */
export type StoredGate = {
  airport: string
  flight: string
  dest: string
  std: number
  gate: string // '' = 지금은 비어 있음 (last 를 기억하려고 남긴 줄)
  was?: string // 바뀌기 전 게이트
  wasAt?: number // 바뀐 것을 안 시각. 앱에는 주지 않는다. 없는 줄(2026-12-24 전)은 언제 바뀌었는지 모르니 알리지 않는다
  last?: string // 비기 전의 게이트. 앱에는 주지 않는다
  seenAt: number // 이 게이트를 공항 목록에서 마지막으로 본 시각
}

export type GateRead = {
  rows: GateRow[]
  error: string | null // 있으면 끝까지 못 읽은 것. 읽은 데까지는 rows 에 있다
  calls: number
  total: number
  dropped: number // 편명·시각·공항을 못 읽어 버린 줄
  fields: string[] // 첫 줄의 칸 이름 — 공항이 형식을 바꾸면 로그에서 바로 보이게
}

// ── 한 줄 읽기 ──

type Item = Record<string, unknown>
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())

/** '202612241435' · '1435' · '14:35' (한국 시각) → ms. 날짜가 없으면 today(한국 날짜 yyyymmdd)를 붙인다 */
export function kstTime(v: unknown, today: string): number | null {
  const d = text(v).replace(/[^0-9]/g, '')
  const full = d.length === 4 || d.length === 3 ? today + d.padStart(4, '0') : d.slice(0, 12)
  const m = full.match(/^(20\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-4])([0-5]\d)$/)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - KST : null
}

export const kstDay = (t: number) => new Date(t + KST).toISOString().slice(0, 10).replace(/-/g, '')
const kstHM = (t: number) => new Date(t + KST).toISOString().slice(11, 16).replace(':', '')

/** 게이트 글자. 숫자뿐이면 앞의 0을 뗀다. '-'·'미정'처럼 게이트가 아닌 글은 빈칸으로 본다 */
export function gateText(v: unknown): string {
  const g = text(v).toUpperCase().replace(/\s+/g, ' ')
  if (/^\d+$/.test(g)) return g.replace(/^0+/, '')
  return /^(?=.*\d)[A-Z0-9][A-Z0-9 ,/~-]{0,8}$/.test(g) || /^[A-Z]$/.test(g) ? g : ''
}

const flightText = (v: unknown) => {
  const f = text(v).toUpperCase().replace(/[\s-]/g, '')
  return /^(?=.*[A-Z])[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(f) ? f : ''
}
const airportText = (v: unknown) => (/^[A-Z]{3}$/.test(text(v).toUpperCase()) ? text(v).toUpperCase() : '')
const cancelled = (it: Item) => /결항|취소|CANCEL/i.test([it.remark, it.rmkKor, it.rmkEng].map(text).join(' '))

/** null = 못 읽는 줄, 'skip' = 일부러 뺀 줄 (다른 항공사 이름으로 파는 공동운항 편명 — 로스터엔 운항 편명만 있다) */
export function readItem(source: KoreaSource, it: Item, now: number): GateRow | 'skip' | null {
  if (source === 'icn' && /^slave$/i.test(text(it.codeshare))) return 'skip'
  if (source === 'kac' && text(it.io) && !/^O/i.test(text(it.io))) return 'skip'
  const airport = source === 'icn' ? 'ICN' : airportText(it.airport)
  const flight = flightText(source === 'icn' ? it.flightId : it.airFln)
  const std = kstTime(source === 'icn' ? it.scheduleDateTime : it.std, kstDay(now))
  if (!airport || !flight || std === null) return null
  return {
    airport,
    flight,
    dest: airportText(source === 'icn' ? it.airportCode : it.city),
    std,
    gate: cancelled(it) ? '' : gateText(source === 'icn' ? it.gatenumber : it.gate),
  }
}

// ── 받기 ──

/** 답 한 쪽 읽기. 열쇠·한도 문제는 JSON을 달라고 해도 XML이나 글로 온다 */
export function readPage(body: string): { items: Item[]; total: number } | { error: string } {
  let j: any
  try {
    j = JSON.parse(body)
  } catch {
    const tag = (n: string) => body.match(new RegExp(`<${n}>([^<]*)</${n}>`))?.[1]
    const why = [tag('returnReasonCode') ?? tag('resultCode'), tag('returnAuthMsg') ?? tag('resultMsg') ?? tag('errMsg')]
    return { error: why.some(Boolean) ? why.filter(Boolean).join(' ') : `not JSON: ${body.slice(0, 80)}` }
  }
  const r = j?.response ?? j
  const code = text(r?.header?.resultCode)
  if (!/^0+$/.test(code)) return { error: `${code || 'no code'} ${text(r?.header?.resultMsg)}`.trim() }
  const box = r?.body?.items
  const list = Array.isArray(box) ? box : box?.item ?? []
  return {
    items: (Array.isArray(list) ? list : [list]).filter((x) => x && typeof x === 'object'),
    total: Number(r?.body?.totalCount) || 0,
  }
}

type Get = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) =>
  Promise<{ status: number; body: string }>

/** 이번에 물어볼 조건들. 인천은 두 시간 전 ~ 18시간 뒤(자정을 넘으면 두 번), 나머지는 오늘 하루 */
export function queries(source: KoreaSource, now: number): Record<string, string>[] {
  if (source === 'kac') return [{ schIOType: 'O', numOfRows: '100' }] // 100보다 크게 청하면 오류가 난다
  const from = now - 2 * HOUR
  const to = now + 18 * HOUR
  const q = (day: string, a: string, b: string) => ({
    searchday: day, from_time: a, to_time: b, inqtimechcd: 'S', lang: 'E', numOfRows: '1000',
  })
  return kstDay(from) === kstDay(to)
    ? [q(kstDay(from), kstHM(from), kstHM(to))]
    : [q(kstDay(from), kstHM(from), '2400'), q(kstDay(to), '0000', kstHM(to))]
}

const ADDRESS: Record<KoreaSource, string> = {
  icn: 'https://apis.data.go.kr/B551177/StatusOfPassengerFlightsDeOdp/getPassengerDeparturesDeOdp',
  kac: 'https://apis.data.go.kr/B551178/flight-status/info',
}

export async function readGates(source: KoreaSource, key: string, get: Get, now: number): Promise<GateRead> {
  const out: GateRead = { rows: [], error: null, calls: 0, total: 0, dropped: 0, fields: [] }
  for (const q of queries(source, now)) {
    let got = 0
    let before = ''
    for (let page = 1; ; page++) {
      if (out.calls >= MAX_PAGES[source]) { out.error = 'too many pages'; return out }
      out.calls++
      // 글자를 바꿔 둔 열쇠(Encoding)를 넣어도 되게 한 번 푼다
      const serviceKey = /%[0-9a-f]{2}/i.test(key) ? decodeURIComponent(key) : key
      const params = new URLSearchParams({ serviceKey, type: 'json', pageNo: String(page), ...q })
      let answer: { status: number; body: string }
      try {
        answer = await get(`${ADDRESS[source]}?${params}`)
      } catch (e) {
        out.error = e instanceof Error ? e.name : 'network' // 주소(열쇠 포함)가 로그에 남지 않게 이름만
        return out
      }
      const p = readPage(answer.body)
      if ('error' in p) { out.error = `HTTP ${answer.status} ${p.error}`; return out }
      if (page === 1) out.total += p.total
      if (!out.fields.length && p.items[0]) out.fields = Object.keys(p.items[0])
      const same = JSON.stringify(p.items)
      if (page > 1 && p.items.length && same === before) { out.error = 'paging ignored'; return out }
      before = same
      for (const it of p.items) {
        const row = readItem(source, it, now)
        if (row === null) out.dropped++
        else if (row !== 'skip') out.rows.push(row)
      }
      got += p.items.length
      if (!p.items.length || got >= p.total) break
    }
  }
  if (out.total && out.dropped === out.total) out.error = 'no readable rows' // 칸 이름이 바뀌었다
  return out
}

// ── 대만 (TDX) ──

const TDX = 'https://tdx.transportdata.tw'
const TDX_EVERY = 25 * MIN // 10분마다 도는 수집기가 세 번에 한 번(30분마다) 받게

/** 지금 받을 차례인가. 실패하면 last_ok_at 이 그대로라 다음 10분에 다시 받아 본다 */
export const isDue = (source: GateSource, lastOkAt: string | null, now: number) =>
  source !== 'tdx' || !lastOkAt || now - Date.parse(lastOkAt) >= TDX_EVERY

/** '2026-12-29T21:20' (대만 시각) → ms */
export function taipeiTime(v: unknown): number | null {
  const m = text(v).match(/^(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d)/)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - TAIPEI : null
}
const taipeiText = (t: number) => `${new Date(t + TAIPEI).toISOString().slice(0, 16)}:00+08:00`

export function readTaiwanItem(it: Item): GateRow | 'skip' | null {
  const airport = airportText(it.DepartureAirportID)
  const flight = flightText(text(it.AirlineID) + text(it.FlightNumber))
  const std = taipeiTime(it.ScheduleDepartureTime)
  if (!airport || !flight || std === null) return null
  if (!GATE_AIRPORTS.tdx.includes(airport)) return 'skip'
  return {
    airport,
    flight,
    dest: airportText(it.ArrivalAirportID),
    std,
    gate: /取消|CANCEL/i.test(text(it.DepartureRemark)) ? '' : gateText(it.Gate), // 아직 없으면 빈칸 세 개로 온다
  }
}

export async function readTaiwan(id: string, secret: string, get: Get, now: number): Promise<GateRead> {
  const out: GateRead = { rows: [], error: null, calls: 0, total: 0, dropped: 0, fields: [] }
  const ask = async (what: string, ...a: Parameters<Get>): Promise<any> => {
    try {
      const r = await get(...a)
      let j: any = null
      try { j = JSON.parse(r.body) } catch {}
      if (r.status === 200 && j) return j
      // 열쇠가 섞인 요청은 남기지 않고, 상대가 준 까닭만 짧게
      out.error = `${what} HTTP ${r.status} ${text(j?.error ?? j?.message ?? r.body).slice(0, 80)}`.trim()
    } catch (e) {
      out.error = `${what} ${e instanceof Error ? e.name : 'network'}`
    }
    return null
  }

  const pass = await ask('token', `${TDX}/auth/realms/TDXConnect/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
  })
  if (!pass) return out
  if (!text(pass.access_token)) { out.error = 'token missing'; return out }

  out.calls++
  const params = new URLSearchParams({
    $select: 'AirlineID,FlightNumber,DepartureAirportID,ArrivalAirportID,ScheduleDepartureTime,DepartureRemark,Gate',
    $filter: `ScheduleDepartureTime ge ${taipeiText(now - 2 * HOUR)} and ScheduleDepartureTime le ${taipeiText(now + 10 * HOUR)}`,
    $format: 'JSON',
  })
  const list = await ask('list', `${TDX}/api/basic/v2/Air/FIDS/Airport/Departure?${params}`, {
    headers: { authorization: `Bearer ${pass.access_token}` },
  })
  if (!list) return out
  if (!Array.isArray(list)) { out.error = 'list is not a list'; return out }

  out.total = list.length
  if (list[0]) out.fields = Object.keys(list[0])
  for (const it of list) {
    const row = it && typeof it === 'object' ? readTaiwanItem(it) : null
    if (row === null) out.dropped++
    else if (row !== 'skip') out.rows.push(row)
  }
  if (!out.rows.length) out.error = 'no readable rows' // 칸 이름이 바뀌었거나 빈 목록 (12시간 안에 대만을 떠나는 편이 없을 수는 없다)
  return out
}

// ── 앞 목록과 합치기 ──

// 대만 편도 한국 날짜로 묶는다 — 같은 편인지 가르는 이름표일 뿐이라 어느 나라 자정이든 상관없다
const keyOf = (r: { airport: string; flight: string }, stdMs: number) => `${r.airport}|${r.flight}|${kstDay(stdMs)}`

/**
 * 새로 읽은 것을 앞 목록에 얹는다. 게이트가 달라졌으면 전 게이트를 was 에 남긴다.
 * 이번 답에서 빠진 편은 지우지 않고 그대로 둔다 — seenAt 이 옛 시각이라 앱의 'as of'가 거짓말을 하지 않는다.
 */
export function mergeGates(stored: StoredGate[], rows: GateRow[], now: number): StoredGate[] {
  const map = new Map<string, StoredGate>()
  for (const s of stored) map.set(keyOf(s, s.std * 1000), s)

  // 같은 편이 두 줄이면 늘 같은 줄을 고른다. 순서대로 믿으면 받을 때마다 '바뀜'이 된다
  const fresh = new Map<string, GateRow>()
  const order = (r: GateRow) => `${r.gate ? 0 : 1}|${r.std}|${r.gate}`
  for (const r of rows) {
    const k = keyOf(r, r.std)
    const had = fresh.get(k)
    if (!had || order(r) < order(had)) fresh.set(k, r)
  }

  fresh.forEach((r, k) => {
    const old = map.get(k)
    const before = old?.gate || old?.last || ''
    if (!r.gate && !before) { map.delete(k); return }
    const next: StoredGate = {
      airport: r.airport, flight: r.flight, dest: r.dest, std: sec(r.std), gate: r.gate, seenAt: sec(now),
    }
    if (!r.gate) next.last = before
    else if (before && before !== r.gate) { next.was = before; next.wasAt = sec(now) }
    else if (old?.gate === r.gate && old.was) { next.was = old.was; next.wasAt = old.wasAt }
    map.set(k, next)
  })

  return Array.from(map.values())
    .filter((s) => s.std * 1000 > now - KEEP_AFTER_STD && s.seenAt * 1000 > now - KEEP_UNSEEN)
    .sort((a, b) => a.std - b.std || (a.airport + a.flight < b.airport + b.flight ? -1 : 1))
}

const sec = (ms: number) => Math.floor(ms / 1000)

/** 앱에 '바뀜'으로 알릴 편인가 — 출발이 가까워진 뒤(또는 예정 시각이 지난 뒤)에 바뀐 것만 */
const tellsChange = (r: StoredGate) =>
  !!r.was && r.wasAt !== undefined && r.wasAt * 1000 >= r.std * 1000 - TELL_CHANGE_WITHIN

/** 앱에 보내는 모양 — 게이트가 있는 편만 */
export const toGatePayload = (rows: StoredGate[], now: number) =>
  rows
    .filter((r) => r.gate && r.std * 1000 > now - KEEP_AFTER_STD)
    .map((r) => ({
      airport: r.airport, flight: r.flight, dest: r.dest, std: r.std, gate: r.gate,
      ...(tellsChange(r) ? { was: r.was } : {}),
      seenAt: r.seenAt,
    }))
