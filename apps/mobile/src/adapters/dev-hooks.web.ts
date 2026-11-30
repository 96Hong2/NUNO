/**
 * 웹 개발 빌드에서만 e2e 가 부를 시험 함수를 `globalThis` 에 건다. 화면에는 단추가 없다.
 * 이 파일은 웹 번들에만 들어가고, 출시 빌드(`__DEV__` 거짓)에서는 아무것도 걸지 않는다.
 */
export function exposeDevHook(name: string, run: (count: number) => Promise<void>): void {
  if (!__DEV__) return;
  (globalThis as Record<string, unknown>)[name] = run;
}
