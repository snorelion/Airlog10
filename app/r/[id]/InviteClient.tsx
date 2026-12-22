'use client'

import { useState } from 'react'
import Image from 'next/image'
import { LANG_COOKIE } from '@/lib/i18n/core'
import { WELCOME_LANGS, type WelcomeLang } from '../../welcome/welcome.content'
import { INVITE } from './invite.content'

const APP_ID = '6797071320'

export default function InviteClient({ id, code, initial }: { id: string; code: string; initial: WelcomeLang }) {
  const [lang, setLang] = useState<WelcomeLang>(initial)
  const t = INVITE[lang]
  const [before, after] = t.openNote.split('{id}')

  const choose = (next: WelcomeLang) => {
    setLang(next)
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
  }
  // 앱을 바로 켠 사람도 "Paste" 한 번으로 넣을 수 있게. 복사가 막힌 브라우저면 ID가 화면에 적혀 있다.
  const copy = () => { navigator.clipboard?.writeText(id).catch(() => {}) }

  return (
    <div lang={lang} className="min-h-screen bg-app-bg text-app-text">
      <header className="border-b border-app-line/70">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-5">
          <span className="select-none text-[19px] font-bold tracking-tight text-app-accent">
            AirLog<span className="text-app-text">10</span>
          </span>
          <nav className="flex items-center gap-0.5 rounded-full border border-app-line bg-app-surface p-0.5">
            {WELCOME_LANGS.map(({ code: c, label }) => (
              <button key={c} type="button" onClick={() => choose(c)} aria-current={c === lang ? 'true' : undefined}
                className={'rounded-full px-2.5 py-1 text-[13px] transition ' +
                  (c === lang ? 'bg-app-accent-soft font-semibold text-app-accent' : 'text-app-sub hover:text-app-text')}>
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-md px-5 pb-12 pt-7 text-center">
        <Image src="/icons/icon-192.png" alt="" width={84} height={84} priority
          className="mx-auto rounded-[19px] shadow-lg shadow-air-900/15" />
        <h1 className="mt-5 whitespace-pre-line text-[28px] font-bold leading-[1.28] tracking-tight">{t.title}</h1>
        <p className="mt-3.5 whitespace-pre-line text-[16px] leading-relaxed text-app-sub">{t.sub}</p>

        <Step label={t.step1}>
          <a href={`https://apps.apple.com/redeem?ctx=offercodes&id=${APP_ID}&code=${encodeURIComponent(code)}`} onClick={copy}
            className="block rounded-2xl bg-app-btn py-3.5 text-center text-[17px] font-semibold text-white transition hover:opacity-90">
            {t.get}
          </a>
          <p className="mt-3 text-[14px] leading-relaxed text-app-sub">{t.getNote}</p>
        </Step>
        <Step label={t.step2}>
          <a href={`airlog10://refer/${id}`} onClick={copy}
            className="block rounded-2xl border-[1.5px] border-app-accent py-3.5 text-center text-[17px] font-semibold text-app-accent transition hover:bg-app-accent-soft">
            {t.open}
          </a>
          <p className="mt-3 text-[14px] leading-relaxed text-app-sub">
            {before}<b className="select-all font-semibold tracking-wide text-app-text">{id}</b>{after}
          </p>
        </Step>

        <p className="mt-5 whitespace-pre-line text-[13px] leading-relaxed text-app-sub">{t.foot}</p>
      </main>
    </div>
  )
}

function Step({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 rounded-2xl border border-app-line bg-app-surface p-5 text-left first-of-type:mt-7">
      <p className="mb-2.5 text-[14px] font-semibold text-app-accent">{label}</p>
      {children}
    </section>
  )
}
