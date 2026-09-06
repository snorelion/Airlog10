-- 010: 구독 없는 기기의 무료 파싱 3회 (3.0.2, 2026-09-06 라이언님 — "로스터·로그북 가져오기를 구독 전에 3번은 써 보게")
-- 기기 표(device_id)는 앱이 키체인에 만든 무작위 UUID — 위조는 가능하지만 파서 비용이 미미하고 회원이 파일럿뿐이라 감수.
-- 성공한 파싱만 센다: 인증 단계는 peek만, 통합 라우트가 결과가 있을 때 consume한다.
create table if not exists public.free_parse_quota (
  device_id  text primary key,
  used       int  not null default 0,
  created_at timestamptz not null default now(),
  last_at    timestamptz
);
alter table public.free_parse_quota enable row level security;
-- RLS 정책 없음 = 클라이언트(anon/authenticated) 접근 불가. service role만 RPC로 만진다.

-- 남은 횟수 (없으면 p_limit). 소비하지 않는다.
create or replace function public.peek_free_parse(p_device text, p_limit int)
returns int language sql security definer set search_path = public as $$
  select greatest(p_limit - coalesce((select used from public.free_parse_quota where device_id = p_device), 0), 0)
$$;

-- 1회 소비. 남은 횟수를 돌려준다(소비 후). 이미 다 썼으면 -1.
create or replace function public.consume_free_parse(p_device text, p_limit int)
returns int language plpgsql security definer set search_path = public as $$
declare v_used int;
begin
  insert into public.free_parse_quota (device_id, used, last_at) values (p_device, 0, now())
    on conflict (device_id) do nothing;
  select used into v_used from public.free_parse_quota where device_id = p_device for update;
  if v_used >= p_limit then return -1; end if;
  update public.free_parse_quota set used = v_used + 1, last_at = now() where device_id = p_device;
  return p_limit - (v_used + 1);
end $$;

revoke all on function public.peek_free_parse(text, int) from public, anon, authenticated;
revoke all on function public.consume_free_parse(text, int) from public, anon, authenticated;
