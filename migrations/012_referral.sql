-- 012: 추천 프로그램 (2026-12-22) — 친구가 연간 요금을 처음 결제하면 추천한 회원에게 1개월 무료.
-- 이름·이메일·결제 정보는 없다. 사람은 App Store가 앱마다 주는 번호를 되돌릴 수 없는 글자로 바꾼 값(해시)으로만 구분한다.
-- env: 'prod' 앱스토어 정식판 · 'sandbox' TestFlight 시험. 둘은 절대 섞이지 않는다.

-- 스위치. 꺼도 이미 확정된 보상은 받을 수 있다 (새 링크와 새 등록만 멈춘다).
create table if not exists public.referral_settings (
  id              int primary key default 1 check (id = 1),
  enabled         boolean not null default false,  -- 정식 회원에게 열기
  sandbox_enabled boolean not null default false,  -- TestFlight 시험용으로 열기
  friend_code     text                             -- 친구가 받는 App Store 코드 (연간 3개월 무료)
);
insert into public.referral_settings (id) values (1) on conflict (id) do nothing;

-- 추천 링크를 만든 회원
create table if not exists public.referral_members (
  env        text        not null check (env in ('prod', 'sandbox')),
  id         text        not null,                 -- 해시
  code       text        not null unique check (code ~ '^[2-9A-Z]{6}$'),
  notify     boolean     not null default false,
  created_at timestamptz not null default now(),
  primary key (env, id)
);

-- 추천인의 폰 알림 주소 (알림을 켠 사람만)
create table if not exists public.referral_tokens (
  token      text primary key,
  env        text not null,
  member     text not null,
  updated_at timestamptz not null default now(),
  foreign key (env, member) references public.referral_members (env, id) on delete cascade
);
create index if not exists referral_tokens_member on public.referral_tokens (env, member);

-- 친구 한 명 = 한 줄 = 보상 최대 한 번
create table if not exists public.referrals (
  id            bigint generated always as identity primary key,
  env           text        not null,
  referrer      text        not null,
  friend        text,                              -- 해시. 친구가 자기 기록을 지우면 비운다
  no            int         not null,              -- 추천인에게 보이는 "Friend 3"의 3
  status        text        not null default 'waiting'
                check (status in ('waiting', 'confirmed', 'scheduled', 'used', 'canceled')),
  registered_at timestamptz not null default now(),
  free_until    timestamptz,                       -- 친구의 연간 무료가 끝나는 날
  confirmed_at  timestamptz,
  paid_key      text,                              -- 친구의 첫 연간 결제 번호 (해시)
  signed_at     timestamptz,                       -- 보상 서명을 마지막으로 내준 때
  scheduled_at  timestamptz,
  starts_at     timestamptz,                       -- 예약된 무료 한 달이 시작되는 날
  reward_key    text,                              -- 무료 한 달의 거래 번호 (해시)
  used_from     timestamptz,
  used_until    timestamptz,
  cancel_reason text check (cancel_reason in ('ended', 'refunded', 'limit', 'deleted')),
  foreign key (env, referrer) references public.referral_members (env, id) on delete cascade,
  check (friend is null or friend <> referrer),    -- 자기 추천 금지
  unique (env, friend),                            -- 친구는 한 번만 등록
  unique (env, referrer, no),
  unique (env, paid_key),                          -- 결제 하나에 보상 하나
  unique (env, reward_key)                         -- 무료 한 달 하나에 보상 하나
);
-- 예약은 한 번에 하나. 애플은 예약 칸이 하나뿐이라 두 번째가 첫 번째를 지운다 (12-22 시험).
create unique index if not exists referrals_one_scheduled
  on public.referrals (env, referrer) where status = 'scheduled';

-- 앱·브라우저에서 직접 못 만진다. 서버(service role)만.
alter table public.referral_settings enable row level security;
alter table public.referral_members  enable row level security;
alter table public.referral_tokens   enable row level security;
alter table public.referrals         enable row level security;
revoke all on public.referral_settings, public.referral_members, public.referral_tokens, public.referrals
  from anon, authenticated;
grant all on public.referral_settings, public.referral_members, public.referral_tokens, public.referrals
  to service_role;

notify pgrst, 'reload schema';
