-- 011: 공항별 최신 D-ATIS 한 장 (2026-12-21) — /api/atis/collect 가 5분마다 채우고 /api/atis 가 앱에 준다.
-- 지난 ATIS는 쌓지 않는다. 회원 정보와 무관한 표.

create table if not exists public.atis_latest (
  airport     text        not null check (airport ~ '^[A-Z]{4}$'),
  kind        text        not null check (kind in ('C', 'D', 'A')),  -- C 통합 · D 출발 · A 도착
  source      text        not null,                                  -- 어디서 받았나 ('us'. 일본·태국은 나중에)
  code        text        not null,                                  -- ATIS 글자 (F)
  observed_at timestamptz not null,                                  -- 관측 시각 (F 0351Z 의 0351)
  issued_at   timestamptz not null,                                  -- ATIS를 낸 시각
  body        text        not null,                                  -- 원문 그대로 (고치거나 자르지 않는다)
  updated_at  timestamptz not null default now(),
  primary key (airport, kind)
);

-- 받는 곳마다 한 줄. 스위치이자 상태판.
create table if not exists public.atis_status (
  source        text primary key,
  enabled       boolean not null default false,  -- 끄면 앱에 ATIS가 안 보인다 (날씨는 그대로)
  paused_reason text,                            -- 로그인 거절 등으로 스스로 멈춘 이유. 비우면 다시 시도
  running_until timestamptz not null default 'epoch',  -- 겹쳐 받지 않게 거는 잠금 (이 시각까지)
  last_run_at   timestamptz,
  last_ok_at    timestamptz,                     -- 마지막으로 ATIS를 받은 시각
  last_error    text
);

-- 꺼진 채로 시작한다. 맥 시험이 끝난 뒤에 켠다 (같은 구독을 겹쳐 쓰면 글이 나뉜다).
insert into public.atis_status (source) values ('us') on conflict (source) do nothing;

-- 앱·브라우저에서 직접 못 만진다. 서버(service role)만.
alter table public.atis_latest enable row level security;
alter table public.atis_status enable row level security;
revoke all on public.atis_latest from anon, authenticated;
revoke all on public.atis_status from anon, authenticated;

notify pgrst, 'reload schema';
