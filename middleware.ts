import { NextResponse, type NextRequest } from 'next/server'

// 3.0 웹 축소(2026-09-06): 웹에는 계정도 로그북 화면도 없다. 남은 것은 소개(/welcome)·약관·개인정보와
// 앱이 부르는 파싱 API뿐이라 로그인 검사는 사라졌다. 루트와 옛 화면 주소는 전부 소개 페이지로 보낸다
// (앱스토어 지원·마케팅 URL, 옛 홈화면 바로가기, 검색 결과 링크가 여기로 온다).
// API는 라우트가 자체 인증한다 — 파싱은 구독 거래 JWS(lib/app-auth.ts), 계정 삭제는 Bearer(2.5.x 앱).
const LEGACY_PAGES = [
  '/login', '/logbook', '/flights', '/import', '/stats', '/map', '/people',
  '/aircraft', '/airports', '/settings', '/admin',
]

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname
  if (path === '/' || LEGACY_PAGES.some((p) => path === p || path.startsWith(p + '/'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/welcome'
    url.search = ''
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icons|shots|manifest.json|sw.js|api).*)'],
}
