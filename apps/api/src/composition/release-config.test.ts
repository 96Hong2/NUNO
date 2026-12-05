import { describe, expect, it } from "vitest";
import { releaseApiUrlErrors, releaseConfigErrors } from "./release-config.ts";

// 기대값은 로드맵 T9 DoD D21, D22, plan_T9 결정 48, plan_T13 D5 에서 가져온다.
// 출시 설정 예시에는 R2 저장소(NUNO_STORAGE=r2)를 함께 넣는다. 빠졌을 때는 따로 본다.
// 주소는 예약된 예시 도메인이다. 실제 출시 주소는 저장소에 두지 않는다.
const RELEASE_URL = "https://api.example.com";
const API = { role: "api", imageCheck: "real", kakao: "real", google: "real" } as const;
const FAKE_WORKER = { role: "worker", provider: "fake", imageCheck: "fake" } as const;
const REAL_WORKER = { role: "worker", provider: "real", imageCheck: "real" } as const;

describe("releaseConfigErrors", () => {
  it("출시 설정만 있고 공개 주소가 출시용이면 API 오류가 없다", () => {
    expect(
      releaseConfigErrors({ NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_PUBLIC_API_URL: RELEASE_URL }, API),
    ).toEqual([]);
  });

  it("출시 설정에 NUNO_DEV_ROUTES=1 이 함께 있으면 API 를 시작하지 않는다", () => {
    const errors = releaseConfigErrors(
      { NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_DEV_ROUTES: "1", NUNO_PUBLIC_API_URL: RELEASE_URL },
      API,
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("NUNO_DEV_ROUTES");
  });

  it("출시 설정 API 에 가짜 이미지 검사를 꽂으면 시작하지 않고, 실제 검사면 오류가 없다", () => {
    const env = { NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_PUBLIC_API_URL: RELEASE_URL };
    const errors = releaseConfigErrors(env, { ...API, imageCheck: "fake" });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("이미지 검사");
    expect(releaseConfigErrors(env, API)).toEqual([]);
  });

  it("출시 설정 API 에 카카오나 Google 실제 검증기가 없으면(키 누락) 시작하지 않는다", () => {
    const env = { NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_PUBLIC_API_URL: RELEASE_URL };
    const kakaoMissing = releaseConfigErrors(env, { ...API, kakao: "none" });
    expect(kakaoMissing).toHaveLength(1);
    expect(kakaoMissing[0]).toContain("KAKAO_APP_ID");
    const googleMissing = releaseConfigErrors(env, { ...API, google: "none" });
    expect(googleMissing).toHaveLength(1);
    expect(googleMissing[0]).toContain("GOOGLE_CLIENT_IDS");
    expect(releaseConfigErrors(env, { ...API, kakao: "none", google: "none" })).toHaveLength(2);
  });

  it("출시 설정 API 에 가짜 카카오, Google 검증기를 꽂으면 시작하지 않는다", () => {
    const env = { NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_PUBLIC_API_URL: RELEASE_URL };
    const errors = releaseConfigErrors(env, { ...API, kakao: "fake", google: "fake" });
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain("카카오 로그인에 가짜 검증기");
    expect(errors.join("\n")).toContain("Google 로그인에 가짜 검증기");
  });

  it("출시 설정 worker 에 실제 생성 공급사와 실제 출력 검사가 없으면 오류다", () => {
    const errors = releaseConfigErrors({ NUNO_RELEASE: "1", NUNO_STORAGE: "r2" }, FAKE_WORKER);
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain("생성 공급사");
    expect(errors.join("\n")).toContain("출력 검사");
  });

  it("출시 설정 worker 에 개발 전용 값이나 가짜 결과 그림이 있으면 실제 어댑터가 있어도 오류다", () => {
    expect(releaseConfigErrors({ NUNO_RELEASE: "1", NUNO_STORAGE: "r2" }, REAL_WORKER)).toEqual([]);
    expect(
      releaseConfigErrors(
        { NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_DEV_ROUTES: "1", NUNO_FAKE_RESULT_IMAGE: "/tmp/a.jpg" },
        REAL_WORKER,
      ),
    ).toHaveLength(2);
  });

  it("출시 설정인데 결과 사진 저장소가 로컬 폴더면 API 와 worker 를 시작하지 않는다", () => {
    for (const storage of [{}, { NUNO_STORAGE: "local" }, { NUNO_STORAGE: " " }]) {
      const env = { NUNO_RELEASE: "1", NUNO_PUBLIC_API_URL: RELEASE_URL, ...storage };
      for (const target of [API, REAL_WORKER]) {
        const errors = releaseConfigErrors(env, target);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("NUNO_STORAGE");
      }
    }
  });

  it("출시 설정이 없으면 판정하지 않는다", () => {
    const dev = { NUNO_DEV_ROUTES: "1", NUNO_PUBLIC_API_URL: "http://localhost:8787" };
    expect(releaseConfigErrors(dev, API)).toEqual([]);
    expect(releaseConfigErrors(dev, FAKE_WORKER)).toEqual([]);
    expect(releaseConfigErrors({ ...dev, NUNO_RELEASE: "0" }, API)).toEqual([]);
  });

  it("출시 설정 API 의 공개 주소가 없거나 로컬 주소면 오류다", () => {
    expect(releaseConfigErrors({ NUNO_RELEASE: "1", NUNO_STORAGE: "r2" }, API)).toHaveLength(1);
    expect(
      releaseConfigErrors({ NUNO_RELEASE: "1", NUNO_STORAGE: "r2", NUNO_PUBLIC_API_URL: "http://localhost:8787" }, API),
    ).toHaveLength(2);
  });
});

describe("releaseApiUrlErrors", () => {
  it("https 공개 호스트 이름은 출시용 주소다", () => {
    expect(releaseApiUrlErrors(RELEASE_URL)).toEqual([]);
    expect(releaseApiUrlErrors("https://nuno-api.example.co.kr/v1")).toEqual([]);
  });

  it.each([
    ["빈 값", undefined],
    ["빈 글자", "  "],
    ["주소 꼴이 아님", "api.example.com"],
    ["http", "http://api.example.com"],
    ["localhost", "https://localhost:8787"],
    ["loopback IP", "https://127.0.0.1"],
    ["사설망 IP", "https://192.168.0.10"],
    ["IPv6", "https://[::1]"],
    ["점 없는 이름", "https://devbox"],
    [".local", "https://mac.local"],
    [".test", "https://api.nuno.test"],
    ["계정 정보", "https://user:pw@api.example.com"],
  ])("%s 는 출시용 주소가 아니다", (_label, value) => {
    expect(releaseApiUrlErrors(value).length).toBeGreaterThan(0);
  });
});
