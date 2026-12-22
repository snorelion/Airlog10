import type { WelcomeLang } from '../../welcome/welcome.content'

// 추천 링크 페이지 문구. *별표* 사이는 굵게. 줄바꿈(\n)은 화면에서도 그대로 나뉜다.
// 큰 버튼은 하나다 (12-22 라이언님): 그 버튼이 추천 ID를 복사하고, 앱이 처음 켜질 때 물으면 Paste로 넣는다.
// after의 질문·버튼 이름은 앱 화면(FriendInviteSheet.swift, 언제나 영어)과 글자까지 같아야 한다.
export type InviteContent = {
  title: string
  sub: string
  get: string; getNote: string
  afterTitle: string; after: string[]
  idLabel: string; idNote: string
  openHint: string; open: string
  foot: string
}

export const INVITE: Record<WelcomeLang, InviteContent> = {
  en: {
    title: 'A friend invited you\nto AirLog10',
    sub: 'A logbook app for pilots.\nStart the yearly plan with 3 months free.',
    get: 'Get 3 months free',
    getNote: 'When the App Store opens, redeem the code and install the app.',
    afterTitle: 'After installing',
    after: ['Open AirLog10.', 'When it asks “Did a friend invite you?”, tap *Paste*.', 'Tap *Confirm* and you’re done.'],
    idLabel: 'Referral ID', idNote: 'Copied when you tap the button above.',
    openHint: 'Already have the app, or it didn’t ask?', open: 'Open in the app',
    foot: 'For new subscribers. After the free period,\nthe yearly plan is charged automatically.\nYou can cancel anytime before then.',
  },
  ko: {
    title: '친구가 AirLog10에\n초대했어요',
    sub: '조종사를 위한 로그북 앱이에요.\n연간 구독을 3개월 무료로 시작하세요.',
    get: '3개월 무료 받기',
    getNote: 'App Store가 열리면 코드를 사용하고 앱을 설치하세요.',
    afterTitle: '설치한 뒤',
    after: ['AirLog10을 열어요.', '“Did a friend invite you?”가 나오면 *Paste*를 눌러요.', '*Confirm*을 누르면 끝이에요.'],
    idLabel: '추천 ID', idNote: '위 버튼을 누르면 자동으로 복사돼요.',
    openHint: '앱이 이미 있거나, 앱이 묻지 않았나요?', open: '앱에서 열기',
    foot: '처음 구독하는 분만 받을 수 있어요.\n무료 기간이 끝나면 연간 구독료가 자동으로 결제돼요.\n그 전에 언제든 해지할 수 있어요.',
  },
  th: {
    title: 'เพื่อนชวนคุณ\nมาใช้ AirLog10',
    sub: 'แอปสมุดบันทึกการบินสำหรับนักบิน\nเริ่มแพ็กเกจรายปีฟรี 3 เดือน',
    get: 'รับฟรี 3 เดือน',
    getNote: 'เมื่อ App Store เปิดขึ้น ให้ใช้โค้ดแล้วติดตั้งแอป',
    afterTitle: 'หลังติดตั้งแล้ว',
    after: ['เปิดแอป AirLog10', 'เมื่อเห็น “Did a friend invite you?” ให้แตะ *Paste*', 'แตะ *Confirm* เป็นอันเสร็จ'],
    idLabel: 'Referral ID', idNote: 'คัดลอกให้อัตโนมัติเมื่อแตะปุ่มด้านบน',
    openHint: 'มีแอปอยู่แล้ว หรือแอปไม่ถาม?', open: 'เปิดในแอป',
    foot: 'สำหรับผู้สมัครใหม่เท่านั้น\nเมื่อหมดช่วงฟรี ระบบจะเรียกเก็บค่าแพ็กเกจรายปีโดยอัตโนมัติ\nยกเลิกได้ทุกเมื่อก่อนหน้านั้น',
  },
}
