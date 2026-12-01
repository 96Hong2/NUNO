import { deleteItemAsync, getItemAsync, setItemAsync } from "expo-secure-store";

// 서버 세션 토큰과 계정 삭제 신청 기록을 기기 보안 저장소(iOS 키체인, 안드로이드 키스토어)에 둔다.
// 웹은 session-store.web.ts 다.

const TOKEN_KEY = "nuno.session-token";
const DELETION_KEY = "nuno.deletion-request";

export interface SessionStore {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  clear(): Promise<void>;
  /** 시험 로그인 subject. 웹 개발 빌드에서만 있고 기기에서는 null 이다 */
  devSubject(): string | null;
  /** 시험 로그인 subject 를 지운다. 다음 시험 로그인은 새 사용자다. 기기에서는 할 일이 없다 */
  clearDevSubject(): Promise<void>;
  /** 계정 삭제 신청 기록(글 하나). 없으면 null */
  readDeletionRecord(): Promise<string | null>;
  writeDeletionRecord(text: string): Promise<void>;
  clearDeletionRecord(): Promise<void>;
}

export const sessionStore: SessionStore = {
  read: () => getItemAsync(TOKEN_KEY),
  write: (token) => setItemAsync(TOKEN_KEY, token),
  clear: () => deleteItemAsync(TOKEN_KEY),
  devSubject: () => null,
  clearDevSubject: () => Promise.resolve(),
  readDeletionRecord: () => getItemAsync(DELETION_KEY),
  writeDeletionRecord: (text) => setItemAsync(DELETION_KEY, text),
  clearDeletionRecord: () => deleteItemAsync(DELETION_KEY),
};
