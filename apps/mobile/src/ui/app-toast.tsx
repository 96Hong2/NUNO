import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useIsFocused } from "expo-router";
import { Keyboard, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ToastLayer } from "./app-toast-layer";
import { Text } from "./text";

// 화면을 옮겨 가도 남는 알림 띠. 「옷장에서 보기」, 「되돌리기」 같은 단추를 붙인다.
// 옷 넣기처럼 다른 화면에서 끝난 일을 돌아온 화면에 알릴 때 쓴다.
// 띠는 RN Modal 과 시트를 포함한 모든 화면보다 앞 층(ToastLayer)에 그린다.
// 시트가 열려 있으면 띠를 화면 위쪽에 그린다. 띠를 띄운 뒤에 시트가 열려도 그릴 때 다시 정한다.
// iOS 는 띠를 띄운 뒤 열린 Modal 이 층을 덮으므로, show() 번호나 시트 수가 바뀌면 층을 다시 붙인다(ToastLayer stamp).
// 시트가 없는 화면에서 아이폰 키보드가 떠 있으면 띠를 키보드 위로 올린다.
// 띠에서 단추가 아닌 자리는 누름을 아래 화면으로 넘긴다(와이어프레임 pointer-events:none).

export interface ToastAction {
  label: string;
  onPress: () => void;
}

interface ToastState {
  /** show() 를 부를 때마다 하나씩 는다 */
  id: number;
  message: string;
  actions: ToastAction[];
  bottom: number;
}

interface ToastOptions {
  /** 화면 아래에서 띄울 거리. 아래 단추가 있는 화면은 그 위로 띄운다. 시트가 열려 있으면 쓰지 않는다. */
  bottom?: number;
}

interface AppToast {
  show: (message: string, actions?: ToastAction[], options?: ToastOptions) => void;
  hide: () => void;
}

const ToastContext = createContext<AppToast | null>(null);
/** 열린 시트 하나를 센다. 돌려준 함수를 부르면 센 수에서 뺀다 */
const SheetCountContext = createContext<(() => () => void) | null>(null);
/** 지금 앞 화면에 열린 시트 수 */
const OpenSheetsContext = createContext(0);
/** 앞 화면이 정한 알림 띠의 가장 낮은 자리를 바꾼다 */
const ToastFloorContext = createContext<((bottom: number) => void) | null>(null);

/** 단추가 없으면 2초, 있으면 누를 틈을 주려고 5초 뒤에 사라진다. */
const PLAIN_MS = 2000;
const WITH_ACTIONS_MS = 5000;
/** 하단 탭 위 */
const DEFAULT_BOTTOM = 96;
/** 시트가 열려 있을 때 화면 위(아이폰은 상태 표시줄 아래)에서 띄울 거리(와이어프레임 v26 top 56px) */
const TOP_OVER_SHEET = 56;

export function AppToastProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ToastState | null>(null);
  const [openSheets, setOpenSheets] = useState(0);
  const [floor, setFloor] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = useRef(0);

  const countSheet = useCallback(() => {
    setOpenSheets((count) => count + 1);
    let counted = true;
    return () => {
      if (!counted) return;
      counted = false;
      setOpenSheets((count) => count - 1);
    };
  }, []);

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setState(null);
  }, []);

  const show = useCallback(
    (message: string, actions: ToastAction[] = [], options: ToastOptions = {}) => {
      clearTimeout(timer.current);
      shown.current += 1;
      setState({ id: shown.current, message, actions, bottom: options.bottom ?? DEFAULT_BOTTOM });
      timer.current = setTimeout(
        () => setState(null),
        actions.length > 0 ? WITH_ACTIONS_MS : PLAIN_MS,
      );
    },
    [],
  );

  useEffect(() => () => clearTimeout(timer.current), []);
  const value = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <ToastContext.Provider value={value}>
      <SheetCountContext.Provider value={countSheet}>
        <OpenSheetsContext.Provider value={openSheets}>
          <ToastFloorContext.Provider value={setFloor}>
            <View style={styles.root}>
              {children}
              {state ? (
                <ToastLayer stamp={`${state.id}-${openSheets}`}>
                  <ToastBand overSheet={openSheets > 0} bottom={Math.max(state.bottom, floor)}>
                    <View pointerEvents="none" style={styles.textBox}>
                      <Text style={styles.text}>{state.message}</Text>
                    </View>
                    {state.actions.map((action) => (
                      <Pressable
                        key={action.label}
                        role="button"
                        hitSlop={8}
                        onPress={() => {
                          hide();
                          action.onPress();
                        }}
                      >
                        <Text style={styles.action}>{action.label}</Text>
                      </Pressable>
                    ))}
                  </ToastBand>
                </ToastLayer>
              ) : null}
            </View>
          </ToastFloorContext.Provider>
        </OpenSheetsContext.Provider>
      </SheetCountContext.Provider>
    </ToastContext.Provider>
  );
}

