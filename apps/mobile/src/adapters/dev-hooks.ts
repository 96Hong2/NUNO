/** 아이폰 설치 파일에서는 시험 함수를 걸지 않는다. 웹 개발 빌드는 `dev-hooks.web.ts` 를 쓴다. */
export function exposeDevHook(name: string, run: (count: number) => Promise<void>): void {
  void name;
  void run;
}
