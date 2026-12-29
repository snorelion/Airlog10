-- 014: 대만 게이트 켜기 (2026-12-29) — 교통부 TDX. Vercel에 TDX_CLIENT_ID · TDX_CLIENT_SECRET 을 넣고 배포한 뒤에 실행한다.
-- 끄기: update public.gate_feeds set enabled = false where source = 'tdx';

insert into public.gate_feeds (source) values ('tdx') on conflict (source) do nothing;
