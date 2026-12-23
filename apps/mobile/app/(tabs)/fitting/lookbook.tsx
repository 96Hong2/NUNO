import {
  FEATURED_LOOKS_MAX,
  filterBooksByTag,
  HOME_LOOK_CHANGED_MESSAGE,
  homeLookFirst,
  FEATURED_LOAD_FAILED,
  LOOKBOOK_LOAD_FAILED,
  LOOKBOOK_LOADING,
  publishedAndFeaturedMessage,
  SAVE_FAILED_MESSAGE,
  shelfTagFilters,
  SOME_LOOKS_LOAD_FAILED,
} from "@nuno/lookbook";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import {
  bookLookHomeKey,
  clearHomeLookChoice,
  createLookbook,
  loadShelf,
  onHomeLookChange,
  publishLook,
  saveFeaturedLooks,
  setHomeLook,
  type BookLook,
  type FeaturedLook,
  type ShelfView,
} from "../../../src/composition/lookbook";
import { useAppToast, type ToastAction } from "../../../src/ui/app-toast";
import { BookCover, NewBookCard } from "../../../src/ui/book-cover";
import {
  FeaturedLookPickerSheet,
  type FeaturedCandidate,
} from "../../../src/ui/featured-look-picker-sheet";
import { FeaturedLookStage } from "../../../src/ui/featured-look-stage";
import { HomeLookCard } from "../../../src/ui/home-look-card";
import { HomeLookPickerSheet } from "../../../src/ui/home-look-picker-sheet";
import { useVisibilitySheet, VisibilityPill } from "../../../src/ui/lookbook-visibility-sheet";
import { SearchIcon } from "../../../src/ui/line-icon";
import { LoadFailed, LoadingMark, PartialLoadFailed } from "../../../src/ui/load-failed";
import { NewLookbookSheet } from "../../../src/ui/lookbook-sheets";
import { pressedState } from "../../../src/ui/pressed-state";
import { ONBOARDING_LOOK_PHOTOS } from "../../../src/ui/sample-assets";
import { COLOR, SIZE, SPACE, TEXT } from "../../../src/ui/theme";
import { Text } from "../../../src/ui/text";
import { useShownEffect } from "../../../src/ui/use-shown-effect";

/** 시트가 열려 있으면 알림을 화면 위쪽에 띄운다. 화면 아래에서 잰 거리는 화면 높이에서 이만큼 뺀 값이다 */
const TOAST_FROM_TOP = 140;

/** 가입 전에 「룩북 만들기」 를 누르면 코디 칸으로 보내며 띄우는 알림 */
const MAKE_LOOK_FIRST = "옷을 고르고 「이대로 입히기」를 누르면 룩북이 돼요";

/** 대표 룩만 읽지 못했으면 앞서 읽은 것을 쓴다. 「대표 룩 고르기」 에서 고르던 것이 풀리지 않는다 */
const keepFeatured = (now: ShelfView | null, next: ShelfView): ShelfView => ({
  ...next,
  featured: next.featured ?? now?.featured ?? null,
});

