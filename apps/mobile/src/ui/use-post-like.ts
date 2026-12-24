import { DOUBLE_TAP_MS, LIKE_FAILED, likeOnDoubleTap, toggleLike, type LikeState } from "@nuno/feed";
import { useEffect, useRef } from "react";
import { useAppToast } from "./app-toast";
import { useLatestSend } from "./use-latest-send";

/** 좋아요 하나의 화면 값. 누른 직후 바꾸고, 서버가 받지 못하면 되돌리고 알린다. */
export function useLike(
  initial: LikeState,
  source: unknown,
  send: (liked: boolean) => Promise<boolean>,
  toastOffset?: { bottom: number },
): { state: LikeState; toggle: () => void; likeByDoubleTap: () => void } {
  const toast = useAppToast();
  const { state, change } = useLatestSend(initial, source, {
    isOn: (value) => value.liked,
    send,
    onFailed: () => toast.show(LIKE_FAILED, undefined, toastOffset),
  });
  return { state, toggle: () => change(toggleLike), likeByDoubleTap: () => change(likeOnDoubleTap) };
}

/**
 * 한 번 누르기와 두 번 누르기를 가른다. 한 번 누르기는 DOUBLE_TAP_MS 를 기다린 뒤 부른다.
 * 돌려준 함수를 onPress 에 꽂는다.
 */
export function useDoubleTap(onSingle: () => void, onDouble: () => void): () => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const single = useRef(onSingle);
  single.current = onSingle;
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      onDouble();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      single.current();
    }, DOUBLE_TAP_MS);
  };
}
