import { useCallback, useEffect, useRef, useState } from "react";
import { canUseFeed, lastReadFeedOn, onAccountChange } from "../composition/account";
import { useShownEffect } from "./use-shown-effect";

/** 스위치를 읽지 못했을 때 다시 읽는 간격과 횟수 */
const FEED_RECHECK_MS = 2_000;
const FEED_RECHECK_LIMIT = 5;

/**
 * 피드와 탐색이 열렸는지(2차 출시 범위, 로그인, 피드 스위치). 마지막으로 판정한 값으로 바로 그리고,
 * 화면이 보일 때, 계정이 바뀔 때, recheck 값이 바뀔 때 다시 판정한다. 아직 판정하지 않았으면 null 이다.
 */
export function useFeedOn(recheck?: unknown): boolean | null {
  const [on, setOn] = useState<boolean | null>(lastReadFeedOn);
  // 진행 중인 판정 하나만 둔다. 새 판정을 시작하거나 화면을 닫으면 앞 판정의 응답과 다시 읽기 타이머를 버린다.
  const stopRef = useRef<(() => void) | null>(null);
  const read = useCallback(() => {
    stopRef.current?.();
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const attempt = () => {
      canUseFeed().then(
        (next) => {
          if (!live) return;
          const judged = lastReadFeedOn();
          // 다른 화면이 먼저 판정해 두었으면 그 값을 따른다.
          setOn(judged ?? next);
          // 스위치를 읽지 못해 아직 판정하지 못했으면 잠시 뒤 다시 읽는다. 첫 읽기 한 번이 끊겨도 칩과 탭이 닫힌 채 굳지 않게 한다.
          if (judged === null && tries < FEED_RECHECK_LIMIT) {
            tries += 1;
            timer = setTimeout(attempt, FEED_RECHECK_MS);
          }
        },
        () => {
          if (live) setOn((current) => current ?? false);
        },
      );
    };
    attempt();
    const stop = () => {
      live = false;
      if (timer) clearTimeout(timer);
      if (stopRef.current === stop) stopRef.current = null;
    };
    stopRef.current = stop;
    return stop;
  }, []);
  useShownEffect(read);
  useEffect(() => onAccountChange(() => void read()), [read]);
  useEffect(() => read(), [read, recheck]);
  useEffect(() => () => stopRef.current?.(), []);
  return on;
}
