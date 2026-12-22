import type { WelcomeLang } from '../../welcome/welcome.content'

// 추천 링크 페이지 문구. {id}는 추천 ID 자리. 줄바꿈(\n)은 화면에서도 그대로 나뉜다.
export type InviteContent = {
  title: string
  sub: string
  step1: string; get: string; getNote: string
  step2: string; open: string; openNote: string
  foot: string
}

export const INVITE: Record<WelcomeLang, InviteContent> = {
  en: {
    title: 'A friend invited you\nto AirLog10',
    sub: 'A logbook app for pilots.\nStart the yearly plan with 3 months free.',
    step1: 'Step 1', get: 'Get 3 months free',
    getNote: 'When the App Store opens, redeem the code and install the app.',
    step2: 'Step 2', open: 'Open in the app',
    openNote: 'After installing, come back here and tap this. The referral ID {id} is filled in for you.',
    foot: 'For new subscribers. After the free period,\nthe yearly plan is charged automatically.\nYou can cancel anytime before then.',
  },
  ko: {
    title: '친구가 AirLog10에\n초대했어요',
    sub: '조종사를 위한 로그북 앱이에요.\n연간 구독을 3개월 무료로 시작하세요.',
    step1: '1단계', get: '3개월 무료 받기',
    getNote: 'App Store가 열리면 코드를 사용하고 앱을 설치하세요.',
    step2: '2단계', open: '앱에서 열기',
    openNote: '설치한 뒤 여기로 돌아와 누르면 추천 ID {id}가 자동으로 들어가요.',
    foot: '처음 구독하는 분만 받을 수 있어요.\n무료 기간이 끝나면 연간 구독료가 자동으로 결제돼요.\n그 전에 언제든 해지할 수 있어요.',
  },
  th: {
    title: 'เพื่อนชวนคุณ\nมาใช้ AirLog10',
    sub: 'แอปสมุดบันทึกการบินสำหรับนักบิน\nเริ่มแพ็กเกจรายปีฟรี 3 เดือน',
    step1: 'ขั้นตอนที่ 1', get: 'รับฟรี 3 เดือน',
    getNote: 'เมื่อ App Store เปิดขึ้น ให้ใช้โค้ดแล้วติดตั้งแอป',
    step2: 'ขั้นตอนที่ 2', open: 'เปิดในแอป',
    openNote: 'ติดตั้งแล้วกลับมาที่หน้านี้และแตะปุ่มนี้ ระบบจะกรอก ID {id} ให้อัตโนมัติ',
    foot: 'สำหรับผู้สมัครใหม่เท่านั้น\nเมื่อหมดช่วงฟรี ระบบจะเรียกเก็บค่าแพ็กเกจรายปีโดยอัตโนมัติ\nยกเลิกได้ทุกเมื่อก่อนหน้านั้น',
  },
}
