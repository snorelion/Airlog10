// lib/atis.ts 시험.  ~/.local/node/bin/node scripts/test_atis.mjs [실제 ATIS 기록 atis.jsonl]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { isUnavailable, parseDatis, planChanges, resolveTimes, toPayload } from '../lib/atis.ts'

const xml = (ap, kind, code, time, datisTime, body) =>
  `<?xml version="1.0"?><ns3:DATISData xmlns:ns3="u"><airportID>${ap}</airportID><srcAddr>X</srcAddr><DATISTime>${datisTime}</DATISTime><editType>${kind}</editType><atisCode>${code}</atisCode><time>${time}</time><dataHeader>AD</dataHeader><dataBody>${body}</dataBody></ns3:DATISData>`
const D = (...a) => parseDatis(xml(...a))
const at = (s) => Date.parse(s)
const iso = (t) => new Date(t).toISOString().slice(0, 16)
const plan = (rows, got, now) => planChanges('us', rows, got, at(now))
const row = (ap, kind, code, issued, body = 'x') => ({ airport: ap, kind, source: 'us', code, observed_at: issued, issued_at: issued, body })
let n = 0
const t = (name, f) => { f(); n++; console.log('통과', name) }

t('칸별로 나누고 특수 문자를 한 번만 푼다. 원문은 그대로', () => {
  const d = D('KMIA', 'D', 'P', '1653', '201655', '- MIA DEP INFO P 1653Z. &lt;A&gt; &amp;lt; B...ADVS YOU HAVE INFO P.')
  assert.deepEqual([d.airport, d.kind, d.code, d.time, d.datisTime], ['KMIA', 'D', 'P', '1653', '201655'])
  assert.equal(d.body, '- MIA DEP INFO P 1653Z. <A> &lt; B...ADVS YOU HAVE INFO P.')
})
t('ATIS가 아닌 글·빈 글·이상한 공항이나 종류·깨진 문자 번호는 버린다', () => {
  for (const x of ['', '<a/>', xml('', 'C', 'A', '0000', '010000', 'x'), xml('KJFK', 'C', 'A', '0000', '010000', ''),
    xml('KJFK,x', 'C', 'A', '0000', '010000', 'x'), xml('KJFK', 'Z', 'A', '0000', '010000', 'x'), xml('KJFK', 'C', 'A', '0000', '010000', '&#x110000;')])
    assert.equal(parseDatis(x), null, x)
})
t('날짜 채우기: 보통 · 자정 · 월말 · 새해 · 2월 · 잘못된 시각', () => {
  const r = (time, datisTime, now) => { const x = resolveTimes({ time, datisTime }, at(now)); return x && [iso(x.observed), iso(x.issued)] }
  assert.deepEqual(r('1653', '201655', '2026-12-20T16:56Z'), ['2026-12-20T16:53', '2026-12-20T16:55'])
  assert.deepEqual(r('2353', '210002', '2026-12-21T00:03Z'), ['2026-12-20T23:53', '2026-12-21T00:02'])  // 전날 관측
  assert.deepEqual(r('2353', '202358', '2026-12-21T00:03Z'), ['2026-12-20T23:53', '2026-12-20T23:58'])  // 자정 뒤에 받음
  assert.deepEqual(r('2353', '312358', '2027-01-01T00:03Z'), ['2026-12-31T23:53', '2026-12-31T23:58'])  // 새해
  assert.deepEqual(r('2353', '010001', '2026-12-31T23:59Z'), ['2026-12-31T23:53', '2027-01-01T00:01'])  // 보낸 쪽 시계가 빠름
  assert.deepEqual(r('2353', '282359', '2027-03-01T00:01Z'), ['2027-02-28T23:53', '2027-02-28T23:59'])
  assert.deepEqual(r('2353', '302359', '2027-05-01T00:01Z'), ['2027-04-30T23:53', '2027-04-30T23:59'])
  assert.equal(r('2453', '210002', '2026-12-21T00:03Z'), null)
  assert.equal(r('2353', '2100', '2026-12-21T00:03Z'), null)
  assert.equal(r('', '210002', '2026-12-21T00:03Z'), null)
})
t('새것만 적고, 같은 것은 다시 적지 않는다 (DB의 +00:00 표기 포함)', () => {
  const now = '2026-12-20T17:00Z', d = D('KSFO', 'C', 'J', '1656', '201657', 'a')
  const p = plan([], [d, d], now)
  assert.equal(p.upserts.length, 1); assert.equal(p.airports, 1)
  const db = p.upserts.map((r) => ({ ...r, observed_at: '2026-12-20T16:56:00+00:00', issued_at: '2026-12-20T16:57:00+00:00' }))
  assert.deepEqual([plan(db, [d], now).upserts, plan(db, [d], now).deletes], [[], []])
  assert.equal(plan(db, [D('KSFO', 'C', 'J', '1656', '201659', 'a FIX')], now).upserts[0].body, 'a FIX')  // 같은 글자의 수정판
})
t('나중에 낸 것이 이긴다. 미래로 잘못 찍힌 것은 막지 않는다', () => {
  const old = D('KSJC', 'C', 'F', '1853', '201859', 'old'), fix = D('KSJC', 'C', 'F', '1853', '201916', 'fix')
  assert.equal(plan([], [fix, old], '2026-12-20T19:52Z').upserts[0].body, 'fix')
  assert.equal(plan([], [old, fix], '2026-12-20T19:52Z').upserts[0].body, 'fix')
  assert.equal(plan([row('KSJC', 'C', 'Z', '2026-12-21T05:00:00Z')], [fix], '2026-12-20T19:52Z').upserts[0].body, 'fix')
})
t('통합 ↔ 출발·도착이 바뀌면 옛것을 치운다. 출발과 도착은 함께 있다', () => {
  const now = '2026-12-20T17:00Z', dep = D('KMIA', 'D', 'P', '1653', '201655', 'd'), arr = D('KMIA', 'A', 'B', '1653', '201656', 'a')
  assert.deepEqual(plan([], [dep, arr], now).upserts.map((r) => r.kind), ['D', 'A'])
  const p = plan([row('KMIA', 'C', 'O', '2026-12-20T16:00:00Z')], [dep, arr], now)
  assert.deepEqual(p.deletes, [{ airport: 'KMIA', kind: 'C' }]); assert.equal(p.upserts.length, 2)
  const q = plan([row('KMIA', 'D', 'O', '2026-12-20T16:00:00Z'), row('KMIA', 'A', 'O', '2026-12-20T16:00:00Z')], [D('KMIA', 'C', 'P', '1653', '201655', 'c')], now)
  assert.deepEqual(q.deletes.map((r) => r.kind), ['D', 'A']); assert.equal(q.upserts[0].kind, 'C')
})
t('NOT AVAILABLE이면 치우고, 다시 나오면 보인다. 다른 공항은 그대로', () => {
  const now = '2026-12-20T20:40Z', na = D('KBOS', 'C', '', '1954', '202038', '-  DIGITAL ATIS NOT AVAILABLE')
  assert.ok(isUnavailable(na))
  assert.ok(!isUnavailable(D('KBOS', 'C', 'A', '1954', '202038', '- BOS ATIS INFO A 1954Z. TWR FREQ NOT AVAILABLE')))
  const p = plan([row('KBOS', 'C', 'T', '2026-12-20T19:55:00Z'), row('KJFK', 'C', 'A', '2026-12-20T19:55:00Z')], [na], now)
  assert.deepEqual([p.deletes, p.upserts, p.unavailable], [[{ airport: 'KBOS', kind: 'C' }], [], ['KBOS']])
  assert.deepEqual(plan([], [na, D('KBOS', 'C', 'U', '2036', '202039', 'back')], now).unavailable, [])
})
t('6시간이 넘으면 앱에 주지 않고, 하루가 넘으면 지운다', () => {
  const rows = [row('KAAA', 'C', 'A', '2026-12-20T14:01:00Z'), row('KBBB', 'C', 'B', '2026-12-20T13:59:00Z'), row('KCCC', 'C', 'C', '2026-12-19T19:00:00Z')]
  assert.deepEqual(toPayload(rows, at('2026-12-20T20:00Z')).map((x) => x.airport), ['KAAA'])
  assert.deepEqual(plan(rows, [], '2026-12-20T20:00Z').deletes, [{ airport: 'KCCC', kind: 'C' }])
})

