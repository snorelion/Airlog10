// lib/gates.ts 시험.  ~/.local/node/bin/node scripts/test_gates.mjs
import assert from 'node:assert/strict'
import {
  GATE_AIRPORTS, gateText, isDue, kstDay, kstTime, mergeGates, queries, readGates, readItem, readPage, readTaiwan, readTaiwanItem,
  taipeiTime, toGatePayload,
} from '../lib/gates.ts'

const at = (s) => Date.parse(s)
const NOW = at('2026-12-24T14:20:00+09:00')
const iso = (t) => new Date(t).toISOString().slice(0, 16)
let n = 0
const t = async (name, f) => { await f(); n++; console.log('통과', name) }

const icn = (flightId, hm, gate, more = {}) => ({
  airline: 'A', flightId, scheduleDateTime: `20261224${hm}`, estimatedDateTime: `20261224${hm}`, gatenumber: gate,
  codeshare: 'Master', masterflightid: '', remark: null, airportCode: 'BKK', terminalid: 'P01', typeOfFlight: 'I', ...more,
})
const kac = (airFln, std, gate, more = {}) => ({ airport: 'GMP', airFln, std, etd: std, gate, io: 'O', line: '국내', city: 'CJU', rmkKor: '', rmkEng: '', ...more })
const page = (items, total = items.length) => JSON.stringify({ response: { header: { resultCode: '00', resultMsg: 'OK' }, body: { items, totalCount: total, pageNo: 1, numOfRows: 100 } } })
const row = (flight, gate, std = '2026-12-24T16:20:00+09:00', more = {}) => ({ airport: 'ICN', flight, dest: 'BKK', std: at(std), gate, ...more })
const min = (m) => NOW + m * 60_000

