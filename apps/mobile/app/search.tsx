import { LOOKBOOK_LOAD_FAILED, LOOKBOOK_LOADING } from "@nuno/lookbook";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Image, Keyboard, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  searchDevice,
  searchServerLookbooks,
  wearSearchOutfit,
  wearSearchSample,
  type SearchLookbookHit,
  type SearchOutfitHit,
  type SearchProductHit,
  type SearchResult,
} from "../src/composition/search";
import { BackIcon, SearchIcon } from "../src/ui/line-icon";
import { LoadingMark, PartialLoadFailed } from "../src/ui/load-failed";
import { SAMPLE_GARMENT_IMAGES } from "../src/ui/sample-assets";
import { Text } from "../src/ui/text";
import { TextInput } from "../src/ui/text-input";
import { KEYBOARD_SCROLL } from "../src/ui/keyboard-scroll";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const CARD = "#F2F1EF";
const PAPER = "#FCFBFA";

type Tab = "outfits" | "products" | "lookbooks";

const OUTFIT_KIND: Record<SearchOutfitHit["kind"], string> = {
  saved: "내 코디",
  look: "저장한 룩",
  recommended: "추천 코디",
};

const PRODUCT_SUBLINE = (hit: SearchProductHit) =>
  hit.kind === "sample" ? "기본 제공 옷" : hit.closet === "mine" ? "내 옷" : "담은 옷";

/** 「룩북」 묶음. 서버를 기다리는 중이면 loading, 읽지 못했으면 failed 다 */
type Books = "loading" | "failed" | SearchLookbookHit[];

const hitsOf = (books: Books) => (typeof books === "string" ? [] : books);

/** 결과가 있는 첫 탭: 코디, 상품, 룩북 순. 모두 없으면 코디 */
const firstTab = (result: SearchResult, books: Books): Tab =>
  result.outfits.length > 0
    ? "outfits"
    : result.products.length > 0
      ? "products"
      : hitsOf(books).length > 0
        ? "lookbooks"
        : "outfits";

