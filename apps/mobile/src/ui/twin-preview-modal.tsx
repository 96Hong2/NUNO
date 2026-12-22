import { useState } from "react";
import { Image, Modal, Pressable, StyleSheet, View, type ImageSourcePropType } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useToastOverSheet } from "./app-toast";
import { withRo } from "./korean-particle";
import { CloseIcon } from "./line-icon";
import { Text } from "./text";

const INK = "#151314";
/** 프리셋 트윈 기본 사진의 가로 / 세로(900 x 1205) */
const PHOTO_RATIO = 900 / 1205;

interface TwinPreviewModalProps {
  /** 크게 볼 트윈. null 이면 닫혀 있다 */
  twin: { name: string; source: ImageSourcePropType } | null;
  onPick: () => void;
  onClose: () => void;
}

/**
 * 온보딩 트윈 고르기의 「트윈 사진 크게 보기」. 룩 크게 보기처럼 흰 화면에 사진을 둥근 틀로 크게 보인다.
 * 바탕이 불투명해 뒤 화면 글자가 비치지 않는다. 사진 틀은 남은 자리 안에서 사진 비율 그대로 가장 크게 잡는다.
 * 사진과 빈 자리를 누르면 고르지 않고 닫힌다. 머리 줄 「닫기」 와 아래 「<이름>으로 고르기」 만 따로 누른다.
 */
export function TwinPreviewModal({ twin, onPick, onClose }: TwinPreviewModalProps) {
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  useToastOverSheet(twin !== null);
  const frame = area
    ? {
        width: Math.min(area.width, area.height * PHOTO_RATIO),
        height: Math.min(area.height, area.width / PHOTO_RATIO),
      }
    : null;

  return (
    <Modal visible={twin !== null} transparent animationType="fade" onRequestClose={onClose}>
      {twin ? (
        <View role="dialog" aria-modal aria-label={`${twin.name} 사진`} style={styles.root}>
          <Pressable
            testID="twin-preview-backdrop"
            aria-hidden
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="box-none" style={[styles.head, { marginTop: insets.top }]}>
            <Text style={styles.name}>{twin.name}</Text>
            <Pressable
              role="button"
              aria-label="닫기"
              hitSlop={8}
              onPress={onClose}
              style={styles.close}
            >
              <CloseIcon color={INK} />
            </Pressable>
          </View>
          <View
            pointerEvents="none"
            style={styles.photoArea}
            onLayout={(event) => {
              // 좌우 16, 위아래 8 을 뺀 자리에 사진 틀을 맞춘다.
              const { width, height } = event.nativeEvent.layout;
              setArea({ width: width - 32, height: height - 16 });
            }}
          >
            {frame ? (
              <View testID="twin-preview-photo" style={[styles.frame, frame]}>
                <Image source={twin.source} style={styles.photo} resizeMode="cover" />
              </View>
            ) : null}
          </View>
          <View
            pointerEvents="box-none"
            style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}
          >
            <Pressable role="button" onPress={onPick} style={styles.pick}>
              <Text style={styles.pickLabel}>{`${withRo(twin.name)} 고르기`}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fff" },
  head: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  name: { fontSize: 18, lineHeight: 26, fontWeight: "700", color: INK },
  close: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: "center",
    justifyContent: "center",
  },
  photoArea: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: { borderRadius: 16, overflow: "hidden", backgroundColor: "#EFEDEA" },
  photo: { width: "100%", height: "100%" },
  footer: { paddingTop: 12, paddingHorizontal: 16 },
  pick: {
    height: 54,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
  },
  pickLabel: { fontSize: 16, fontWeight: "600", color: "#fff" },
});