await t('한국 시각: 12자리 · 시분만 · 24시 · 이상한 값', () => {
  assert.equal(iso(kstTime('202612240610', '20261224')), '2026-12-23T21:10')
  assert.equal(iso(kstTime('0610', '20261224')), '2026-12-23T21:10')
  assert.equal(iso(kstTime(610, '20261224')), '2026-12-23T21:10')          // 숫자로 와서 앞의 0이 빠져도
  assert.equal(iso(kstTime('06:10', '20261224')), '2026-12-23T21:10')
  assert.equal(iso(kstTime('20261224061000', '20261224')), '2026-12-23T21:10')
  assert.equal(iso(kstTime('202612242400', '20261224')), '2026-12-24T15:00')
  for (const x of ['', null, '2561', '202613010000', '20261224']) assert.equal(kstTime(x, '20261224'), null, String(x))
  assert.equal(kstDay(at('2026-12-24T15:00:00Z')), '20261225')
})
await t('게이트 글자: 앞의 0을 떼고, 게이트가 아닌 글은 빈칸', () => {
  for (const [a, b] of [['114', '114'], ['05', '5'], [' 12a ', '12A'], [231, '231'], ['1-2', '1-2'], ['D', 'D'],
    ['', ''], [null, ''], ['0', ''], ['-', ''], ['미정', ''], ['TBD', ''], ['게이트 3', '']]) assert.equal(gateText(a), b, String(a))
})
await t('인천 한 줄: 운항편만, 공동운항 판매편은 뺀다, 취소편은 게이트를 비운다', () => {
  assert.deepEqual(readItem('icn', icn('SL391', '1620', '114'), NOW), row('SL391', '114'))
  assert.equal(readItem('icn', icn('KE5901', '1620', '114', { codeshare: 'Slave', masterflightid: 'SL391' }), NOW), 'skip')
  assert.equal(readItem('icn', icn('SL391', '1620', '114', { remark: 'CANCELLED' }), NOW).gate, '')
  assert.equal(readItem('icn', icn('SL391', '1620', '114', { remark: '결항' }), NOW).gate, '')
  assert.equal(readItem('icn', icn('', '1620', '114'), NOW), null)
  assert.equal(readItem('icn', icn('SL391', 'xx', '114'), NOW), null)
})
await t('김포 등 한 줄: 도착편은 빼고, 날짜 없는 시각은 오늘로', () => {
  const r = readItem('kac', kac('7C 113', '1735', '07'), NOW)
  assert.deepEqual([r.airport, r.flight, r.dest, iso(r.std), r.gate], ['GMP', '7C113', 'CJU', '2026-12-24T08:35', '7'])
  assert.equal(readItem('kac', kac('7C113', '1735', '7', { io: 'I' }), NOW), 'skip')
  assert.equal(readItem('kac', kac('7C113', '1735', '7', { airport: '' }), NOW), null)
  assert.equal(readItem('kac', kac('7C113', '1735', '7', { city: '제주' }), NOW).dest, '')   // 목적지를 못 읽어도 버리지 않는다
})
await t('답 읽기: 목록 · {item} · 한 건 · 빈 목록 · 열쇠 오류(XML) · 웹페이지', () => {
  assert.equal(readPage(page([icn('A1', '1', '')], 9)).total, 9)
  assert.equal(readPage(page({ item: [{}, {}] }, 2)).items.length, 2)
  assert.equal(readPage(page({ item: {} }, 1)).items.length, 1)
  assert.deepEqual(readPage(page('', 0)), { items: [], total: 0 })
  assert.equal(readPage('<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>').error, '30 SERVICE_KEY_IS_NOT_REGISTERED_ERROR')
  assert.match(readPage('Unauthorized').error, /not JSON/)
  assert.match(readPage(JSON.stringify({ response: { header: { resultCode: '22', resultMsg: 'LIMITED' } } })).error, /22 LIMITED/)
  assert.match(readPage('{}').error, /no code/)
})
await t('인천은 두 시간 전부터 18시간 뒤까지, 자정을 넘으면 두 번 묻는다', () => {
  const q = queries('icn', NOW)
  assert.deepEqual(q.map((x) => [x.searchday, x.from_time, x.to_time]), [['20261224', '1220', '2400'], ['20261225', '0000', '0820']])
  assert.deepEqual(queries('icn', at('2026-12-24T03:00:00+09:00')).map((x) => [x.searchday, x.from_time, x.to_time]), [['20261224', '0100', '2100']])
  assert.deepEqual(queries('icn', at('2026-12-24T01:00:00+09:00')).map((x) => x.searchday), ['20261223', '20261224'])
})
await t('받기: 쪽을 넘기고, 열쇠는 두 모양 다 같은 값으로 보낸다', async () => {
  const urls = []
  const get = async (u) => { urls.push(new URL(u)); const p = +urls.at(-1).searchParams.get('pageNo'); return { status: 200, body: page([kac(`KE${100 + p}`, '1500', String(p))], 3) } }
  const got = await readGates('kac', 'a%2Bb%3D%3D', get, NOW)
  assert.deepEqual([got.calls, got.rows.length, got.error, got.total], [3, 3, null, 3])
  assert.equal(urls[0].searchParams.get('serviceKey'), 'a+b==')
  assert.equal(urls[0].searchParams.get('schIOType'), 'O')
  assert.ok(got.fields.includes('gate'))
  await readGates('kac', 'a+b==', get, NOW)
  assert.equal(urls.at(-1).searchParams.get('serviceKey'), 'a+b==')
})
await t('받기: 중간에 끊기면 읽은 데까지 주고 오류를 남긴다. 열쇠는 오류에 안 남는다', async () => {
  const get = async (u) => { if (u.includes('pageNo=2')) throw new TypeError(`fetch failed ${u}`); return { status: 200, body: page([kac('KE101', '1500', '1')], 2) } }
  const got = await readGates('kac', 'SECRET', get, NOW)
  assert.deepEqual([got.rows.length, got.error], [1, 'TypeError'])
  assert.ok(!JSON.stringify(got).includes('SECRET'))
})
await t('받기: 끝없이 돌지 않는다 (같은 쪽 반복 · 쪽수 한도), 칸 이름이 바뀌면 오류', async () => {
  const same = await readGates('kac', 'k', async () => ({ status: 200, body: page([kac('KE101', '1500', '1')], 999) }), NOW)
  assert.deepEqual([same.calls, same.error], [2, 'paging ignored'])
  let i = 0
  const many = await readGates('kac', 'k', async () => ({ status: 200, body: page([kac(`KE${++i}`, '1500', '1')], 9999) }), NOW)
  assert.deepEqual([many.calls, many.error], [30, 'too many pages'])
  const renamed = await readGates('icn', 'k', async () => ({ status: 200, body: page([{ flight: 'SL391' }]) }), NOW)
  assert.equal(renamed.error, 'no readable rows')
})
await t('하루 부르는 횟수가 무료 한도 안이다 (10분마다, 쪽수 한도까지 다 써도)', async () => {
  let i = 0
  const endless = async () => ({ status: 200, body: page([icn(`KE${++i}`, '1500', '1'), kac(`KE${i}`, '1500', '1')], 99999) })
  assert.ok((await readGates('icn', 'k', endless, NOW)).calls * 144 <= 500)
  assert.ok((await readGates('kac', 'k', endless, NOW)).calls * 144 <= 5000)
})
await t('합치기: 처음 · 그대로 · 바뀜 · 바뀐 뒤 그대로 · 되돌아옴', () => {
  const a = mergeGates([], [row('SL391', '114')], NOW)
  assert.deepEqual(a, [{ airport: 'ICN', flight: 'SL391', dest: 'BKK', std: at('2026-12-24T16:20:00+09:00') / 1000, gate: '114', seenAt: NOW / 1000 }])
  const b = mergeGates(a, [row('SL391', '114')], min(10))
  assert.deepEqual([b[0].was, b[0].seenAt], [undefined, min(10) / 1000])
  const c = mergeGates(b, [row('SL391', '118')], min(20))
  assert.deepEqual([c[0].gate, c[0].was], ['118', '114'])
  const d = mergeGates(c, [row('SL391', '118')], min(30))
  assert.deepEqual([d[0].gate, d[0].was], ['118', '114'])
  const e = mergeGates(d, [row('SL391', '114')], min(40))
  assert.deepEqual([e[0].gate, e[0].was], ['114', '118'])
})
await t('합치기: 게이트가 잠깐 비면 숨기고, 다시 나오면 앞 게이트와 견준다', () => {
  const a = mergeGates([], [row('SL391', '114')], NOW)
  const b = mergeGates(a, [row('SL391', '')], min(10))
  assert.deepEqual([b[0].gate, b[0].last, toGatePayload(b, min(10)).length], ['', '114', 0])
  const c = mergeGates(b, [row('SL391', '')], min(20))
  assert.equal(c[0].last, '114')
  assert.deepEqual([mergeGates(c, [row('SL391', '114')], min(30))[0].was, mergeGates(c, [row('SL391', '118')], min(30))[0].was], [undefined, '114'])
  assert.equal(mergeGates([], [row('SL391', '')], NOW).length, 0)        // 아직 안 나온 편은 두지 않는다
})
await t('합치기: 예정 시각이 조금 바뀌어도 같은 편, 다음 날 같은 편명은 다른 편', () => {
  const a = mergeGates([], [row('SL391', '114')], NOW)
  const b = mergeGates(a, [row('SL391', '118', '2026-12-24T17:05:00+09:00'), row('SL391', '7', '2026-12-25T08:00:00+09:00')], min(10))
  assert.deepEqual(b.map((r) => [r.gate, r.was]), [['118', '114'], ['7', undefined]])
})
await t('합치기: 이번에 빠진 편은 옛 시각 그대로 두었다가 3시간 뒤, 떠난 편도 3시간 뒤 뺀다', () => {
  const a = mergeGates([], [row('SL391', '114', '2026-12-24T23:00:00+09:00'), row('KE1', '9', '2026-12-24T14:00:00+09:00')], NOW)
  const other = (m) => [row('OZ2', '1', '2026-12-25T01:00:00+09:00')]
  const b = mergeGates(a, other(), min(60))
  assert.deepEqual(b.map((r) => [r.flight, r.seenAt]), [['KE1', NOW / 1000], ['SL391', NOW / 1000], ['OZ2', min(60) / 1000]])
  assert.deepEqual(mergeGates(b, other(), min(181)).map((r) => r.flight), ['OZ2'])
  assert.deepEqual(toGatePayload(a, min(165)).map((r) => r.flight), ['SL391'])
})
await t('합치기: 같은 편이 게이트가 다른 두 줄로 와도 받을 때마다 뒤집히지 않는다', () => {
  const two = [row('SL391', '118'), row('SL391', '114')]
  let s = mergeGates([], two, NOW)
  for (let i = 1; i < 5; i++) s = mergeGates(s, i % 2 ? two.slice().reverse() : two, min(i * 10))
  assert.deepEqual([s.length, s[0].gate, s[0].was], [1, '114', undefined])
})
await t('바뀜 알림: 출발 3시간 안에 바뀐 것만. 그 전에 바뀐 편은 새 게이트만 준다', () => {
  // SL391 은 16:20 출발. 바뀐 때(분)를 13:20(정확히 3시간 전) 앞뒤로 옮겨 본다
  const std = at('2026-12-24T16:20:00+09:00')
  const shown = (minBefore) => {
    const when = std - minBefore * 60_000
    const s = mergeGates(mergeGates([], [row('SL391', '114')], when - 600_000), [row('SL391', '118')], when)
    const p = toGatePayload(s, when)[0]
    assert.equal(p.gate, '118')
    return p.was
  }
  for (const m of [1080, 600, 181]) assert.equal(shown(m), undefined, `${m}분 전`)
  for (const m of [180, 179, 60, 0, -30]) assert.equal(shown(m), '114', `${m}분 전`)   // 늦어져 예정 시각이 지난 뒤도 알린다
})
await t('바뀜 알림: 일찍 바뀐 편은 3시간 안에 들어와도 주황이 안 되고, 다시 바뀌면 바로 앞 게이트를 알린다', () => {
  let s = mergeGates([], [row('SL391', '114', '2026-12-25T08:00:00+09:00')], NOW)
  const later = (hm) => at(`2026-12-25T${hm}:00+09:00`)
  const next = (gate, when) => { s = mergeGates(s, [row('SL391', gate, '2026-12-25T08:00:00+09:00')], when); return toGatePayload(s, when)[0].was }
  assert.equal(next('118', min(100)), undefined)              // 전날 오후 4시, 공항이 다시 짬
  for (let i = min(110); i < later('05:00'); i += 600_000) next('118', i)
  assert.equal(next('118', later('06:00')), undefined)
  assert.equal(next('120', later('06:10')), '118')            // 114 가 아니라 바로 앞 게이트
  assert.equal(next('120', later('07:50')), '118')            // 떠날 때까지 그대로
})
await t('바뀜 알림: 바뀐 시각을 모르는 옛 줄은 알리지 않고, 다음에 읽어도 오류가 없다', () => {
  const old = [{ airport: 'ICN', flight: 'SL391', dest: 'BKK', std: at('2026-12-24T16:20:00+09:00') / 1000, gate: '118', was: '114', seenAt: NOW / 1000 }]
  assert.equal(toGatePayload(old, NOW)[0].was, undefined)
  const s = mergeGates(old, [row('SL391', '118')], min(10))
  assert.deepEqual([s[0].was, toGatePayload(s, min(10))[0].was, JSON.parse(JSON.stringify(s))[0].wasAt], ['114', undefined, undefined])
  assert.equal(toGatePayload(mergeGates(s, [row('SL391', '120')], min(20)), min(20))[0].was, '118')
})
await t('앱에 주는 모양: 기억용 칸은 빼고, 공항 목록은 한국 15곳 + 대만 8곳, 겹치지 않는다', () => {
  const s = mergeGates(mergeGates([], [row('SL391', '114')], NOW), [row('SL391', '118')], min(10))
  assert.deepEqual(Object.keys(toGatePayload(s, min(10))[0]), ['airport', 'flight', 'dest', 'std', 'gate', 'was', 'seenAt'])
  assert.deepEqual([GATE_AIRPORTS.icn.length + GATE_AIRPORTS.kac.length, GATE_AIRPORTS.tdx.length], [15, 8])
  assert.equal(new Set(Object.values(GATE_AIRPORTS).flat()).size, 23)
})