// 「검색」: 피팅룸 「옷장」 과 「룩북」 머리 줄의 돋보기로 연다. 기기에 있는 「내 코디」, 저장한 룩, 추천 코디와
// 옷장 옷, 기본 제공 옷, 그리고 가입했으면 서버 룩북(이름이나 태그)을 찾는다. 「검색」 버튼이나 자판의 완료로 찾고,
// 결과는 「코디 N」, 「상품 N」 두 탭이다. 맞는 룩북이 있으면 「룩북 N」 탭이 더 생긴다.
export default function SearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [searched, setSearched] = useState<{
    query: string;
    result: SearchResult;
    books: Books;
  } | null>(null);
  const [tab, setTab] = useState<Tab>("outfits");
  const lastQuery = useRef<string | null>(null);
  // 응답 순서가 바뀔 수 있다. 마지막으로 보낸 찾기만 화면에 반영한다.
  const latest = useRef(0);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/fitting/closet"));

  // 기기에서 찾은 코디와 상품을 먼저 보이고, 서버 룩북은 도착하면 더한다.
  const search = useCallback(async (query: string, pickTab: boolean) => {
    const ticket = ++latest.current;
    const serverBooks = searchServerLookbooks(query);
    const result = await searchDevice(query);
    if (ticket !== latest.current) return;
    lastQuery.current = query;
    setSearched((now) => ({
      query,
      result,
      books: !pickTab && now && now.books !== "failed" ? now.books : "loading",
    }));
    if (pickTab) setTab(firstTab(result, "loading"));
    const books = (await serverBooks) ?? "failed";
    if (ticket !== latest.current) return;
    // 다시 찾다 끊겼으면 보던 룩북 결과를 둔다
    setSearched((now) =>
      now && books === "failed" && typeof now.books !== "string" ? now : { query, result, books },
    );
    // 기기에서 찾은 것이 없는데 룩북이 있거나, 보던 「룩북」 탭이 없어졌으면 탭을 다시 고른다
    const local = result.outfits.length + result.products.length;
    setTab((now) =>
      (now === "lookbooks" ? hitsOf(books).length === 0 && books !== "failed" : local === 0)
        ? firstTab(result, books)
        : now,
    );
  }, []);

  const run = () => {
    const query = text.trim();
    if (query === "") return;
    Keyboard.dismiss();
    void search(query, true);
  };

  // 결과에서 옷 상세를 열어 옷을 지우거나 칸을 옮기고 돌아오면, 같은 검색어로 결과를 다시 읽는다. 고른 탭은 그대로 둔다.
  useFocusEffect(
    useCallback(() => {
      if (lastQuery.current !== null) void search(lastQuery.current, false);
    }, [search]),
  );

  const toCoordi = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/fitting/coordi");
  };

  const openOutfit = (hit: SearchOutfitHit) => {
    if (hit.kind === "look") router.push(`/look/${hit.id}`);
    else void wearSearchOutfit(hit.outfit).then(toCoordi);
  };

  const openProduct = (hit: SearchProductHit) => {
    if (hit.kind === "closet") router.push(`/garment/${hit.id}`);
    else void wearSearchSample(hit.sampleKey).then(toCoordi);
  };

  const outfits = searched?.result.outfits ?? [];
  const products = searched?.result.products ?? [];
  const lookbooks = searched ? hitsOf(searched.books) : [];
  const tabs: (readonly [Tab, string])[] = [
    ["outfits", `코디 ${outfits.length}`],
    ["products", `상품 ${products.length}`],
    ...(lookbooks.length > 0 ? [["lookbooks", `룩북 ${lookbooks.length}`] as const] : []),
  ];

  const openLookbook = (hit: SearchLookbookHit) =>
    router.push({ pathname: "/lookbook/[id]", params: { id: hit.id } });

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Text role="heading" aria-level={1} style={styles.hiddenHeading}>
        검색
      </Text>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" onPress={close} style={styles.back}>
          <BackIcon color={INK} />
        </Pressable>
        <View style={styles.field}>
          <SearchIcon color={SUB} />
          <TextInput
            aria-label="검색어"
            value={text}
            onChangeText={setText}
            onSubmitEditing={run}
            placeholder="숏패딩 코디, 롱코트"
            placeholderTextColor="#A8A59F"
            returnKeyType="search"
            autoFocus
            style={styles.input}
          />
        </View>
        <Pressable role="button" onPress={run} style={styles.go}>
          <Text style={styles.goLabel}>검색</Text>
        </Pressable>
      </View>

      {searched ? (
        <>
          <View role="tablist" aria-label="검색 결과" style={styles.tabs}>
            {tabs.map(([key, label]) => {
              const on = key === tab;
              return (
                <Pressable
                  key={key}
                  role="tab"
                  aria-selected={on}
                  onPress={() => setTab(key)}
                  style={StyleSheet.flatten([styles.tab, on && styles.tabOn])}
                >
                  <Text style={[styles.tabLabel, on && styles.tabLabelOn]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <ScrollView
            {...KEYBOARD_SCROLL}
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={styles.body}
          >
            {searched.books === "failed" ? (
              <View style={styles.failed}>
                <PartialLoadFailed
                  message={LOOKBOOK_LOAD_FAILED}
                  onRetry={() => void search(searched.query, false)}
                />
              </View>
            ) : null}
            {outfits.length + products.length + lookbooks.length === 0 ? (
              searched.books === "loading" ? (
                <LoadingMark label={LOOKBOOK_LOADING} />
              ) : searched.books === "failed" ? null : (
                <Text style={styles.none}>「{searched.query}」 결과가 없어요.</Text>
              )
            ) : tab === "lookbooks" ? (
              lookbooks.map((hit) => (
                <Pressable
                  key={hit.key}
                  role="button"
                  aria-label={`룩북 ${hit.title}`}
                  onPress={() => openLookbook(hit)}
                  style={styles.row}
                >
                  <Text style={styles.rowKind}>룩북</Text>
                  <View style={styles.bookText}>
                    <Text style={styles.bookTitle} numberOfLines={1}>
                      {hit.title}
                    </Text>
                    <Text style={styles.bookMeta} numberOfLines={1}>
                      {[`룩 ${hit.lookCount}개`, ...hit.tags.map((tag) => `#${tag}`)].join("  ")}
                    </Text>
                  </View>
                </Pressable>
              ))
            ) : tab === "outfits" ? (
              outfits.map((hit) => (
                <Pressable
                  key={hit.key}
                  role="button"
                  aria-label={`${OUTFIT_KIND[hit.kind]} ${hit.name}`}
                  onPress={() => openOutfit(hit)}
                  style={styles.row}
                >
                  <Text style={styles.rowKind}>{OUTFIT_KIND[hit.kind]}</Text>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {hit.name}
                  </Text>
                </Pressable>
              ))
            ) : (
              <View style={styles.grid}>
                {products.map((hit) => (
                  <View key={hit.key} style={styles.cell}>
                    <Pressable role="button" aria-label={hit.name} onPress={() => openProduct(hit)}>
                      <View style={styles.photo}>
                        <Image
                          source={
                            hit.kind === "closet"
                              ? { uri: hit.thumbUri }
                              : SAMPLE_GARMENT_IMAGES[hit.sampleKey]
                          }
                          resizeMode="contain"
                          style={styles.image}
                        />
                      </View>
                      <Text style={styles.name} numberOfLines={2}>
                        {hit.name}
                      </Text>
                      <Text style={styles.subline}>{PRODUCT_SUBLINE(hit)}</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAPER },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 44,
    paddingLeft: 4,
    paddingRight: 12,
  },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  field: {
    flex: 1,
    minWidth: 0,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: CARD,
  },
  input: { flex: 1, minWidth: 0, height: 42, fontSize: 15, color: INK },
  go: { height: 44, paddingLeft: 10, paddingRight: 4, justifyContent: "center" },
  goLabel: { fontSize: 15, fontWeight: "700", color: INK },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    paddingHorizontal: 4,
  },
  tab: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: -1,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: INK },
  tabLabel: { fontSize: 14, fontWeight: "600", color: SUB },
  tabLabelOn: { fontWeight: "700", color: INK },
  body: { paddingBottom: 40 },
  failed: { paddingTop: 12 },
  none: { marginTop: 16, marginHorizontal: 16, fontSize: 14, lineHeight: 21, color: INK },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  rowKind: { width: 60, fontSize: 12, color: SUB },
  rowName: { flex: 1, fontSize: 15, color: INK },
  bookText: { flex: 1, gap: 2, paddingVertical: 8 },
  bookTitle: { fontSize: 15, color: INK },
  bookMeta: { fontSize: 12, color: SUB },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingTop: 12,
    paddingHorizontal: 10,
    rowGap: 18,
  },
  cell: { width: "50%", paddingHorizontal: 6 },
  photo: {
    aspectRatio: 3 / 4,
    borderRadius: 12,
    backgroundColor: CARD,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  image: { width: "76%", height: "76%" },
  name: { marginTop: 6, fontSize: 13, lineHeight: 18, fontWeight: "600", color: INK },
  subline: { marginTop: 2, fontSize: 12, color: SUB },
});
