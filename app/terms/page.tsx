import Link from 'next/link'
import { cookies, headers } from 'next/headers'
import { LANG_COOKIE, resolveLang } from '@/lib/i18n/core'

// 법적 문서는 문서 단위로 둔다 — 자세한 이유는 app/privacy/page.tsx 주석 참고.

export const metadata = { title: 'Terms of Service · AirLog10' }

const CONTACT = 'support_air@bjjlog10.com'
const UPDATED = '2026-12-29'

export default function TermsPage() {
  const lang = resolveLang(cookies().get(LANG_COOKIE)?.value, headers().get('accept-language'))
  return lang === 'ko' ? <TermsKo /> : <TermsEn />
}

function Shell({ back, title, children }: { back: string; title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-app-text">
      <Link href="/welcome" className="text-sm text-app-accent">{back}</Link>
      <h1 className="mt-4 text-2xl font-bold">{title}</h1>
      <p className="mt-1 text-sm text-app-hint">Last updated: {UPDATED}</p>
      <div className="mt-6 space-y-6 text-sm leading-relaxed text-app-sub">{children}</div>
    </main>
  )
}

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="font-semibold text-app-text">{children}</h2>
}

function TermsEn() {
  return (
    <Shell back="← Back" title="Terms of Service">
      <section>
        <H>1. About the Service</H>
        <p className="mt-1">
          AirLog10 is a personal logbook tool that helps pilots record and organise their own flights.
        </p>
      </section>
      <section>
        <H>2. No account · your data</H>
        <p className="mt-1">
          AirLog10 has no account. Your logbook lives on your device and, if you turn it on, in your own iCloud.
          Keeping iCloud on or making backups is your responsibility; we cannot recover data from a lost or
          erased device. Subscriptions are purchased and managed through Apple.
        </p>
      </section>
      <section>
        <H>3. Accuracy and official records</H>
        <p className="mt-1">
          This is a personal record-keeping aid. You are responsible for the accuracy of what you enter.
          For proof of flight experience, or for any decision about regulatory compliance — flight time
          limits, recency, currency and the like — always use the official records held by your operator
          or your regulator. Figures and warnings shown in the app are for reference only.
        </p>
      </section>
      <section>
        <H>4. Weather and aeronautical information</H>
        <p className="mt-1">
          Weather (METAR / TAF) and airport data shown in the app come from public sources and are provided
          for convenience only. They are <b>not an official briefing</b> and must never be used as the sole
          basis for a flight decision. Always obtain your briefing through your operator or the official
          government channels. Cached data may be out of date; the app shows when it was last received. ATIS text is
          shown for reference only and is not for operational use. It may be delayed, incomplete or unavailable.
          Departure gates come from the airports&apos; public flight lists and can change at any time. Always check
          the airport screens. Gate data sources: Incheon International Airport Corporation and Korea Airports
          Corporation (data.go.kr) for Korea, and the Transport Data eXchange (TDX) of Taiwan&apos;s Ministry of
          Transportation and Communications for Taiwan (資料來源：交通部運輸資料流通服務平臺).
        </p>
      </section>
      <section>
        <H>5. Invite friends</H>
        <p className="mt-1">
          Monthly and yearly subscribers can create an invite link. You earn three free months when a friend enters your
          ID within 14 days of first getting AirLog10 and before paying for it, and then pays for the yearly plan within
          12 months. There is no limit on how many friends you can invite or how many free months you can earn. Nothing
          is earned if your friend leaves without paying, or gets a refund before you take the free months.
        </p>
        <p className="mt-2">
          Free months are given as an Apple subscription offer, three months at a time, starting on your next billing
          date. If you have earned more, take the next three months in the app before the current ones end. Otherwise
          your subscription renews at its regular price until you cancel. Free months have no cash value and cannot be
          transferred. You may not invite yourself. We may change or end the program at any time; free months you have
          already earned stay yours unless they were earned by abuse.
        </p>
      </section>
      <section>
        <H>6. Limitation of liability</H>
        <p className="mt-1">
          The Service is provided &ldquo;as is&rdquo;. To the extent permitted by law, the operator is not liable
          for loss of data or for any damage arising from interruption of the Service. Please export a CSV
          backup regularly to keep your own copy of anything important.
        </p>
      </section>
      <section>
        <H>7. Changes</H>
        <p className="mt-1">
          These terms may change. We will announce any significant change in the app. Questions can be sent
          to <a href={`mailto:${CONTACT}`} className="text-app-accent underline">{CONTACT}</a>.
        </p>
      </section>
    </Shell>
  )
}

