import { SHARE_NOTICE_ITEMS } from "@nuno/share";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { markShareNoticeOpened } from "../../src/composition/share";

const INK = "#151314";
const SUB = "#5F5C56";
const SURFACE = "#F6F5F3";

// 공유 전 안내 「링크를 만들기 전에 꼭 알아 두세요」. 이 기기에서 처음 「공유 링크 만들기」 를 누르면 한 번 연다.
// 여는 순간 본 것으로 적어, 뒤로 나가도 다음에는 「공유 링크 만들기」 화면이 바로 열린다.
export default function ShareNoticeScreen() {
  const { look } = useLocalSearchParams<{ look?: string }>();
  const router = useRouter();

  useEffect(() => {
    void markShareNoticeOpened().catch(() => undefined);
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/lookbook"));
  const proceed = () => {
    if (look) router.replace({ pathname: "/share/[lookId]", params: { lookId: look } });
    else back();
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text role="heading" aria-level={1} style={styles.title}>
          {"링크를 만들기 전에\n꼭 알아 두세요"}
        </Text>
        <View role="list" aria-label="공유 전 안내" style={styles.items}>
          {SHARE_NOTICE_ITEMS.map((item, index) => (
            <View key={item.title} role="listitem" style={styles.item}>
              <View style={styles.number}>
                <Text style={styles.numberLabel}>{index + 1}</Text>
              </View>
              <View style={styles.itemText}>
                <Text style={styles.itemTitle}>{item.title}</Text>
                <Text style={styles.itemBody}>{item.body}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable role="button" onPress={proceed} style={styles.primary}>
          <Text style={styles.primaryLabel}>알겠어요</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: { height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  side: { width: 40, alignItems: "flex-start" },
  backIcon: { fontSize: 28, color: INK },
  body: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24 },
  title: { fontSize: 24, lineHeight: 34, fontWeight: "800", color: INK },
  items: { marginTop: 28, gap: 22 },
  item: { flexDirection: "row", gap: 14 },
  number: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: SURFACE,
  },
  numberLabel: { fontSize: 14, fontWeight: "700", color: INK },
  itemText: { flex: 1, gap: 4 },
  itemTitle: { fontSize: 16, lineHeight: 23, fontWeight: "700", color: INK },
  itemBody: { fontSize: 14, lineHeight: 21, color: SUB },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  primary: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 12,
    backgroundColor: INK,
  },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
