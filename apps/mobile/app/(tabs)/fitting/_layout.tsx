import { Link, Slot, Tabs, useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SearchIcon } from "../../../src/ui/line-icon";
import { SIZE, TEXT } from "../../../src/ui/theme";
import { Text } from "../../../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const PAPER = "#FCFBFA";

// 피팅룸 위쪽 네 칸. 경로는 GLOSSARY.md 의 fitting/* 이름이다.
// Link asChild 의 자식에는 스타일 배열을 넘기지 못해 flatten 한다.
// 칸 아래 하위 경로(예: 옷장 안 두 칸)에서도 위 칸은 선택된 채로 둔다.
const CELLS = [
  { href: "/fitting/coordi", label: "코디" },
  { href: "/fitting/closet", label: "옷장" },
  { href: "/fitting/twin", label: "트윈" },
  { href: "/fitting/lookbook", label: "룩북" },
] as const;

export default function FittingLayout() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { moving } = useGlobalSearchParams<{ moving?: string }>();
  const inCloset = pathname.startsWith("/fitting/closet");
  // 네 칸 모두 「피팅룸」 큰 제목 줄을 두지 않는다. 위 칸 줄(44)이 상태 표시줄 바로 아래에 온다.
  return (
    <View style={styles.container}>
      <Tabs.Screen options={{ headerShown: false }} />
      <View
        role="tablist"
        aria-label="피팅룸 칸"
        style={[styles.cells, { height: SIZE.cells + insets.top, paddingTop: insets.top }]}
      >
        {CELLS.map(({ href, label }) => {
          const selected = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link key={href} href={href} replace asChild>
              <Pressable role="tab" aria-selected={selected} style={styles.cell}>
                <View style={styles.cellInner}>
                  <Text style={[styles.cellLabel, selected && styles.cellLabelSelected]}>
                    {label}
                  </Text>
                  {selected ? <View style={styles.underline} /> : null}
                </View>
              </Pressable>
            </Link>
          );
        })}
      </View>
      {/* 옷장 칸에서만 칸 줄 아래에 「옷장」 줄을 두고 오른쪽에 돋보기 「검색」 과 「+ 옷 추가」 를 둔다. 돋보기는 「검색」 화면을,
          「+ 옷 추가」 는 옷장의 「옷을 어떻게 추가할까요?」 시트를 연다. 「여러 벌 옮기기」 중(moving=1)에는 둘 다 숨긴다.
          칸 제목 머리글은 옷장 본문에 있어 이 글자는 화면 읽기에서 뺀다. */}
      {inCloset ? (
        <View style={styles.closetBar}>
          <Text aria-hidden style={styles.closetTitle}>
            옷장
          </Text>
          {moving !== "1" ? (
            <View style={styles.headerActions}>
              <Pressable
                role="button"
                aria-label="검색"
                onPress={() => router.push("/search")}
                style={styles.searchButton}
              >
                <SearchIcon color={INK} />
              </Pressable>
              <Pressable
                role="button"
                aria-label="옷 추가"
                hitSlop={{ top: 2, bottom: 2 }}
                onPress={() => router.setParams({ add: "1" })}
                style={styles.addButton}
              >
                <Text style={styles.addLabel}>+ 옷 추가</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
      <Slot />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  cells: {
    flexDirection: "row",
    height: 44,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    backgroundColor: PAPER,
  },
  cell: { flex: 1, alignItems: "center", justifyContent: "center" },
  cellInner: { height: "100%", justifyContent: "center" },
  cellLabel: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: SUB },
  cellLabelSelected: { fontWeight: "600", color: INK },
  // 고른 칸 글자 폭만큼의 2px 밑줄. 칸 아래 1px 선 위에 겹친다.
  underline: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: -1,
    height: 2,
    backgroundColor: INK,
  },
  closetBar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 16,
    backgroundColor: PAPER,
  },
  closetTitle: { ...TEXT.section, color: INK },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 4 },
  searchButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  // 높이 40 알약, 누르는 영역은 위아래로 넓혀 44 다.
  addButton: {
    height: 40,
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 20,
    backgroundColor: INK,
  },
  addLabel: { color: "#fff", fontSize: 15, fontWeight: "600" },
});