/** 알림 띠 한 줄의 자리. 시트가 열려 있으면 화면 위쪽, 아니면 아래쪽이다 */
function ToastBand(props: { overSheet: boolean; bottom: number; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // 아이폰 키보드는 화면을 줄이지 않고 위에 덮인다. 키보드는 아래 안전 영역까지 덮어 그만큼 뺀다.
  // 키보드 위로 함께 올라온 아래 단추(닉네임 「다음」)도 가리지 않는다.
  const lifted = keyboard > 0 ? keyboard + props.bottom - insets.bottom : props.bottom;
  return (
    <View
      role="alert"
      pointerEvents="box-none"
      style={[
        styles.toast,
        props.overSheet ? { top: insets.top + TOP_OVER_SHEET } : { bottom: lifted },
      ]}
    >
      {props.children}
    </View>
  );
}

/** 떠 있는 아이폰 키보드 높이. 키보드가 없거나 아이폰이 아니면 0 이다 */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() =>
    Platform.OS === "ios" ? (Keyboard.metrics()?.height ?? 0) : 0,
  );
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const shown = Keyboard.addListener("keyboardWillShow", (event) =>
      setHeight(event.endCoordinates.height),
    );
    const hidden = Keyboard.addListener("keyboardWillHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/**
 * 시트가 이 함수를 부른다. 시트가 열려 있고 그 화면이 앞에 있는 동안 알림 띠를 화면 위쪽에 그린다.
 * 화면이 다른 화면에 가려지면 센 수에서 빠진다. 시트가 그려지기 전에 세어 띠가 한 번도 시트를 덮지 않는다.
 */
export function useToastOverSheet(open: boolean): void {
  const countSheet = useContext(SheetCountContext);
  const focused = useIsFocused();
  useLayoutEffect(
    () => (open && focused && countSheet ? countSheet() : undefined),
    [open, focused, countSheet],
  );
}

/**
 * 아래 칸이 높은 화면이 부른다. 그 화면이 앞에 있는 동안 알림 띠를 bottom 보다 낮게 띄우지 않는다.
 * 앞 화면에서 띄운 알림이 넘어와도 아래 칸 글자를 가리지 않는다.
 */
export function useToastFloor(bottom: number): void {
  const setFloor = useContext(ToastFloorContext);
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (!setFloor || !focused) return;
    setFloor(bottom);
    return () => setFloor(0);
  }, [setFloor, focused, bottom]);
}

/** 앞 화면에 열린 시트가 하나라도 있으면 true. 탭 막대 위에 따로 얹은 단추가 시트 위에 겹치지 않게 숨길 때 쓴다 */
export function useSheetOpen(): boolean {
  return useContext(OpenSheetsContext) > 0;
}

/**
 * 아래에 높이 54 이하 단추 하나만 바닥 12 + safe area 위에 붙인 화면에서 알림을 그 단추 위로 띄울 거리.
 * 단추 위에 안내 글처럼 다른 줄이 더 있으면 이 값을 쓰지 않고 아래 칸 높이를 재서 그 위로 띄운다.
 */
export function toastAboveFooter(bottomInset: number): number {
  return 12 + bottomInset + 54 + 12;
}

export function useAppToast(): AppToast {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error("AppToastProvider 밖에서 useAppToast 를 불렀다");
  return toast;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: "#151314",
  },
  textBox: { flex: 1 },
  text: { color: "#fff", fontSize: 14, lineHeight: 20 },
  action: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
