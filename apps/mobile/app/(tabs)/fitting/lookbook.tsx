import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { canGenerateLooks } from "../../../src/composition/account";
import { createLookbook, loadShelf, type ShelfView } from "../../../src/composition/lookbook";
import { useAppToast } from "../../../src/ui/app-toast";
import { BookCover, NewBookCard } from "../../../src/ui/book-cover";
import { SearchIcon } from "../../../src/ui/line-icon";
import { NewLookbookSheet } from "../../../src/ui/lookbook-sheets";

const INK = "#171517";

/** 시트가 열려 있으면 알림을 화면 위쪽에 띄운다. 화면 아래에서 잰 거리는 화면 높이에서 이만큼 뺀 값이다 */
const TOAST_FROM_TOP = 140;

/** 가입 전에 「룩북 만들기」 를 누르면 코디 칸으로 보내며 띄우는 알림 */
const MAKE_LOOK_FIRST = "옷을 고르고 「이대로 입히기」를 누르면 룩북이 돼요";

// 피팅룸 「룩북」: 저장한 룩을 2열 책장으로 보인다. 첫 카드는 「모든 룩」, 그다음 가입한 사용자의 서버 룩북들이다.
// 머리 줄 돋보기는 「검색」 화면을 연다. 「피팅룸 + 메뉴」 의 「룩북 만들기」 는 이 칸을 new=1 로 열어 같은 시트를 띄운다.
export default function LookbookScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const { new: openNew } = useLocalSearchParams<{ new?: string }>();
  const overSheet = { bottom: useWindowDimensions().height - TOAST_FROM_TOP };
  const [shelf, setShelf] = useState<ShelfView | null>(null);
  const [creating, setCreating] = useState(false);
  const [generateOn, setGenerateOn] = useState(false);
  // new=1 을 한 번만 처리한다. 라우트 값을 지우는 사이 효과가 다시 돌아도 시트를 두 번 열지 않는다.
  const handledNew = useRef(false);
  useEffect(() => {
    void canGenerateLooks().then(setGenerateOn, () => setGenerateOn(false));
  }, []);

  const reload = useCallback(() => loadShelf().then(setShelf), []);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  // + 메뉴에서 왔으면 책장을 읽은 뒤 시트를 연다. 가입 전이면 서버 룩북을 만들 수 없어 코디 칸으로 보낸다.
  useEffect(() => {
    if (openNew !== "1") {
      handledNew.current = false;
      return;
    }
    if (shelf === null || handledNew.current) return;
    handledNew.current = true;
    router.setParams({ new: undefined });
    if (shelf.signedIn) {
      setCreating(true);
      return;
    }
    router.navigate("/fitting/coordi");
    toast.show(MAKE_LOOK_FIRST);
  }, [openNew, shelf, router, toast]);

  const create = async (title: string) => {
    const made = await createLookbook(title);
    if (!made) {
      toast.show("룩북을 만들지 못했어요. 잠시 후 다시 시도해 주세요", undefined, overSheet);
      return;
    }
    setCreating(false);
    // 다시 읽기를 기다리지 않고 만든 룩북을 책장 끝에 바로 둔다
    setShelf(
      (now) =>
        now && {
          ...now,
          books: [...now.books, { id: made.id, title: made.title, lookCount: 0, covers: [] }],
        },
    );
    toast.show(`「${made.title}」 룩북을 만들었어요`);
    void reload();
  };

  const empty = shelf !== null && shelf.allLooks.length === 0 && shelf.books.length === 0;
  const firstLook = shelf?.allLooks[0];

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.head}>
          <Text role="heading" aria-level={2} style={styles.headTitle}>
            룩북
          </Text>
          <Pressable
            role="button"
            aria-label="검색"
            onPress={() => router.push("/search")}
            style={styles.searchButton}
          >
            <SearchIcon color={INK} />
          </Pressable>
        </View>
        {shelf === null ? null : empty ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>아직 저장한 룩이 없어요</Text>
            <Text style={styles.emptyBody}>
              {generateOn
                ? "코디를 입혀 보고 「이대로 입히기」 로 만든 룩을 룩북에 저장하면 여기에 보여요"
                : "코디는 피팅룸 「코디」 의 「내 코디」 에 저장해요"}
            </Text>
            <Pressable
              role="button"
              onPress={() => router.navigate("/fitting/coordi")}
              style={styles.emptyButton}
            >
              <Text style={styles.emptyButtonLabel}>코디하러 가기</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.shelf}>
            <BookCover
              title="모든 룩"
              count={shelf.allLooks.length}
              picture={firstLook ? { look: firstLook } : null}
              onPress={() => router.push({ pathname: "/lookbook/[id]", params: { id: "all" } })}
            />
            {shelf.books.map((book) => {
              const cover = book.covers[0];
              return (
                <BookCover
                  key={book.id}
                  title={book.title}
                  count={book.lookCount}
                  picture={cover ? { url: cover } : null}
                  onPress={() =>
                    router.push({ pathname: "/lookbook/[id]", params: { id: book.id } })
                  }
                />
              );
            })}
            {shelf.signedIn ? <NewBookCard onPress={() => setCreating(true)} /> : null}
          </View>
        )}
      </ScrollView>
      <NewLookbookSheet
        visible={creating}
        onClose={() => setCreating(false)}
        onCreate={(title) => void create(title)}
        notify={(message) => toast.show(message, undefined, overSheet)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FAF9F7" },
  body: { paddingBottom: 32 },
  head: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 6,
  },
  headTitle: { fontSize: 17, lineHeight: 24, fontWeight: "700", color: INK },
  searchButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", gap: 8, paddingVertical: 60, paddingHorizontal: 16 },
  emptyTitle: { fontSize: 17, fontWeight: "700", color: INK },
  emptyBody: { fontSize: 14, color: "#5F5C56", textAlign: "center" },
  emptyButton: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 20,
    backgroundColor: INK,
  },
  emptyButtonLabel: { color: "#fff", fontSize: 14, fontWeight: "700" },
  shelf: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
});
