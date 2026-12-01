import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** react-native-web Modal 의 z-index 는 9999 다. 알림 층은 그보다 위에 둔다 */
const TOAST_Z_INDEX = 10000;

/**
 * 맨 앞 알림을 그리는 층(웹). react-native-web 의 View 는 저마다 z-index 0 의 쌓임 맥락을 만들어,
 * 앱 화면 안에서는 z-index 를 올려도 body 에 붙는 Modal 을 넘지 못한다. 그래서 body 에 바로 붙인 층에 그린다.
 * 층은 누름을 받지 않고, 알림의 단추만 누름을 받는다. 층이 z-index 로 늘 Modal 위에 있어 stamp 는 쓰지 않는다.
 */
export function ToastLayer({ children }: { children: ReactNode; stamp: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const element = document.createElement("div");
    element.dataset.layer = "app-toast";
    Object.assign(element.style, {
      position: "fixed",
      inset: "0",
      zIndex: String(TOAST_Z_INDEX),
      pointerEvents: "none",
    });
    document.body.appendChild(element);
    setHost(element);
    return () => element.remove();
  }, []);
  return host ? createPortal(children, host) : null;
}
