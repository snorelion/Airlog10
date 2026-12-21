// D-ATIS 한 통을 읽고, 표에서 무엇을 바꿀지 정한다. 네트워크·DB와 무관해서 따로 시험한다
// (scripts/test_atis.mjs). 원문(body)은 한 글자도 고치거나 자르지 않는다.

export type AtisKind = 'C' | 'D' | 'A' // 통합 · 출발 · 도착

export type AtisRow = {
  airport: string
  kind: AtisKind
  source: string // 'us' (일본·태국은 나중에)
  code: string
  observed_at: string // ISO UTC
  issued_at: string
  body: string
}

export type Datis = {
  airport: string
  kind: string
  code: string
  time: string // 관측 HHMM
  datisTime: string // 낸 시각 ddHHMM
  body: string
}

/** 이보다 오래된 ATIS는 앱에 주지 않는다. 하루가 지나면 표에서도 지운다. */
export const ATIS_MAX_AGE_MS = 6 * 3_600_000
const PURGE_AGE_MS = 24 * 3_600_000
const MIN = 60_000

const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&') // 맨 마지막 — 먼저 풀면 &amp;lt; 가 < 로 두 번 풀린다

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`))
  return m ? unescapeXml(m[1]).trim() : ''
}

/** XML → 필요한 칸만. D-ATIS가 아니거나 깨진 글이면 null */
export function parseDatis(xml: string): Datis | null {
  if (!xml || !xml.includes('DATISData')) return null
  try {
    const d = {
      airport: tag(xml, 'airportID'),
      kind: tag(xml, 'editType'),
      code: tag(xml, 'atisCode'),
      time: tag(xml, 'time'),
      datisTime: tag(xml, 'DATISTime'),
      body: tag(xml, 'dataBody'),
    }
    return /^[A-Z]{4}$/.test(d.airport) && isKind(d.kind) && d.body ? d : null
  } catch {
    return null // 잘못된 문자 번호(&#x110000;) 등
  }
}

const isKind = (k: string): k is AtisKind => k === 'C' || k === 'D' || k === 'A'

/** "DIGITAL ATIS NOT AVAILABLE" — 지금은 ATIS가 없다는 뜻. 앱에서 숨긴다. */
export const isUnavailable = (d: Datis) => /^[-\s]*DIGITAL ATIS NOT AVAILABLE/i.test(d.body)

/**
 * 날짜를 채운다. 낸 시각은 '일+시분'만, 관측 시각은 '시분'만 오기 때문이다.
 * 낸 시각 = 지금에 가장 가까운 그 날짜(월말·월초를 넘는다). 관측 시각 = 낸 시각 바로 앞의 그 시분(자정을 넘는다).
 */
export function resolveTimes(d: Datis, now: number): { observed: number; issued: number } | null {
  const i = d.datisTime.match(/^(\d{2})([01]\d|2[0-3])([0-5]\d)$/)
  const o = d.time.match(/^([01]\d|2[0-3])([0-5]\d)$/)
  if (!i || !o) return null

  const n = new Date(now)
  let issued: number | null = null
  for (const back of [0, 1, -1]) {
    const y = n.getUTCFullYear()
    const m = n.getUTCMonth() - back
    const t = Date.UTC(y, m, +i[1], +i[2], +i[3])
    if (new Date(t).getUTCDate() !== +i[1]) continue // 그 달에 없는 날 (31일)
    if (issued === null || Math.abs(t - now) < Math.abs(issued - now)) issued = t
  }
  if (issued === null) return null

  const day = new Date(issued)
  let observed = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), +o[1], +o[2])
  if (observed > issued + 10 * MIN) observed -= 24 * 60 * MIN // 2353 관측을 0002에 냄 → 전날
  return { observed, issued }
}

export type AtisPlan = {
  upserts: AtisRow[]
  deletes: { airport: string; kind: AtisKind }[]
  airports: number
  unavailable: string[]
  badTime: number
}

const keyOf = (airport: string, kind: string) => `${airport}|${kind}`

/**
 * 지금 표(existing)와 이번에 받은 글로 바꿀 것만 고른다. existing 은 같은 source 것만 넣는다.
 * '나중에 받은 것'이 아니라 '나중에 낸 것'이 이긴다 — FAA가 옛 판을 다시 보낸 적이 있다
 * (KSJC F, 19:16에 낸 것 뒤에 18:59 것이 옴, 2026-12-20).
 */
export function planChanges(source: string, existing: AtisRow[], received: Datis[], now: number): AtisPlan {
  const before = new Map<string, AtisRow>()
  for (const r of existing) before.set(keyOf(r.airport, r.kind), r)
  const after = new Map(before)
  const airports = new Set<string>()
  const unavailable = new Set<string>()
  let badTime = 0

  for (const d of received) {
    if (!isKind(d.kind)) continue
    const off = isUnavailable(d)
    const times = resolveTimes(d, now)
    if (!off && !times) { badTime++; continue }
    airports.add(d.airport)

    // 통합(C)과 출발·도착(D·A)은 함께 있을 수 없다. 방식이 바뀌면 옛것을 치운다.
    const rivals = (d.kind === 'C' ? ['C', 'D', 'A'] : [d.kind, 'C']).map((k) => keyOf(d.airport, k))
    const older = times && rivals.some((k) => {
      const r = after.get(k)
      if (!r) return false
      const t = Date.parse(r.issued_at)
      return t > times.issued && t <= now + 10 * MIN // 미래로 잘못 찍힌 것이 새 글을 막지 않게
    })
    if (older) continue
    for (const k of rivals) after.delete(k)

    if (off || !times) { unavailable.add(d.airport); continue }
    unavailable.delete(d.airport)
    after.set(keyOf(d.airport, d.kind), {
      airport: d.airport,
      kind: d.kind,
      source,
      code: d.code,
      observed_at: new Date(times.observed).toISOString(),
      issued_at: new Date(times.issued).toISOString(),
      body: d.body,
    })
  }

  after.forEach((r, k) => {
    if (now - Date.parse(r.observed_at) > PURGE_AGE_MS) after.delete(k)
  })

  const upserts: AtisRow[] = []
  after.forEach((r, k) => {
    const b = before.get(k)
    // DB는 시각을 '+00:00' 꼴로 돌려주므로 글자가 아니라 값으로 비교한다
    if (!b || b.code !== r.code || b.body !== r.body
      || Date.parse(b.observed_at) !== Date.parse(r.observed_at)
      || Date.parse(b.issued_at) !== Date.parse(r.issued_at)) upserts.push(r)
  })
  const deletes: AtisPlan['deletes'] = []
  before.forEach((r, k) => { if (!after.has(k)) deletes.push({ airport: r.airport, kind: r.kind }) })

  return { upserts, deletes, airports: airports.size, unavailable: Array.from(unavailable), badTime }
}

/** 앱에 보내는 모양. 칸 이름을 줄여 목록 전체를 한 번에 보낸다. */
export const toPayload = (rows: AtisRow[], now: number) =>
  rows
    .filter((r) => now - Date.parse(r.observed_at) <= ATIS_MAX_AGE_MS)
    .map((r) => ({
      airport: r.airport,
      kind: r.kind,
      source: r.source,
      code: r.code,
      observedAt: new Date(r.observed_at).toISOString(),
      issuedAt: new Date(r.issued_at).toISOString(),
      text: r.body,
    }))
