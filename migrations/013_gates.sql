-- 013: 공항 탑승구(게이트) 목록 (2026-12-24) — /api/gates/collect 가 10분마다 채우고 /api/gates 가 앱에 준다.
-- 받는 곳마다 한 줄. 목록은 통째로 flights 에 담는다 (줄 단위로 두면 한 번에 1,000줄까지만 읽히는 한도에 걸린다).
-- 지난 편은 쌓지 않는다. 회원 정보와 무관한 표.

create table if not exists public.gate_feeds (
  source     text primary key,               -- 'icn' 인천공항 · 'kac' 한국공항공사(김포·김해·제주 등 14곳)
  enabled    boolean not null default true,  -- 끄면 받지도 않고 앱에도 안 보인다
  flights    jsonb not null default '[]'::jsonb,
  last_ok_at timestamptz,                    -- 마지막으로 끝까지 제대로 받은 시각
  last_error text
);

insert into public.gate_feeds (source) values ('icn'), ('kac') on conflict (source) do nothing;

-- 앱·브라우저에서 직접 못 만진다. 서버(service role)만.
alter table public.gate_feeds enable row level security;
revoke all on public.gate_feeds from anon, authenticated;

notify pgrst, 'reload schema';