function TermsKo() {
  return (
    <Shell back="← 돌아가기" title="이용약관">
      <section>
        <H>1. 서비스 소개</H>
        <p className="mt-1">AirLog10은 조종사가 비행 기록을 저장·관리하는 개인용 로그북 도구입니다.</p>
      </section>
      <section>
        <H>2. 계정 없음 · 데이터</H>
        <p className="mt-1">
          AirLog10에는 계정이 없습니다. 로그북은 기기에, 켜 두었다면 본인의 iCloud에 저장됩니다. iCloud를 켜 두거나
          백업을 만드는 것은 사용자의 몫이며, 분실·초기화된 기기의 데이터는 복구해 드릴 수 없습니다. 구독은 Apple을
          통해 구매·관리합니다.
        </p>
      </section>
      <section>
        <H>3. 데이터의 정확성 · 공식 기록</H>
        <p className="mt-1">
          본 서비스는 개인 기록 보조 도구이며, 입력된 데이터의 정확성은 사용자 책임입니다. 공식
          비행경력증명이나 규정 준수(비행시간 한도·기량유지 등)의 판단 근거로는 반드시 소속
          항공사·감독기관의 공식 기록을 사용하세요. 앱이 표시하는 통계·경고는 참고용입니다.
        </p>
      </section>
      <section>
        <H>4. 기상·항공 정보</H>
        <p className="mt-1">
          앱에 표시되는 기상(METAR / TAF)과 공항 정보는 공개 자료를 편의상 보여주는 것으로,
          <b> 공식 브리핑이 아닙니다.</b> 비행 판단의 유일한 근거로 삼아서는 안 되며, 브리핑은 반드시
          소속 항공사나 정부 공식 채널을 통해 받으세요. 저장된 자료는 오래된 것일 수 있으며, 앱은
          마지막으로 받은 시각을 함께 표시합니다. ATIS 원문은 참고용이며 실제 운항에 사용할 수 없습니다.
          늦거나 빠진 내용이 있을 수 있고, 제공이 중단될 수도 있습니다. 출발 게이트는 공항이 공개한 운항 목록에서
          가져오며 언제든 바뀔 수 있으니, 공항 안내 화면을 꼭 확인하세요.
        </p>
      </section>
      <section>
        <H>5. 친구 초대</H>
        <p className="mt-1">
          월간·연간 구독자는 초대 링크를 만들 수 있습니다. 친구가 AirLog10을 처음 받은 지 14일 이내, 결제하기 전에 추천
          ID를 넣고 12개월 안에 연간 요금을 결제하면 3개월 무료를 한 번 드립니다. 초대할 수 있는 친구 수와 받을 수 있는
          무료 개월 수에는 한도가 없습니다. 친구가 결제하지 않고 그만두거나, 무료 개월을 받기 전에 환불하면 드리지
          않습니다.
        </p>
        <p className="mt-2">
          무료 개월은 Apple 구독 혜택으로 한 번에 3개월씩, 다음 결제일부터 적용됩니다. 보상이 더 있으면 지금 무료
          기간이 끝나기 전에 앱에서 다음 3개월을 받아 주세요. 받지 않으면 해지할 때까지 원래 요금으로 자동 갱신됩니다. 현금으로 바꾸거나 양도할 수 없으며, 자기 자신을 추천할 수 없습니다. 프로그램은
          언제든 바뀌거나 끝날 수 있지만, 부정하게 얻은 경우가 아니라면 이미 얻은 무료 개월은 그대로 유지됩니다.
        </p>
      </section>
      <section>
        <H>6. 책임의 한계</H>
        <p className="mt-1">
          서비스는 &ldquo;있는 그대로&rdquo; 제공되며, 데이터 손실·서비스 중단으로 인한 손해에 대해
          운영자는 법이 허용하는 범위에서 책임을 지지 않습니다. 중요한 데이터는 CSV 내보내기로
          정기 백업하시기를 권장합니다.
        </p>
      </section>
      <section>
        <H>7. 변경</H>
        <p className="mt-1">
          약관은 필요 시 변경될 수 있으며, 중요한 변경은 앱 내에서 안내합니다. 문의는{' '}
          <a href={`mailto:${CONTACT}`} className="text-app-accent underline">{CONTACT}</a> 로 보내주세요.
        </p>
      </section>
    </Shell>
  )
}
