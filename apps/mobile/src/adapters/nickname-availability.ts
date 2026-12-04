import type { NicknameAvailability } from "@nuno/profile";

/** 다른 사람이 쓰는 것으로 정해 둔 닉네임. 서버 확인 주소가 생기면 이 어댑터를 바꾼다. */
const TAKEN_NICKNAMES = new Set(["taken"]);

/** 가짜 닉네임 중복 확인. 서버를 부르지 않는다. */
export const fakeNicknameAvailability: NicknameAvailability = {
  isAvailable: (nickname) => Promise.resolve(!TAKEN_NICKNAMES.has(nickname.toLowerCase())),
};
