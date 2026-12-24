import Link from 'next/link'
import { cookies, headers } from 'next/headers'
import { LANG_COOKIE, resolveLang } from '@/lib/i18n/core'

// 3.0(2026-09-06): 계정이 없다 — 비행 기록은 서버에 없다. 서버에 남는 것은 추천 프로그램 기록뿐이다(2026-12-22, migrations/012).
// 법적 문서는 문장 단위로 쪼개 사전에 넣지 않는다 — 문단이 길고 언어마다 문장을
// 나누는 방식이 달라서, 통째로 나란히 두고 검토할 수 있어야 유지보수가 된다.
// 애플 심사도 이 문서를 영문으로 읽는다.

export const metadata = { title: 'Privacy Policy · AirLog10' }

// 문의처 — 애플은 개인정보처리방침에 실제 연락 수단을 요구한다.
// (Namecheap 포워딩: support_air → snorelion@gmail.com)
const CONTACT = 'support_air@bjjlog10.com'
const UPDATED = '2026-12-22'

export default function PrivacyPage() {
  const lang = resolveLang(cookies().get(LANG_COOKIE)?.value, headers().get('accept-language'))
  return lang === 'ko' ? <PrivacyKo /> : <PrivacyEn />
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

function PrivacyEn() {
  return (
    <Shell back="← Back" title="Privacy Policy">
      <section>
        <H>1. What we store</H>
        <p className="mt-1">
          Nothing about your flights is on our servers. AirLog10 has no account. Your logbook — flights, roster,
          expiries, and crew, airport and aircraft notes — is stored on your device and, if iCloud is on, in your own
          private iCloud (Apple CloudKit). The operator cannot see it. Our server keeps a small record only if you use
          Invite friends (section 4).
        </p>
      </section>
      <section>
        <H>2. Files you import</H>
        <p className="mt-1">
          When you import a company logbook or roster file, the file is sent to our parser (hosted on Vercel) to be
          read and is not stored after the response. The request carries your App Store transaction signature to
          confirm a subscription; no personal identifier is sent or kept.
        </p>
      </section>
      <section>
        <H>3. Subscriptions</H>
        <p className="mt-1">Handled by Apple. We never receive your card or billing details.</p>
      </section>
      <section>
        <H>4. Invite friends</H>
        <p className="mt-1">
          If you create an invite link or enter a friend&rsquo;s ID, our server keeps: a one-way code made from the
          number the App Store gives your copy of AirLog10; your random link ID; the status and dates of each
          invitation, including when a free period ends; one-way codes for the payment and the free month, so each
          counts only once; and your device&rsquo;s notification address if you turn on reward notifications. We do not
          store names, email addresses, prices or payment details.
        </p>
        <p className="mt-2">
          Apple tells our server when an AirLog10 subscription starts, renews, ends or is refunded. We use this only to
          update invitations and keep nothing about anyone who does not use Invite friends. The person who invited you
          can see the date your free period ends and whether they earned a free month. They never see your name or
          payment details. You can delete this record in the app: More › Invite friends, or Settings › Subscription.
        </p>
      </section>
      <section>
        <H>5. Third parties</H>
        <p className="mt-1">
          Vercel (server hosting), Supabase (database for Invite friends) and Apple (iCloud, App Store, notifications). Airport and weather information comes from public
          sources (OurAirports, aviationweather.gov). ATIS text and departure gates come from our server (hosted on
          Vercel). It sends every app the same full lists, so we do not learn which airports you look at or which
          flight you are on. No advertising and no analytics SDK.
        </p>
      </section>
      <section>
        <H>6. Deletion</H>
        <p className="mt-1">
          Delete the app to remove your data from the device; remove AirLog10 data from iCloud in Settings ›
          [your name] › iCloud › Manage Storage. Export a backup first if you want a copy.
          Accounts from earlier versions (email or Apple sign-in) and their server copies are deleted three months
          after the 3.0 release; write to us to have yours removed sooner.
        </p>
      </section>
      <section>
        <H>7. Contact</H>
        <p className="mt-1">
          For any privacy question, write to <a href={`mailto:${CONTACT}`} className="text-app-accent underline">{CONTACT}</a>.
        </p>
      </section>
    </Shell>
  )
}

function PrivacyKo() {
  return (
    <Shell back="← 돌아가기" title="개인정보처리방침">
      <section>
        <H>1. 저장하는 정보</H>
        <p className="mt-1">
          비행 기록은 서버에 저장하지 않습니다. AirLog10에는 계정이 없습니다. 로그북(비행·로스터·자격 만료·크루/공항/기체
          메모)은 기기에 저장되고, iCloud를 켰다면 본인의 개인 iCloud(Apple CloudKit)에만 복사됩니다. 운영자는 볼 수
          없습니다. 친구 초대를 쓸 때만 서버에 작은 기록이 남습니다(4번).
        </p>
      </section>
      <section>
        <H>2. 가져오는 파일</H>
        <p className="mt-1">
          회사 로그북·로스터 파일을 가져올 때 파일은 파서(Vercel)로 보내져 읽힌 뒤 보관되지 않습니다. 요청에는 구독 확인을
          위한 App Store 거래 서명만 실리며, 개인 식별 정보는 보내지도 보관하지도 않습니다.
        </p>
      </section>
      <section>
        <H>3. 구독</H>
        <p className="mt-1">Apple이 처리합니다. 카드나 청구 정보를 받지 않습니다.</p>
      </section>
      <section>
        <H>4. 친구 초대</H>
        <p className="mt-1">
          초대 링크를 만들거나 친구의 추천 ID를 넣으면 서버에 다음을 보관합니다. App Store가 본인의 AirLog10에 준 번호를
          되돌릴 수 없게 바꾼 값, 무작위 링크 ID, 초대별 상태와 날짜(무료 기간이 끝나는 날 포함), 결제와 무료 한 달을 한
          번씩만 세기 위한 되돌릴 수 없는 값, 보상 알림을 켠 경우 기기의 알림 주소입니다. 이름·이메일·금액·결제 정보는
          저장하지 않습니다.
        </p>
        <p className="mt-2">
          AirLog10 구독이 시작·갱신·종료·환불되면 Apple이 저희 서버에 알려 줍니다. 초대 상태를 바꾸는 데만 쓰며, 친구
          초대를 쓰지 않는 분에 대해서는 아무것도 보관하지 않습니다. 초대한 사람은 무료 기간이 끝나는 날과 무료 한 달을
          받았는지만 볼 수 있고, 이름이나 결제 정보는 볼 수 없습니다. 이 기록은 앱의 More › Invite friends 또는 Settings ›
          Subscription에서 지울 수 있습니다.
        </p>
      </section>
      <section>
        <H>5. 제3자</H>
        <p className="mt-1">
          Vercel(서버 호스팅), Supabase(친구 초대 데이터베이스), Apple(iCloud·App Store·알림). 공항·기상 정보는 공개 데이터(OurAirports, aviationweather.gov)를
          이용합니다. ATIS 원문과 출발 게이트는 저희 서버(Vercel)에서 받습니다. 모든 앱에 전체 목록을 똑같이 보내므로,
          어느 공항을 보는지, 어느 편을 타는지 저희는 알 수 없습니다. 광고·분석 SDK는 없습니다.
        </p>
      </section>
      <section>
        <H>6. 삭제</H>
        <p className="mt-1">
          앱을 지우면 기기에서 삭제되고, iCloud의 AirLog10 데이터는 설정 › [이름] › iCloud › 저장 공간 관리에서 지울 수
          있습니다. 사본이 필요하면 먼저 백업하세요. 이전 버전의 계정(이메일/Apple 로그인)과 서버 사본은 3.0 출시 3개월 뒤
          삭제되며, 더 일찍 지우려면 문의해 주세요.
        </p>
      </section>
      <section>
        <H>7. 문의</H>
        <p className="mt-1">
          개인정보 관련 문의는 <a href={`mailto:${CONTACT}`} className="text-app-accent underline">{CONTACT}</a> 로 보내주세요.
        </p>
      </section>
    </Shell>
  )
}
