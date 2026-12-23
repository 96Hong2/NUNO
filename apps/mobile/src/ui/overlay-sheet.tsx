import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type DimensionValue,
} from "react-native";
import { useToastOverSheet } from "./app-toast";
import { CloseIcon } from "./line-icon";
import { Text } from "./text";

const INK = "#151314";
const IOS = Platform.OS === "ios";

interface OverlaySheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** 머리 제목과 닫기 사이에 두는 단추 */
  headerAction?: ReactNode;
  /** 머리 오른쪽 ✕ 를 숨긴다. 시트 안에 「닫기」 단추를 따로 두는 시트가 쓴다 */
  hideClose?: boolean;
  /** 시트 최대 높이. 안쪽 목록이 길어지는 시트가 준다. 넘치는 몫은 안쪽 ScrollView 가 스크롤한다 */
  maxHeight?: DimensionValue;
  /** 제목 줄 수. 기본은 한 줄이고 넘치면 줄인다. 긴 확인 질문을 제목으로 쓰는 시트가 2 를 준다 */
  titleLines?: number;
  children: ReactNode;
}

/**
 * 화면 안에서 아래로부터 올라오는 시트. 뒤는 어둡게 덮고 바깥을 누르면 닫힌다.
 * 키보드가 떠 있으면 바깥 첫 누름은 키보드만 내린다. 키보드를 내리려다 쓰던 글을 잃지 않게 한다.
 * 아이폰 화면 읽어 주기는 시트 안만 읽고, 두 손가락으로 Z 를 그리면 시트가 닫힌다.
 * Modal 을 쓰지 않아 앱 알림 띠가 시트 위에 보인다. 열려 있는 동안 알림 띠는 화면 위쪽에 뜬다.
 */
export function OverlaySheet({
  visible,
  title,
  onClose,
  headerAction,
  hideClose = false,
  maxHeight,
  titleLines = 1,
  children,
}: OverlaySheetProps) {
  useToastOverSheet(visible);
  const layerRef = useRef<ComponentRef<typeof View>>(null);
  const [layerTop, setLayerTop] = useState(0);
  if (!visible) return null;
  const pressOutside = () => (Keyboard.isVisible() ? Keyboard.dismiss() : onClose());
  return (
    <View
      ref={layerRef}
      style={styles.layer}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      onLayout={
        IOS ? () => layerRef.current?.measureInWindow((_x, y) => setLayerTop(y)) : undefined
      }
    >
      {/* iOS 에서 시트 안 입력 칸을 누르면 시트를 키보드 위로 올린다. 웹과 안드로이드는 그대로 둔다.
          이 부품은 자기가 창 맨 위에서 시작한다고 보므로, 피팅룸처럼 위에 줄이 있는 화면은 그 높이를 준다. */}
      <KeyboardAvoidingView
        behavior={IOS ? "padding" : undefined}
        keyboardVerticalOffset={layerTop}
        style={styles.avoider}
      >
        <Pressable role="button" aria-label="닫기" style={styles.backdrop} onPress={pressOutside} />
        <View
          role="dialog"
          aria-label={title}
          style={maxHeight === undefined ? styles.sheet : [styles.sheet, { maxHeight }]}
        >
          <View style={styles.grip} />
          <View style={styles.head}>
            <Text role="heading" aria-level={3} style={styles.title} numberOfLines={titleLines}>
              {title}
            </Text>
            {headerAction}
            {hideClose ? null : (
              <Pressable role="button" aria-label="닫기" onPress={onClose} style={styles.close}>
                <CloseIcon color={INK} />
              </Pressable>
            )}
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 20 },
  avoider: { flex: 1, justifyContent: "flex-end" },
  // 뒤 화면은 ink 40% 로 덮는다.
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(21,19,20,0.4)" },
  sheet: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 14,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: "#fff",
    boxShadow: "0px -2px 12px rgba(21,19,20,0.06)",
  },
  grip: {
    alignSelf: "center",
    width: 40,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: "rgba(21,19,20,0.2)",
  },
  // 손잡이 아래 12 에 높이 44 제목 줄. 시트 칸 사이(14)보다 2 당긴다.
  head: { minHeight: 44, marginTop: -2, flexDirection: "row", alignItems: "center", gap: 10 },
  title: { flex: 1, fontSize: 20, lineHeight: 28, fontWeight: "700", color: INK },
  // X 24 아이콘, 누르는 영역 44. 오른쪽 끝을 시트 안쪽 여백에 맞춘다.
  close: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: "center",
    justifyContent: "center",
  },
});
