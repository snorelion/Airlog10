import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { LANG_COOKIE } from '@/lib/i18n/core'
import { cleanCode, Referral } from '@/lib/referral'
import { createAdminClient } from '@/lib/supabase-admin'
import { langFromQuery, resolveWelcomeLang } from '../../welcome/welcome.content'
import { INVITE } from './invite.content'
import InviteClient from './InviteClient'

// 추천 링크 /r/K7M2QX — 친구가 처음 보는 화면 (2026-12-22).
// 그 ID가 정말 있는지는 여기서 말하지 않는다. 방문도 기록하지 않는다.
export const dynamic = 'force-dynamic'

type Props = { params: { id: string }; searchParams?: { lang?: string | string[] } }

/// 카톡·라인의 미리보기 카드는 영어로 고정 (이유는 app/welcome/page.tsx)
export function generateMetadata({ searchParams }: Props): Metadata {
  const t = INVITE[langFromQuery(searchParams?.lang) ?? 'en']
  const title = t.title.replace('\n', ' '), description = t.sub.replace('\n', ' ')
  return { title, description, robots: { index: false }, openGraph: { title, description, type: 'website', images: ['/icons/icon-512.png'] }, twitter: { card: 'summary', title, description } }
}

async function friendCode(): Promise<string | null> {
  try {
    const db = createAdminClient({ noStore: true })
    const [prod, test] = await Promise.all([new Referral(db, 'prod').settings(), new Referral(db, 'sandbox').settings()])
    return prod.open || test.open ? prod.friendCode : null
  } catch (err) {
    console.error('[invite page]', err instanceof Error ? err.message : 'unknown')
    return null
  }
}

export default async function InvitePage({ params, searchParams }: Props) {
  const id = cleanCode(params.id)
  const code = id && (await friendCode())
  // 잘못된 링크거나 프로그램을 멈췄으면 앱 소개로
  if (!id || !code) redirect('/welcome')
  const lang = langFromQuery(searchParams?.lang) ??
    resolveWelcomeLang(cookies().get(LANG_COOKIE)?.value, headers().get('accept-language'))
  return <InviteClient id={id} code={code} initial={lang} />
}
