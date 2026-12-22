import type { SessionStore } from "./session-store";

// 웹: 서버 세션 토큰과 계정 삭제 신청 기록을 localStorage 에 둔다. 웹 빌드는 개발과 시험에만 쓴다.

const TOKEN_KEY = "nuno.session-token";
const DELETION_KEY = "nuno.deletion-request";
/** 이 세션에서 열려 있던 2차 출시 화면. 토큰을 지울 때 함께 지운다 */
const OPEN_SCREENS_KEY = "nuno.open-screens";
/** 시험 로그인 subject. 브라우저마다 한 번 만들고 로그아웃해도 남겨 같은 사용자로 다시 들어온다 */
const DEV_SUBJECT_KEY = "nuno.dev-subject";
/** 마지막으로 결제 창을 연 시각(ISO). 앱을 켤 때 구매 대조를 부를지 정한다. 로그아웃해도 남긴다 */
const PURCHASE_ATTEMPT_KEY = "nuno.purchase-attempt-at";
/** 간편 가입 시험 토큰의 subject. 브라우저마다 한 번 만들고 「앱 초기화」 와 로그아웃이 지우지 않는다 */
const SOCIAL_SUBJECT_KEY = "nuno.social-dev-subject";

export type { SessionStore };

export const sessionStore: SessionStore = {
  read: () => Promise.resolve(localStorage.getItem(TOKEN_KEY)),
  write: (token) => Promise.resolve(localStorage.setItem(TOKEN_KEY, token)),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(OPEN_SCREENS_KEY);
    return Promise.resolve();
  },
  readOpenScreens: () => localStorage.getItem(OPEN_SCREENS_KEY),
  writeOpenScreens: (text) =>
    Promise.resolve(
      text === null
        ? localStorage.removeItem(OPEN_SCREENS_KEY)
        : localStorage.setItem(OPEN_SCREENS_KEY, text),
    ),
  devSubject() {
    let subject = localStorage.getItem(DEV_SUBJECT_KEY);
    if (!subject) {
      subject = `web-${crypto.randomUUID()}`;
      localStorage.setItem(DEV_SUBJECT_KEY, subject);
    }
    return subject;
  },
  readPurchaseAttemptAt: () => Promise.resolve(localStorage.getItem(PURCHASE_ATTEMPT_KEY)),
  writePurchaseAttemptAt: (at) => Promise.resolve(localStorage.setItem(PURCHASE_ATTEMPT_KEY, at)),
  clearDevSubject: () => Promise.resolve(localStorage.removeItem(DEV_SUBJECT_KEY)),
  socialSubject() {
    let subject = localStorage.getItem(SOCIAL_SUBJECT_KEY);
    if (!subject) {
      subject = `web-${crypto.randomUUID()}`;
      localStorage.setItem(SOCIAL_SUBJECT_KEY, subject);
    }
    return subject;
  },
  readDeletionRecord: () => Promise.resolve(localStorage.getItem(DELETION_KEY)),
  writeDeletionRecord: (text) => Promise.resolve(localStorage.setItem(DELETION_KEY, text)),
  clearDeletionRecord: () => Promise.resolve(localStorage.removeItem(DELETION_KEY)),
};
