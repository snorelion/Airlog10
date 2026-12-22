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

  const choose = (next: WelcomeLang) => {
    setLang(next)
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`
  }
  // 앱이 처음 켜질 때 묻는다 — 거기서 "Paste" 한 번으로 넣는다. 복사가 막힌 브라우저면 화면에 적힌 ID를 직접 쓴다.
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

        <a href={`https://apps.apple.com/redeem?ctx=offercodes&id=${APP_ID}&code=${encodeURIComponent(code)}`} onClick={copy}
          className="mt-7 block rounded-2xl bg-app-btn py-4 text-center text-[18px] font-semibold text-white transition hover:opacity-90">
          {t.get}
        </a>
        <p className="mt-3 text-[14px] leading-relaxed text-app-sub">{t.getNote}</p>

        <section className="mt-6 rounded-2xl border border-app-line bg-app-surface p-5 text-left">
          <h2 className="text-[14px] font-semibold text-app-accent">{t.afterTitle}</h2>
          <ol className="mt-3 space-y-3">
            {t.after.map((line, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-6">
                <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-app-accent-soft text-[13px] font-semibold text-app-accent">{i + 1}</span>
                <span className="min-w-0"><Bold text={line} /></span>
              </li>
            ))}
          </ol>
          <div className="mt-4 border-t border-app-line pt-4">
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-[14px] text-app-sub">{t.idLabel}</span>
              <b className="select-all text-[17px] font-semibold tracking-[0.12em]">{id}</b>
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-app-sub">{t.idNote}</p>
          </div>
        </section>

        <p className="mt-5 text-[14px] leading-relaxed text-app-sub">
          {t.openHint}
          <a href={`airlog10://refer/${id}`} onClick={copy}
            className="block py-2 font-semibold text-app-accent underline underline-offset-4">{t.open}</a>
        </p>

        <p className="mt-4 whitespace-pre-line text-[13px] leading-relaxed text-app-sub">{t.foot}</p>
      </main>
    </div>
  )
}

/// *별표* 사이를 굵게
function Bold({ text }: { text: string }) {
  return <>{text.split('*').map((part, i) => (i % 2 ? <b key={i} className="font-semibold">{part}</b> : part))}</>
}
