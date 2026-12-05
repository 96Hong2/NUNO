import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { canUseFeed, lastReadFeedOn, onAccountChange } from "../composition/account";

/** 스위치를 읽지 못했을 때 다시 읽는 간격과 횟수 */
const FEED_RECHECK_MS = 2_000;
const FEED_RECHECK_LIMIT = 5;

/**
 * 피드와 탐색이 열렸는지(2차 출시 범위, 로그인, 피드 스위치). 마지막으로 판정한 값으로 바로 그리고,
 * 화면이 보일 때, 계정이 바뀔 때, recheck 값이 바뀔 때 다시 판정한다. 아직 판정하지 않았으면 null 이다.
 */
export function useFeedOn(recheck?: unknown): boolean | null {
  const [on, setOn] = useState<boolean | null>(lastReadFeedOn);
  const read = useCallback(() => {
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const attempt = () => {
      canUseFeed().then(
        (next) => {
          if (!live) return;
          setOn(next);
          // 스위치를 읽지 못해 아직 판정하지 못했으면 잠시 뒤 다시 읽는다. 첫 읽기 한 번이 끊겨도 칩과 탭이 닫힌 채 굳지 않게 한다.
          if (lastReadFeedOn() === null && tries < FEED_RECHECK_LIMIT) {
            tries += 1;
            timer = setTimeout(attempt, FEED_RECHECK_MS);
          }
        },
        () => undefined,
      );
    };
    attempt();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, []);
  useFocusEffect(read);
  useEffect(() => onAccountChange(() => void read()), [read]);
  useEffect(() => read(), [read, recheck]);
  return on;
}
