import { POST_SAVED, POST_UNSAVED, SAVE_FAILED, toggleSave, type SaveState } from "@nuno/feed";
import { useAppToast } from "./app-toast";
import { useLatestSend } from "./use-latest-send";

/**
 * 북마크 하나의 화면 값. 누른 직후 바꾸고 서버에 보낸다. 서버가 받은 뒤에 「저장했어요」, 「취소했어요」 를 띄우고,
 * 실패하면 되돌리고 실패 알림만 띄운다(성공 알림 뒤에 되돌리면 두 알림이 부딪친다).
 */
export function useSave(
  initial: SaveState,
  source: unknown,
  send: (saved: boolean) => Promise<boolean>,
  toastOffset?: { bottom: number },
): { state: SaveState; toggle: () => void } {
  const toast = useAppToast();
  const { state, change } = useLatestSend(initial, source, {
    isOn: (value) => value.saved,
    send,
    onSent: (value) => toast.show(value.saved ? POST_SAVED : POST_UNSAVED, undefined, toastOffset),
    onFailed: () => toast.show(SAVE_FAILED, undefined, toastOffset),
  });
  return { state, toggle: () => change(toggleSave) };
}
