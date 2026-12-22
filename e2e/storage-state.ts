/**
 * 온보딩 준비 단계가 담는 기기 저장소. 시험을 돌릴 때마다 새로 만들고 저장소에는 넣지 않는다.
 * 저장소는 웹 주소(포트)에 묶인다. 포트를 달리해 묶음을 함께 돌려도 서로 덮어쓰지 않게 파일을 포트마다 둔다.
 */
export const ONBOARDED_STATE = `e2e/.auth/onboarded-${process.env.NUNO_E2E_PORT ?? 8091}.json`;
