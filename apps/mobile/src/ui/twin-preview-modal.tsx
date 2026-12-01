import { Image, Modal, Pressable, StyleSheet, Text, View, type ImageSourcePropType } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withRo } from "./korean-particle";
import { CloseIcon } from "./line-icon";

interface TwinPreviewModalProps {
  /** 크게 볼 트윈. null 이면 닫혀 있다 */
  twin: { name: string; source: ImageSourcePropType } | null;
  onPick: () => void;
  onClose: () => void;
}

/**
 * 온보딩 트윈 고르기의 「트윈 사진 크게 보기」. 사진을 화면 가득 contain 으로 보인다.
 * 어두운 바탕 전체가 닫기 자리다. 사진과 머리 줄, 단추는 그 위에 형제로 얹는다.
 * 이 창이 열린 동안에는 맨 앞 알림을 띄우지 않는다(알림이 Modal 뒤에 가려진다).
 */
export function TwinPreviewModal({ twin, onPick, onClose }: TwinPreviewModalProps) {
  const insets = useSafeAreaInsets();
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
              <CloseIcon color="#fff" />
            </Pressable>
          </View>
          <View pointerEvents="none" style={styles.photoBox}>
            <Image source={twin.source} style={styles.photo} resizeMode="contain" />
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
  root: { flex: 1, backgroundColor: "rgba(21,19,20,0.92)" },
  head: {
    height: 56,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  name: { fontSize: 17, fontWeight: "700", color: "#fff" },
  close: { width: 44, height: 44, marginRight: -10, alignItems: "center", justifyContent: "center" },
  photoBox: { flex: 1, paddingHorizontal: 20, paddingVertical: 8 },
  photo: { width: "100%", height: "100%" },
  footer: { paddingTop: 12, paddingHorizontal: 20 },
  pick: {
    height: 54,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FCFBFA",
  },
  pickLabel: { fontSize: 16, fontWeight: "600", color: "#151314" },
});
