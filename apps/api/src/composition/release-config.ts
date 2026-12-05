// 출시 설정(NUNO_RELEASE=1) 판정. API 와 worker 가 시작할 때 부르고, 오류가 하나라도 있으면 시작하지 않는다.
// 출시용 서버에는 시험 계정 로그인, 시험 골드 지급, 가짜 공급사 모드, 가짜 구매 기록이 없어야 한다.

type Env = Readonly<Record<string, string | undefined>>;

/** worker 에 꽂은 어댑터가 가짜인지 실제 업체 것인지. */
export type AdapterKind = "fake" | "real";

/** 간편 가입 검증기: 실제 어댑터, 가짜(개발 주소), 키가 없어 꽂지 않음. */
export type SocialAuthKind = AdapterKind | "none";

export type ReleaseTarget =
  | { role: "api"; imageCheck: AdapterKind; kakao: SocialAuthKind; google: SocialAuthKind }
  | { role: "worker"; provider: AdapterKind; imageCheck: AdapterKind };

export const isRelease = (env: Env): boolean => env.NUNO_RELEASE === "1";

const present = (value: string | undefined): boolean => (value ?? "").trim().length > 0;

// 출시용 주소로 볼 수 없는 호스트 끝자리. 로컬, 사내망, 예약된 시험 이름이다.
const LOCAL_SUFFIXES = [".localhost", ".local", ".test", ".internal", ".invalid", ".lan"];
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * 출시 빌드와 출시용 서버가 쓰는 API 주소가 출시용인지 본다. 오류가 없으면 빈 배열이다.
 * https 이고, 점이 든 공개 호스트 이름이어야 한다. IP 주소, localhost, 사내망 이름은 출시용이 아니다.
 */
export function releaseApiUrlErrors(value: string | undefined): string[] {
  if (!present(value)) return ["출시 API 주소가 없다"];
  let url: URL;
  try {
    url = new URL((value ?? "").trim());
  } catch {
    return [`출시 API 주소가 주소 꼴이 아니다: ${value}`];
  }
  const errors: string[] = [];
  if (url.protocol !== "https:") errors.push(`출시 API 주소가 https 가 아니다: ${url.protocol}`);
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.startsWith("[") ||
    IPV4.test(host) ||
    !host.includes(".") ||
    LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    errors.push(`출시 API 주소가 공개 호스트 이름이 아니다: ${host}`);
  }
  if (url.username || url.password) errors.push("출시 API 주소에 계정 정보가 들어 있다");
  return errors;
}

/**
 * 출시 설정으로 띄울 때 막아야 할 설정을 찾는다. NUNO_RELEASE 가 1 이 아니면 판정하지 않고 빈 배열이다.
 * - API, worker 공통: NUNO_DEV_ROUTES 가 있으면 개발 전용 주소와 가짜 구매 기록이 켜진다.
 *   결과 사진 저장소가 R2(NUNO_STORAGE=r2)여야 한다. 출시용 서버 디스크에는 사진을 두지 않는다.
 * - API: 공유 링크와 서명 주소의 앞부분(NUNO_PUBLIC_API_URL)이 출시용 주소여야 한다.
 *   트윈 사진 올리기에 실제 이미지 검사 어댑터가 있어야 한다.
 *   카카오(KAKAO_APP_ID), Google(GOOGLE_CLIENT_IDS) 로그인에 실제 검증기가 있어야 한다. 가짜는 받지 않는다.
 * - worker: 실제 생성 공급사와 실제 출력 검사 어댑터가 있어야 하고, 가짜 결과 그림을 쓰지 않는다.
 */
export function releaseConfigErrors(env: Env, target: ReleaseTarget): string[] {
  if (!isRelease(env)) return [];
  const errors: string[] = [];
  if (present(env.NUNO_DEV_ROUTES)) {
    errors.push(
      "NUNO_DEV_ROUTES 가 있다. 출시 설정에서는 시험 계정 로그인, 시험 골드 지급, 가짜 공급사 선택, 가짜 구매 주소를 달지 않는다",
    );
  }
  if ((env.NUNO_STORAGE ?? "").trim() !== "r2") {
    errors.push(
      "NUNO_STORAGE 가 r2 가 아니다. 출시 설정에서는 결과 사진을 로컬 폴더가 아닌 R2 비공개 버킷에 둔다",
    );
  }
  if (target.role === "api") {
    for (const error of releaseApiUrlErrors(env.NUNO_PUBLIC_API_URL)) {
      errors.push(`NUNO_PUBLIC_API_URL: ${error}`);
    }
    if (target.imageCheck !== "real")
      errors.push("API 에 트윈 사진 올리기의 실제 이미지 검사 어댑터가 없다(가짜 검사)");
    const social = [
      ["카카오", "KAKAO_APP_ID", target.kakao],
      ["Google", "GOOGLE_CLIENT_IDS", target.google],
    ] as const;
    for (const [name, key, kind] of social) {
      if (kind === "none") errors.push(`${key} 가 없다. ${name} 로그인의 실제 검증기가 없다`);
      if (kind === "fake") errors.push(`${name} 로그인에 가짜 검증기를 꽂았다(개발 주소)`);
    }
    return errors;
  }
  if (target.provider !== "real")
    errors.push("worker 에 실제 생성 공급사 어댑터가 없다(가짜 공급사)");
  if (target.imageCheck !== "real")
    errors.push("worker 에 실제 출력 검사 어댑터가 없다(가짜 검사)");
  if (present(env.NUNO_FAKE_RESULT_IMAGE)) {
    errors.push(
      "NUNO_FAKE_RESULT_IMAGE 가 있다. 가짜 공급사 결과 그림은 출시 설정에서 쓰지 않는다",
    );
  }
  return errors;
}

/** 오류를 남기고 프로세스를 끝낸다. 시작점(main.ts, worker.ts)만 부른다. */
export function stopOnReleaseConfigErrors(errors: readonly string[], role: string): void {
  if (errors.length === 0) return;
  console.error(`출시 설정(NUNO_RELEASE=1)으로 ${role} 를 시작하지 않는다:`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
