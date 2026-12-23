/** 캔버스가 앞 그림으로 한 번 더 그릴 수 있어 기다리는 시간 */
const WAIT_MS = 1000;

/**
 * 캔버스가 더 쓰지 않는 그림을 푼다. 기기가 바쁘면 앞 그림으로 그릴 차례가 1초 넘게 밀린다.
 * 그 차례는 화면 갱신 순서대로 돌므로, 기다린 뒤 화면을 두 번 더 그린 다음에 풀면 앞서 밀린 그리기가 모두 끝나 있다.
 */
export function afterLastDraw(dispose: () => void): void {
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(dispose)), WAIT_MS);
}