const file = process.argv[2]
if (file) t('실제로 받은 ATIS 전부', () => {
  const all = fs.readFileSync(file, 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } })
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let rows = [], na = 0, maxAge = 0
  for (const a of all) {
    const now = Date.parse(a.first), d = D(a.airport, a.edit, a.code, a.time, a.datisTime, esc(a.body))
    assert.equal(d.body, a.body)
    const p = planChanges('us', rows, [d], now)
    assert.equal(p.badTime, 0, `${a.airport} ${a.datisTime}`)
    if (isUnavailable(d)) { na++; assert.equal(p.upserts.length, 0) }
    for (const u of p.upserts) {
      const age = (now - Date.parse(u.observed_at)) / 60_000
      assert.ok(age > -10 && age < 24 * 60, `${a.airport} 관측 ${u.observed_at} 받음 ${a.first}`)
      assert.ok(u.body.includes(a.time), `${a.airport}: 원문에 관측 시각 ${a.time}이 없음`)
      maxAge = Math.max(maxAge, age)
    }
    const key = (r) => `${r.airport}${r.kind}`, gone = p.deletes.map(key), put = p.upserts.map(key)
    rows = rows.filter((r) => !gone.includes(key(r)) && !put.includes(key(r))).concat(p.upserts)
  }
  const kinds = {}
  for (const r of rows) (kinds[r.airport] ??= []).push(r.kind)
  assert.ok(Object.values(kinds).every((k) => !(k.includes('C') && k.length > 1)))
  console.log(`   글 ${all.length}통 · 공항 ${Object.keys(kinds).length}곳 · 남은 줄 ${rows.length} · NOT AVAILABLE ${na}통 · 받을 때 가장 오래된 관측 ${Math.round(maxAge)}분`)
})
console.log(`\n모두 통과: ${n}개`)
