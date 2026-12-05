import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { canUseFeed, lastReadFeedOn, onAccountChange } from "../composition/account";

/**
 * 피드와 탐색이 열렸는지(2차 출시 범위, 로그인, 피드 스위치). 마지막으로 판정한 값으로 바로 그리고,
 * 화면이 보일 때, 계정이 바뀔 때, recheck 값이 바뀔 때 다시 판정한다. 아직 판정하지 않았으면 null 이다.
 */
export function useFeedOn(recheck?: unknown): boolean | null {
  const [on, setOn] = useState<boolean | null>(lastReadFeedOn);
  const read = useCallback(() => {
    let live = true;
    canUseFeed().then(
      (next) => {
        if (live) setOn(next);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  useFocusEffect(read);
  useEffect(() => onAccountChange(() => void read()), [read]);
  useEffect(() => read(), [read, recheck]);
  return on;
}