// 피팅룸 「룩북」: 저장한 룩을 2열 책장으로 보인다. 첫 카드는 「모든 룩」, 그다음 가입한 사용자의 서버 룩북들이다.
// 머리 줄 돋보기는 「검색」 화면을 연다. 룩북에 태그가 있으면 그 아래 태그 필터 칩 줄(「전체」, 쓰인 태그들)을 둔다.
// 「피팅룸 + 메뉴」 의 「룩북 만들기」 는 이 칸을 new=1 로 열어 같은 시트를 띄운다.
export default function LookbookScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const { new: openNew } = useLocalSearchParams<{ new?: string }>();
  const overSheet = { bottom: useWindowDimensions().height - TOAST_FROM_TOP };
  const [shelf, setShelf] = useState<ShelfView | null>(null);
  const [creating, setCreating] = useState(false);
  /** 고른 태그 필터. null 이면 「전체」 */
  const [tag, setTag] = useState<string | null>(null);
  // new=1 을 한 번만 처리한다. 라우트 값을 지우는 사이 효과가 다시 돌아도 시트를 두 번 열지 않는다.
  const handledNew = useRef(false);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const shelfTop = useRef(0);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickingHome, setPickingHome] = useState(false);
  // 카드 사진의 서명 주소 기한이 지나 열리지 않으면 한 번만 다시 읽는다
  const homeRefetched = useRef(false);

  const reload = useCallback(
    () => loadShelf().then((next) => setShelf((now) => keepFeatured(now, next))),
    [],
  );
  useEffect(() => onHomeLookChange(() => void reload()), [reload]);
  const notify = (message: string, actions?: ToastAction[]) =>
    toast.show(message, actions, picking ? overSheet : undefined);
  const visibility = useVisibilitySheet({
    notify: (message, actions) => toast.show(message, actions, overSheet),
    onSaved: () => void reload(),
  });
  useShownEffect(
    useCallback(() => {
      // 서버 룩을 보던 중이면 다시 읽지 못해도 그대로 둔다.
      void loadShelf().then((next) => setShelf((now) => (now?.serverRead && !next.serverRead ? now : keepFeatured(now, next))));
    }, []),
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
          books: [
            ...now.books,
            {
              id: made.id,
              title: made.title,
              lookCount: 0,
              tags: [],
              covers: [],
              visibility: "private",
            },
          ],
        },
    );
    toast.show(`「${made.title}」 룩북을 만들었어요`);
    void reload();
  };

  const empty = shelf !== null && shelf.allLooks.length === 0 && shelf.books.length === 0;
  const home = shelf?.home ?? null;
  const homeKey = home?.chosen?.key ?? null;
  // 「모든 룩」 표지와 「홈 화면 룩」 시트는 홈 화면 룩을 맨 앞에 둔다
  const homeFirstLooks = homeLookFirst(shelf?.allLooks ?? [], bookLookHomeKey, homeKey);
  const firstLook = homeFirstLooks[0];
  const homeLook = home?.chosen?.look ?? null;
  /** 홈 화면 룩이 든 서버 룩북은 표지 첫 그림이 홈 화면 룩이다 */
  const coverOf = (book: ShelfView["books"][number]) =>
    homeLook?.kind === "server" && homeLook.look.inLookbooks.includes(book.id)
      ? homeLook.look.imageUrl
      : book.covers[0];

  const pickHome = async (look: BookLook | null) => {
    setPickingHome(false);
    // 이미 고른 칸을 다시 누르면 그대로 둔다. 다시 저장하면 오린 그림을 지우고 새로 오린다.
    // 서버를 읽지 못했으면 「기본 코디」 로 보여도 저장한 룩이 남아 있을 수 있어 풀기를 한다
    const same = look ? bookLookHomeKey(look) === homeKey : homeKey === null && shelf?.serverRead;
    if (same) return;
    try {
      if (look) {
        const photo =
          look.kind === "device" && look.look.photoKey
            ? ONBOARDING_LOOK_PHOTOS[look.look.photoKey]
            : undefined;
        await setHomeLook(look, photo);
      } else {
        await clearHomeLookChoice();
      }
    } catch {
      toast.show(SAVE_FAILED_MESSAGE);
      return;
    }
    toast.show(HOME_LOOK_CHANGED_MESSAGE);
  };
  const filters = shelfTagFilters(shelf?.books ?? []);
  // 고른 태그가 어느 룩북에서도 빠졌으면 「전체」 로 보고, 고른 값도 지운다
  const picked = tag !== null && filters.includes(tag) ? tag : null;
  useEffect(() => {
    if (tag !== null && picked === null) setTag(null);
  }, [tag, picked]);
  const books = filterBooksByTag(shelf?.books ?? [], picked);

  // 「대표 룩 고르기」 칸: 「모든 룩」 의 서버 완성 룩. 같은 결과는 한 장이다.
  const candidates: FeaturedCandidate[] = (shelf?.allLooks ?? []).flatMap((look) =>
    look.kind === "server"
      ? [
          {
            resultId: look.look.resultId,
            lookId: look.look.lookId,
            imageUrl: look.look.imageUrl,
            isPublic: look.look.resultPublic,
            inLookbook: look.look.inLookbooks.length > 0,
          },
        ]
      : [],
  );

  const publish = async (candidate: FeaturedCandidate, willPick: boolean) => {
    const result = await publishLook(candidate.lookId);
    if (!result.ok) {
      notify(SAVE_FAILED_MESSAGE);
      return false;
    }
    notify(
      willPick
        ? publishedAndFeaturedMessage(result.lookbookTitle)
        : `「${result.lookbookTitle}」에서 이 룩을 공개했어요`,
    );
    void reload();
    return true;
  };

  const saveFeatured = async (resultIds: string[]) => {
    if (saving) return;
    setSaving(true);
    const ok = await saveFeaturedLooks(resultIds);
    setSaving(false);
    if (!ok) {
      toast.show(SAVE_FAILED_MESSAGE, [
        { label: "다시 시도", onPress: () => void saveFeatured(resultIds) },
      ], overSheet);
      return;
    }
    setPicking(false);
    toast.show("대표 룩을 저장했어요");
    void reload();
  };

  const openWorn = (look: FeaturedLook) =>
    router.push({
      pathname: "/lookbook/[id]",
      params: { id: look.lookbookId ?? "all", look: look.lookId, worn: "1" },
    });

  return (
    <View style={styles.screen}>
      <ScrollView ref={scroller} contentContainerStyle={styles.body}>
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
            <SearchIcon color={COLOR.ink} />
          </Pressable>
        </View>
        {shelf && !shelf.serverRead && !empty ? (
          <PartialLoadFailed message={SOME_LOOKS_LOAD_FAILED} onRetry={() => void reload()} />
        ) : null}
        {shelf === null ? (
          <LoadingMark label={LOOKBOOK_LOADING} />
        ) : empty && !shelf.serverRead ? (
          <LoadFailed
            message={LOOKBOOK_LOAD_FAILED}
            onRetry={() => {
              setShelf(null);
              void reload();
            }}
          />
        ) : empty ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>아직 저장한 룩이 없어요</Text>
            <Pressable
              role="button"
              onPress={() => router.navigate("/fitting/coordi")}
              style={styles.emptyButton}
            >
              <Text style={styles.emptyButtonLabel}>코디하러 가기</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {home && shelf.allLooks.length > 0 ? (
              <HomeLookCard
                home={home}
                onOpen={() =>
                  router.push({
                    pathname: "/lookbook/[id]",
                    params: homeLook ? { id: "all", look: homeLook.key } : { id: "all" },
                  })
                }
                onChange={() => setPickingHome(true)}
                onExpired={() => {
                  if (homeRefetched.current) return;
                  homeRefetched.current = true;
                  void reload();
                }}
              />
            ) : null}
            {shelf.visibilityOn && shelf.serverRead && shelf.featured === null ? (
              <PartialLoadFailed message={FEATURED_LOAD_FAILED} onRetry={() => void reload()} />
            ) : null}
            {shelf.visibilityOn && shelf.serverRead && shelf.featured ? (
              <FeaturedLookStage
                looks={shelf.featured}
                max={FEATURED_LOOKS_MAX}
                onPick={() => setPicking(true)}
                onWorn={openWorn}
                onAll={() => scroller.current?.scrollTo({ y: shelfTop.current, animated: true })}
              />
            ) : null}
            <View onLayout={(event) => (shelfTop.current = event.nativeEvent.layout.y)} />
            {filters.length > 0 ? (
              <View role="group" aria-label="태그 필터">
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filters}
                >
                  {[null, ...filters].map((item) => {
                    const on = item === picked;
                    return (
                      <Pressable
                        key={item ?? "전체"}
                        role="button"
                        {...pressedState(on)}
                        onPress={() => setTag(item)}
                        style={[styles.filter, on && styles.filterOn]}
                      >
                        <Text style={[styles.filterLabel, on && styles.filterLabelOn]}>
                          {item === null ? "전체" : `#${item}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
            <View style={styles.shelf}>
              {picked === null ? (
                <BookCover
                  title="모든 룩"
                  count={shelf.allLooks.length}
                  picture={firstLook ? { look: firstLook } : null}
                  onPress={() => router.push({ pathname: "/lookbook/[id]", params: { id: "all" } })}
                />
              ) : null}
              {books.map((book) => {
                const cover = coverOf(book);
                return (
                  <BookCover
                    key={book.id}
                    title={book.title}
                    count={book.lookCount}
                    picture={cover ? { url: cover } : null}
                    tags={book.tags}
                    footer={
                      shelf.visibilityOn ? (
                        <VisibilityPill
                          title={book.title}
                          visibility={book.visibility}
                          onPress={() =>
                            visibility.open({
                              id: book.id,
                              title: book.title,
                              visibility: book.visibility,
                            })
                          }
                        />
                      ) : undefined
                    }
                    onPress={() =>
                      router.push({ pathname: "/lookbook/[id]", params: { id: book.id } })
                    }
                  />
                );
              })}
              {shelf.signedIn && picked === null ? (
                <NewBookCard onPress={() => setCreating(true)} />
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
      <NewLookbookSheet
        visible={creating}
        onClose={() => setCreating(false)}
        onCreate={(title) => void create(title)}
        notify={(message) => toast.show(message, undefined, overSheet)}
      />
      {visibility.sheet}
      <FeaturedLookPickerSheet
        visible={picking}
        candidates={candidates}
        initial={shelf?.featured?.map((look) => look.resultId) ?? []}
        max={FEATURED_LOOKS_MAX}
        busy={saving}
        onNotice={(message, actions) => toast.show(message, actions, overSheet)}
        onPublish={publish}
        onDone={(resultIds) => void saveFeatured(resultIds)}
        onClose={() => setPicking(false)}
      />
      {home ? (
        <HomeLookPickerSheet
          visible={pickingHome}
          home={home}
          looks={homeFirstLooks}
          currentKey={homeLook?.key ?? null}
          onPick={(look) => void pickHome(look)}
          onClose={() => setPickingHome(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  body: { paddingBottom: 32 },
  head: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: SPACE.gutter,
    paddingRight: 6,
  },
  headTitle: { ...TEXT.section, color: COLOR.ink },
  searchButton: {
    width: SIZE.hit,
    height: SIZE.hit,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { alignItems: "center", gap: 8, paddingVertical: 60, paddingHorizontal: 16 },
  emptyTitle: { ...TEXT.section, color: COLOR.ink },
  emptyButton: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 20,
    backgroundColor: COLOR.ink,
  },
  emptyButtonLabel: { color: "#fff", fontSize: 14, fontWeight: "700" },
  filters: { gap: SPACE.s8, paddingHorizontal: SPACE.gutter, paddingBottom: SPACE.s12 },
  filter: {
    height: SIZE.chip,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: SIZE.chip / 2,
    backgroundColor: COLOR.neutral,
  },
  filterOn: { backgroundColor: COLOR.ink },
  filterLabel: { fontSize: 14, fontWeight: "500", color: COLOR.ink },
  filterLabelOn: { color: "#fff" },
  shelf: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: SPACE.s12,
    paddingHorizontal: SPACE.gutter,
    paddingTop: 4,
  },
});