// ── 대만 (TDX) — 2026-12-29 실제 답의 모양 그대로 ──
const tw = (AirlineID, FlightNumber, hm, Gate, more = {}) => ({
  FlightDate: '2026-12-24', FlightNumber, AirlineID, DepartureAirportID: 'TPE', ArrivalAirportID: 'DMK',
  ScheduleDepartureTime: `2026-12-24T${hm}`, DepartureRemark: '準時ON TIME', Gate, IsCargo: false, UpdateTime: '2026-12-24T13:19:49+08:00', ...more,
})
const PASS = { status: 200, body: JSON.stringify({ access_token: 'TOKEN', expires_in: 86400, token_type: 'Bearer' }) }
const server = (list, seen = []) => async (url, init) => {
  seen.push([url, init])
  return url.includes('/token') ? PASS : typeof list === 'function' ? list() : { status: 200, body: JSON.stringify(list) }
}

await t('대만 시각: 우리보다 한 시간 늦다. 초·시차가 붙어 와도, 이상하면 null', () => {
  assert.equal(iso(taipeiTime('2026-12-24T21:20')), '2026-12-24T13:20')
  assert.equal(iso(taipeiTime('2026-12-24T21:20:00')), '2026-12-24T13:20')
  assert.equal(iso(taipeiTime('2026-12-24T21:20:00+08:00')), '2026-12-24T13:20')
  assert.equal(iso(taipeiTime('2026-12-25T00:30')), '2026-12-24T16:30')
  for (const x of ['', null, '21:20', '2026-13-24T21:20', '2026-12-24']) assert.equal(taipeiTime(x), null, String(x))
})
await t('대만 한 줄: 앞 빈칸·버스 게이트(B1R)·빈 게이트·결항·게이트 없는 공항', () => {
  assert.deepEqual(readTaiwanItem(tw('SL', '395', '21:20', 'B1R')), { airport: 'TPE', flight: 'SL395', dest: 'DMK', std: at('2026-12-24T21:20:00+08:00'), gate: 'B1R' })
  for (const [a, b] of [[' A1', 'A1'], ['   ', ''], ['', ''], [undefined, ''], ['08', '8'], ['D14R', 'D14R'], ['C10', 'C10']])
    assert.equal(readTaiwanItem(tw('SL', '395', '21:20', a)).gate, b, String(a))
  assert.equal(readTaiwanItem(tw('DA', '7009', '18:00', '4', { DepartureAirportID: 'KHH', DepartureRemark: '取消' })).gate, '')
  assert.equal(readTaiwanItem(tw('BR', '1', '18:00', 'C5', { DepartureRemark: '取消CANCELLED' })).gate, '')
  assert.equal(readTaiwanItem(tw('AE', '7932', '20:30', '', { DepartureAirportID: 'HUN' })), 'skip')
  assert.equal(readTaiwanItem(tw('EP', '064', '20:30', 'B5')).flight, 'EP064')
  assert.equal(readTaiwanItem(tw('CI', '5927D', '20:30', '')).flight, 'CI5927D')
  assert.equal(readTaiwanItem(tw('CV', '9363', '23:30', '', { ArrivalAirportID: '' })).dest, '')
  assert.equal(readTaiwanItem(tw('', '395', '21:20', 'B1R')), null)
  assert.equal(readTaiwanItem(tw('SL', '395', '', 'B1R')), null)
})
await t('대만 받기: 표를 먼저 받고, 두 시간 전 ~ 열 시간 뒤만 한 번 묻는다', async () => {
  const seen = []
  const got = await readTaiwan('my-id', 'my-secret', server([tw('SL', '395', '21:20', 'B1R'), tw('AE', '1', '20:30', '', { DepartureAirportID: 'HUN' }), {}], seen), NOW)
  assert.deepEqual([got.error, got.calls, got.total, got.rows.length, got.dropped], [null, 1, 3, 1, 1])
  assert.equal(seen.length, 2)
  assert.equal(seen[0][1].method, 'POST')
  assert.deepEqual(Object.fromEntries(new URLSearchParams(seen[0][1].body)), { grant_type: 'client_credentials', client_id: 'my-id', client_secret: 'my-secret' })
  assert.ok(!seen[0][0].includes('my-') && !seen[1][0].includes('my-') && !seen[1][0].includes('TOKEN'))   // 주소엔 열쇠가 없다
  assert.equal(seen[1][1].headers.authorization, 'Bearer TOKEN')
  const q = new URL(seen[1][0]).searchParams                                    // NOW = 대만 13:20
  assert.equal(q.get('$filter'), 'ScheduleDepartureTime ge 2026-12-24T11:20:00+08:00 and ScheduleDepartureTime le 2026-12-24T23:20:00+08:00')
  assert.ok(q.get('$select').includes('Gate'))
})
await t('대만 받기: 열쇠가 틀림 · 한도 초과 · 웹페이지 · 끊김 · 빈 목록 — 오류만 남기고 열쇠는 안 남긴다', async () => {
  const run = (get) => readTaiwan('my-id', 'my-secret', get, NOW)
  const bad = await run(async () => ({ status: 401, body: '{"error":"unauthorized_client","error_description":"Invalid client secret"}' }))
  assert.deepEqual([bad.error, bad.calls], ['token HTTP 401 unauthorized_client', 0])
  assert.equal((await run(async () => ({ status: 200, body: '{}' }))).error, 'token missing')
  assert.equal((await run(server(() => ({ status: 429, body: '{"message":"API rate limit exceeded"}' })))).error, 'list HTTP 429 API rate limit exceeded')
  assert.match((await run(server(() => ({ status: 200, body: '<html>' })))).error, /^list HTTP 200 <html>/)
  assert.equal((await run(server({ message: 'x' }))).error, 'list is not a list')
  assert.equal((await run(server([]))).error, 'no readable rows')
  assert.equal((await run(server([{ flight: 'SL395' }]))).error, 'no readable rows')
  const cut = await run(async (u, i) => { throw new TypeError(`fetch failed ${u} ${i.body}`) })
  assert.deepEqual([cut.error, JSON.stringify(cut).includes('my-secret')], ['token TypeError', false])
})
await t('대만은 30분마다, 실패하면 10분 뒤 다시. 한국은 늘 10분마다', () => {
  const ago = (m) => new Date(NOW - m * 60_000).toISOString()
  assert.deepEqual([0, 10, 20, 29.9, 30, 60].map((m) => isDue('tdx', ago(m), NOW)), [false, false, false, true, true, true])
  assert.equal(isDue('tdx', null, NOW), true)
  assert.equal(isDue('icn', ago(0), NOW) && isDue('kac', ago(0), NOW), true)
  // 하루를 10분마다 돌려 본다 → 48번
  let last = null, n = 0
  for (let m = 0; m < 1440; m += 10) if (isDue('tdx', last, min(m))) { n++; last = new Date(min(m)).toISOString() }
  assert.equal(n, 48)
  // 무료 한 달 3점: 부른 횟수 1,500번 = 1점, 받은 양 150MB = 1점 (2026-12-29: 하루 1,090편, 한 편 316바이트)
  const calls = n * 31, bytes = calls * ((1090 / 24) * 12) * 316
  assert.ok(calls / 1500 + bytes / 150e6 < 3)
})
await t('대만: 합치기·바뀜 알림이 한국과 똑같이 된다', () => {
  const r = (gate) => [readTaiwanItem(tw('SL', '395', '16:00', gate))]           // 대만 16:00 = 한국 17:00, NOW 에서 2시간 40분 뒤
  const s = mergeGates(mergeGates([], r('B1R'), NOW), r(' A3'), min(30))
  assert.deepEqual([toGatePayload(s, min(30))[0].gate, toGatePayload(s, min(30))[0].was], ['A3', 'B1R'])
})
console.log(`모두 통과 ${n}`)
