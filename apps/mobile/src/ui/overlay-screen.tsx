import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackIcon, CloseIcon } from "./line-icon";
import { COLOR, SIZE, SPACE, TEXT } from "./theme";
import { Text } from "./text";

const DARK = "#151314";

export interface OverlayHeaderProps {
  /** 가운데 제목. 화면의 첫 머리글(h1)이다. 없으면 비운다 */
  title?: string;
  /** 왼쪽 ‹(또는 ✕) 버튼을 누르면 부른다. 없으면 왼쪽을 비운다 */
  onBack?: () => void;
  backKind?: "back" | "close";
  /** 왼쪽 버튼 대신 둘 것(예: 「취소」 글자 버튼) */
  left?: ReactNode;
  /** 오른쪽 자리. 아이콘 버튼이면 44x44 로 둔다 */
  right?: ReactNode;
  /** 어두운 바탕 화면이면 아이콘과 제목을 흰색으로 그린다 */
  dark?: boolean;
  /** 오른쪽 자리가 넓을 때 제목을 양옆에서 띄울 거리. 기본은 버튼 둘(88) */
  titleInset?: number;
  /** 제목을 ‹ 버튼 바로 오른쪽에 붙여 왼쪽 정렬한다. 기본은 가운데 */
  titleAlign?: "center" | "left";
}

/**
 * 탭 위로 덮어 여는 화면의 머리 줄. 상단 안전 영역만큼 내린 뒤 44 높이 줄을 둔다.
 * 왼쪽 ‹ 은 44x44 누름 영역, 가운데 제목은 17/600, 오른쪽은 화면이 채운다.
 */
export function OverlayHeader(props: OverlayHeaderProps) {
  const insets = useSafeAreaInsets();
  const dark = props.dark === true;
  const ink = dark ? "#fff" : COLOR.ink;
  const close = props.backKind === "close";
  return (
    // 바탕은 비워 화면 바탕을 그대로 보인다.
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View style={styles.headerRow}>
        {props.title ? (
          <View
            style={[
              styles.titleBox,
              props.titleInset !== undefined && { left: props.titleInset, right: props.titleInset },
              props.titleAlign === "left" && styles.titleBoxLeft,
            ]}
          >
            <Text
              role="heading"
              aria-level={1}
              numberOfLines={1}
              style={[styles.title, props.titleAlign === "left" && styles.titleLeft, { color: ink }]}
            >
              {props.title}
            </Text>
          </View>
        ) : null}
        <View style={styles.side}>
          {props.left ??
            (props.onBack ? (
              <Pressable
                role="button"
                aria-label={close ? "닫기" : "뒤로"}
                onPress={props.onBack}
                style={styles.iconButton}
              >
                {close ? <CloseIcon color={ink} /> : <BackIcon color={ink} />}
              </Pressable>
            ) : null)}
        </View>
        <View style={[styles.side, styles.sideRight]}>{props.right}</View>
      </View>
    </View>
  );
}

interface OverlayFooterProps {
  children: ReactNode;
  dark?: boolean;
  /** 버튼을 가로로 나란히 둘 때 */
  row?: boolean;
  style?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/** 덮는 화면 아래 고정 버튼 줄: 위 12, 아래 안전 영역 + 8 여백 */
export function OverlayFooter({ children, dark, row, style, onLayout }: OverlayFooterProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      onLayout={onLayout}
      style={[
        styles.footer,
        { paddingBottom: insets.bottom + SPACE.s8 },
        row && styles.footerRow,
        dark && styles.footerDark,
        style,
      ]}
    >
      {children}
    </View>
  );
}

interface OverlayScreenProps extends OverlayHeaderProps {
  children: ReactNode;
  /** 아래 고정 버튼 줄에 둘 것 */
  footer?: ReactNode;
  footerRow?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** 덮는 화면의 바깥 틀: 머리 줄, 본문(남은 높이), 선택 하단 고정 줄 */
export function OverlayScreen({
  children,
  footer,
  footerRow,
  testID,
  style,
  ...header
}: OverlayScreenProps) {
  return (
    <View testID={testID} style={[styles.screen, header.dark && styles.dark, style]}>
      <OverlayHeader {...header} />
      <View style={styles.body}>{children}</View>
      {footer ? (
        <OverlayFooter dark={header.dark} row={footerRow}>
          {footer}
        </OverlayFooter>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  dark: { backgroundColor: DARK },
  body: { flex: 1 },
  header: { zIndex: 2 },
  headerRow: {
    height: SIZE.header,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.s4,
  },
  side: { minWidth: SIZE.hit, flexDirection: "row", alignItems: "center" },
  sideRight: { justifyContent: "flex-end" },
  // 왼쪽과 오른쪽 자리의 폭이 달라도 제목이 화면 가운데에 오도록 줄 전체에 겹쳐 둔다.
  titleBox: {
    position: "absolute",
    left: SIZE.hit * 2,
    right: SIZE.hit * 2,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    pointerEvents: "none",
  },
  titleBoxLeft: { left: SPACE.s4 + SIZE.hit, right: SIZE.hit },
  title: { ...TEXT.header, textAlign: "center" },
  titleLeft: { textAlign: "left" },
  iconButton: {
    width: SIZE.hit,
    height: SIZE.hit,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    paddingTop: SPACE.s12,
    paddingHorizontal: SPACE.gutter,
    gap: SPACE.s8,
    borderTopWidth: 1,
    borderTopColor: COLOR.line,
    backgroundColor: COLOR.canvas,
  },
  footerRow: { flexDirection: "row" },
  footerDark: { backgroundColor: DARK, borderTopColor: "#2A2729" },
});
