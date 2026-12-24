import {
  bookPages,
  closetSavedMessage,
  FEATURED_LOOKS_MAX,
  featuredLimitMessage,
  HOME_LOOK_LABEL,
  HOME_LOOK_SET,
  HOME_LOOK_SET_MESSAGE,
  LOOKBOOK_LOAD_FAILED,
  LOOKBOOK_LOADING,
  lookbookRenamedMessage,
  lookPublicMessage,
  moveFollowsMessage,
  NOT_IN_LOOKBOOK_MESSAGE,
  PRIVATE_LOOK_MESSAGE,
  publishedAndFeaturedMessage,
  SAVE_FAILED_MESSAGE,
  UNDO_RESET_NOTICE,
  putBlockedMessage,
  putSheetRows,
  putSheetState,
  stepPage,
  type PutSheetRow,
} from "@nuno/lookbook";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AI_IMAGE_NOTE } from "@nuno/generation";
import { SAMPLE_GARMENTS, type SampleGarmentKey } from "@nuno/outfit";
import { DEFAULT_PRESET_TWIN, presetTwin, type PresetTwinKey } from "@nuno/twin";
import { categoryLabel } from "@nuno/wardrobe";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  copyLook,
  countSamplesToKeep,
  createLookbook,
  keepSamplesInCloset,
  isBookOf,
  loadBook,
  loadFeaturedIds,
  loadWornRows,
  moveLook,
  publishLook,
  saveFeaturedLooks,
  setHomeLook,
  setLookFavorite,
  setLookPublic,
  updateLookbook,
  type BookLook,
  type BookView,
  type WornRow,
} from "../../src/composition/lookbook";
import { findMyPostForResult } from "../../src/composition/feed";
import { wearLookItems } from "../../src/composition/outfit";
import { loadCurrentTwin } from "../../src/composition/twin";
import { useAppToast, type ToastAction } from "../../src/ui/app-toast";
import { useClosetSlotGuard } from "../../src/ui/closet-slot-sheets";
import { BookLookImage } from "../../src/ui/book-look-image";
import { CHERRY } from "../../src/ui/garment-card";
import { HomeLookBadge } from "../../src/ui/home-look-picture";
import { LoadFailed, LoadingMark } from "../../src/ui/load-failed";
import { withRo } from "../../src/ui/korean-particle";
import { LookbookEditSheet, NewLookbookSheet, PutLookSheet } from "../../src/ui/lookbook-sheets";
import { useVisibilitySheet, VisibilityPill } from "../../src/ui/lookbook-visibility-sheet";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { pressedState } from "../../src/ui/pressed-state";
import { COLOR, SIZE } from "../../src/ui/theme";
import { ONBOARDING_LOOK_PHOTOS, SAMPLE_GARMENT_IMAGES } from "../../src/ui/sample-assets";
import { ShareLinkButton } from "../../src/ui/share-link-button";
import { WearTwinSheet } from "../../src/ui/wear-twin-sheet";
import { WornItemsSheet, type WornSheetRow } from "../../src/ui/worn-items-sheet";
import { Text } from "../../src/ui/text";
import { useShownEffect } from "../../src/ui/use-shown-effect";
/** 끝 쪽에서 더 넘기면 쪽 알약 글자가 바뀌어 있는 시간 */
const EDGE_MS = 1200;

/** 「「주말 데이트」로」: 조사는 이름 끝 글자로 고르고 낫표 밖에 붙인다 */
const quotedRo = (title: string) => `「${title}」${withRo(title).slice(title.length)}`;

const GONE_NOTE = "이 휴대폰 「내 옷」에 없어요";

const sheetRowOf = (row: WornRow): WornSheetRow => {
  const sampleKey = row.sampleKey as SampleGarmentKey | null;
  return {
    key: row.key,
    name: row.name,
    fullName: sampleKey ? SAMPLE_GARMENTS[sampleKey].name : undefined,
    categoryLabel: categoryLabel(row.category),
    image: sampleKey
      ? SAMPLE_GARMENT_IMAGES[sampleKey]
      : row.thumbUri
        ? { uri: row.thumbUri }
        : null,
    inCloset: row.inCloset,
    unavailable: row.gone ? GONE_NOTE : undefined,
    sampleKey: sampleKey ?? undefined,
  };
};

const wornCountOf = (look: BookLook) =>
  look.kind === "device" ? look.look.items.length : look.look.wornItems.length;

// 룩북 크게 보기: id 는 `all`(「모든 룩」)이나 서버 룩북 ID 다. 룩을 한 장씩 넘겨 보고, 별과 「룩북에 추가」 를 쓴다.
// 사진이나 오른쪽 아래 「입은 옷 N벌」 을 누르면 입은 옷 시트가 열린다. 아래 고정 줄은 「목록 보기」(룩북 격자)와 「트윈에 입혀 보기」 다.
// 기기 견본 룩(온보딩 「첫 코디」)은 별과 「룩북에 추가」 가 없다. 룩이 한 장이면 이전, 다음 화살표를 두지 않는다.
export default function LookbookBookScreen() {
  const {
    id = "all",
    look: startKey,
    from,
    worn: openWornOnLoad,
  } = useLocalSearchParams<{ id: string; look?: string; from?: string; worn?: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const slots = useClosetSlotGuard();
  // 「옷장에 담기」 를 빠르게 두 번 눌러도 칸 검사와 담기를 한 번만 한다.
  const keeping = useRef(false);
  const [view, setView] = useState<BookView | null | "missing" | "unread">(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [currentKey, setCurrentKey] = useState<string | null>(startKey ?? null);
  const [edge, setEdge] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"put" | "new" | "worn" | "edit" | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [wornRows, setWornRows] = useState<WornRow[]>([]);
  const [wornPicked, setWornPicked] = useState<string[]>([]);
  // 「입힐 트윈 선택」 시트가 열려 있으면 연 순간의 대표 트윈
  const [wearRep, setWearRep] = useState<PresetTwinKey | null>(null);
  const [busy, setBusy] = useState(false);
  const edgeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(edgeTimer.current), []);
  // 사진이 열리지 않아 룩북을 다시 읽은 룩. 다시 읽은 사진도 안 열리면 되풀이하지 않는다.
  const refetched = useRef(new Set<string>());

  const reload = useCallback(async () => {
    const loaded = await loadBook(id);
    // 보던 룩북이 있으면 다시 읽지 못해도 그대로 둔다
    setView((now) => {
      if (!isBookOf(now, id)) return loaded ?? "missing";
      if (loaded === "unread") return now;
      // 대표 룩만 읽지 못했으면 앞서 읽은 것을 쓴다
      return loaded ? { ...loaded, featured: loaded.featured ?? now.featured } : "missing";
    });
    return loaded;
  }, [id]);
  const visibility = useVisibilitySheet({
    notify: (message, actions) => toast.show(message, actions),
    onSaved: () => void reload(),
  });
  // 대표 룩 무대의 「입은 옷 N」 으로 열었으면 그 룩의 입은 옷 시트를 한 번 연다.
  const wornOpened = useRef(false);
  // 입은 옷 시트를 연 채 옷 상세에 다녀오면 「옷장에 있음」 이 바뀌었을 수 있어 시트 줄도 다시 읽는다.
  // 고른 줄은 남기되, 옷 상세에서 지워 고를 수 없게 된 줄은 뺀다.
  const wornLook = useRef<BookLook | null>(null);
  useShownEffect(
    useCallback(() => {
      void reload();
      if (!wornLook.current) return;
      void loadWornRows(wornLook.current).then((rows) => {
        setWornRows(rows);
        setWornPicked((keys) => keys.filter((k) => rows.some((r) => r.key === k && !r.gone)));
      });
    }, [reload]),
  );

  useEffect(() => {
    if (openWornOnLoad !== "1" || wornOpened.current || !isBookOf(view, id)) return;
    const look = view.looks.find((item) => item.key === startKey);
    if (!look) return;
    wornOpened.current = true;
    wornLook.current = look;
    void loadWornRows(look).then((rows) => {
      setWornRows(rows);
      setWornPicked([]);
      setSheet("worn");
    });
  }, [openWornOnLoad, startKey, view]);

  // 「게시물 보기」: 지금 보는 서버 룩의 결과로 올린 내 게시물. 룩을 넘기거나 화면에 돌아올 때 다시 묻는다.
  // 늦게 온 앞 룩의 답이 지금 룩에 붙지 않게 결과 ID 와 함께 둔다.
  const viewResultId = (() => {
    if (!isBookOf(view, id)) return null;
    const list = bookPages(view.looks, favoritesOnly);
    const at = list.findIndex((item) => item.key === currentKey);
    const look = list[at < 0 ? 0 : at];
    return look?.kind === "server" ? look.look.resultId : null;
  })();
  const [myPost, setMyPost] = useState<{ resultId: string; postId: string } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!viewResultId) return;
      let live = true;
      void findMyPostForResult(viewResultId).then((postId) => {
        if (live) setMyPost(postId ? { resultId: viewResultId, postId } : null);
      });
      return () => {
        live = false;
      };
    }, [viewResultId]),
  );

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/lookbook"));
  if (view === null) {
    return (
      <View style={[styles.screen, styles.center]}>
        <LoadingMark label={LOOKBOOK_LOADING} />
      </View>
    );
  }
  if (view === "unread") {
    const retry = () => {
      setView(null);
      void reload();
    };
    return (
      <View style={[styles.screen, styles.center]}>
        <LoadFailed message={LOOKBOOK_LOAD_FAILED} onRetry={retry}>
          <Pressable role="button" onPress={back}>
            <Text style={styles.link}>룩북으로 돌아가기</Text>
          </Pressable>
        </LoadFailed>
      </View>
    );
  }
  if (view === "missing") {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.muted}>이 룩북을 찾지 못했어요</Text>
        <Pressable role="button" onPress={back}>
          <Text style={styles.link}>룩북으로 돌아가기</Text>
        </Pressable>
      </View>
    );
  }

  const book = view;
  const pages = bookPages(book.looks, favoritesOnly);
  const found = pages.findIndex((item) => item.key === currentKey);
  const index = found < 0 ? 0 : found;
  const current: BookLook | undefined = pages[index];
  const favoriteCount = book.looks.filter((item) => item.isFavorite).length;
  const server = current?.kind === "server" ? current : null;
  const isFeatured = server !== null && (book.featured?.includes(server.look.resultId) ?? false);
  const rows = server ? putSheetRows(book.books, book.id, server.look.inLookbooks) : [];
  const pickedRow = rows.find((row) => row.id === picked) ?? null;
  const sheetState = putSheetState(book.id === null ? null : book.title, pickedRow !== null);

  const notify = (message: string, actions?: ToastAction[]) => toast.show(message, actions);

  const isHome = current !== undefined && current.key === book.homeLookKey;

  /** 「홈 화면 룩으로 설정」. 다시 읽으면 그 룩이 1번째 장이 되고, 보던 룩 키가 같아 그 룩에 머문다 */
  const chooseHome = async () => {
    if (!current || busy || isHome) return;
    setBusy(true);
    try {
      const photo =
        current.kind === "device" && current.look.photoKey
          ? ONBOARDING_LOOK_PHOTOS[current.look.photoKey]
          : undefined;
      await setHomeLook(current, photo);
      setCurrentKey(current.key);
      await reload();
      notify(HOME_LOOK_SET_MESSAGE);
    } catch {
      notify(SAVE_FAILED_MESSAGE);
    } finally {
      setBusy(false);
    }
  };

  /** 지금 룩이 목록에서 빠진 뒤 같은 자리의 룩을 연다 */
  const keepPosition = (next: readonly BookLook[]) =>
    setCurrentKey(next[Math.min(index, next.length - 1)]?.key ?? null);

  const step = (delta: 1 | -1) => {
    const moved = stepPage(index, pages.length, delta);
    if (moved.edge) {
      setEdge(moved.edge);
      clearTimeout(edgeTimer.current);
      edgeTimer.current = setTimeout(() => setEdge(null), EDGE_MS);
      return;
    }
    setCurrentKey(pages[moved.index]?.key ?? null);
  };

  const switchFavorites = (on: boolean) => {
    setFavoritesOnly(on);
    // 보던 룩이 새 목록에 있으면 그 자리, 없으면 첫 장이다.
    const next = bookPages(book.looks, on);
    if (!next.some((item) => item.key === currentKey)) setCurrentKey(next[0]?.key ?? null);
  };

  const toggleStar = async () => {
    if (!server || busy) return;
    const on = !server.isFavorite;
    setBusy(true);
    const ok = await setLookFavorite(server.key, on);
    setBusy(false);
    if (!ok) {
      notify("즐겨찾기를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    const looks = book.looks.map((item) =>
      item.kind === "server" && item.look.resultId === server.look.resultId
        ? { ...item, isFavorite: on, look: { ...item.look, isFavorite: on } }
        : item,
    );
    setView({ ...book, looks });
    // 「즐겨찾기만」 에서 별을 풀면 그 룩이 바로 빠진다.
    if (favoritesOnly && !on) keepPosition(bookPages(looks, true));
    notify(on ? "즐겨찾기에 추가했어요" : "즐겨찾기를 해제했어요");
  };

  const openPut = () => {
    setPicked(null);
    setSheet("put");
  };

  const pick = (row: PutSheetRow) => {
    if (row.already) {
      notify(`이미 「${row.title}」 룩북에 있어요`);
      return;
    }
    setPicked(row.id);
  };

  const copy = async () => {
    const blocked = putBlockedMessage("copy", book.id === null ? null : book.title, !!pickedRow);
    if (blocked || !pickedRow || !server) {
      notify(blocked ?? "추가할 룩북을 먼저 골라 주세요");
      return;
    }
    if (busy) return;
    setBusy(true);
    const result = await copyLook(server.key, pickedRow.id);
    setBusy(false);
    if (!result.ok) {
      notify("룩북에 추가하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setSheet(null);
    toast.show(
      result.already
        ? `이미 「${pickedRow.title}」 룩북에 있어요`
        : `「${pickedRow.title}」 룩북에도 추가했어요`,
    );
    void reload();
  };

  // 되돌린 룩은 공개와 대표 룩 자리가 되살아나지 않는다. 옮기기나 되돌리기에서 잃었으면 다시 설정하라고 알린다.
  const undoMove = async (lookId: string, fromLookbookId: string, lostBefore: boolean) => {
    const result = await moveLook(lookId, fromLookbookId);
    if (!result.ok) {
      toast.show("되돌리지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setCurrentKey(lookId);
    await reload();
    const lost = book.visibilityOn && (lostBefore || result.wasPublic || result.unfeatured > 0);
    toast.show(`${quotedRo(book.title)} 되돌렸어요${lost ? `. ${UNDO_RESET_NOTICE}` : ""}`);
  };

  const move = async () => {
    const blocked = putBlockedMessage("move", book.id === null ? null : book.title, !!pickedRow);
    if (blocked || !pickedRow || !server) {
      notify(blocked ?? "옮길 룩북을 먼저 골라 주세요");
      return;
    }
    if (busy) return;
    setBusy(true);
    const result = await moveLook(server.key, pickedRow.id);
    setBusy(false);
    if (!result.ok) {
      notify(
        result.error === "already_in_lookbook"
          ? `이미 「${pickedRow.title}」 룩북에 있어요`
          : "옮기지 못했어요. 잠시 후 다시 시도해 주세요",
      );
      return;
    }
    setSheet(null);
    keepPosition(pages.filter((item) => item.key !== server.key));
    const lookId = server.key;
    const lostBefore = result.wasPublic || result.unfeatured > 0;
    toast.show(`「${pickedRow.title}」 룩북으로 옮겼어요`, [
      {
        label: "되돌리기",
        onPress: () => void undoMove(lookId, result.fromLookbookId, lostBefore),
      },
    ]);
    void reload();
  };

  /** 「이 룩 비공개」/「이 룩 공개 중」 칩 */
  const toggleLookPublic = async () => {
    if (!server || busy) return;
    const on = !server.look.isPublic;
    setBusy(true);
    const result = await setLookPublic(server.key, on);
    setBusy(false);
    if (!result.ok) {
      notify(SAVE_FAILED_MESSAGE);
      return;
    }
    notify(lookPublicMessage(on, result.unfeatured));
    void reload();
  };

  /** 「대표 룩에 추가」 를 저장한다. 공개 룩만 받는다 */
  const addFeatured = async (
    featured: readonly string[],
    resultId: string,
    publishedTitle: string | null,
  ) => {
    setBusy(true);
    const ok = await saveFeaturedLooks([...featured, resultId]);
    setBusy(false);
    if (!ok) {
      notify(SAVE_FAILED_MESSAGE);
      return;
    }
    notify(publishedTitle ? publishedAndFeaturedMessage(publishedTitle) : "대표 룩에 추가했어요");
    void reload();
  };

  const featureLook = async () => {
    if (!server || busy || isFeatured) return;
    let featured = book.featured;
    if (featured === null) {
      setBusy(true);
      featured = await loadFeaturedIds();
      setBusy(false);
      if (featured === null) {
        notify(SAVE_FAILED_MESSAGE);
        return;
      }
      if (featured.includes(server.look.resultId)) {
        setView({ ...book, featured });
        return;
      }
    }
    const before = featured;
    // 상한은 「공개하기」 전에 본다. 공개만 되고 대표 룩에는 못 드는 일을 막는다
    if (before.length >= FEATURED_LOOKS_MAX) {
      notify(featuredLimitMessage(FEATURED_LOOKS_MAX));
      return;
    }
    if (server.look.resultPublic) {
      await addFeatured(before, server.look.resultId, null);
      return;
    }
    if (server.look.inLookbooks.length === 0) {
      notify(NOT_IN_LOOKBOOK_MESSAGE);
      return;
    }
    const target = server;
    notify(PRIVATE_LOOK_MESSAGE, [
      {
        label: "공개하기",
        onPress: () =>
          void publishLook(target.key).then(async (result) => {
            if (!result.ok) {
              notify(SAVE_FAILED_MESSAGE);
              return;
            }
            await addFeatured(before, target.look.resultId, result.lookbookTitle);
          }),
      },
    ]);
  };

  /** 「룩북 편집」 의 「저장」. 머리 줄 제목과 태그 줄을 다시 읽기 전에 바로 바꾼다 */
  const saveEdit = async (title: string, tags: string[]) => {
    if (book.id === null || busy) return;
    setBusy(true);
    const saved = await updateLookbook(book.id, title, tags);
    setBusy(false);
    if (!saved) {
      notify("룩북을 저장하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setSheet(null);
    setView({ ...book, title: saved.title, tags: saved.tags });
    toast.show(
      saved.title === book.title ? "룩북을 저장했어요" : lookbookRenamedMessage(saved.title),
    );
    void reload();
  };

  const create = async (title: string) => {
    const made = await createLookbook(title);
    if (!made) {
      notify("룩북을 만들지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    // 만든 뒤 「룩북에 추가」 로 돌아와 새 룩북을 골라 둔다. 넣는 것은 사용자가 고른다.
    await reload();
    setPicked(made.id);
    setSheet("put");
    toast.show(`「${made.title}」 룩북을 만들었어요`);
  };

  const openWorn = async (look: BookLook) => {
    wornLook.current = look;
    setWornRows(await loadWornRows(look));
    setWornPicked([]);
    setSheet("worn");
  };

  /**
   * 룩 옷 키의 옷을 지금 코디에 입히고 「코디」 로 간다. 이 휴대폰에서 입힐 옷이 없으면 알리기만 한다.
   * on 을 주면 대표 트윈이 아닌 그 트윈의 지금 코디에 입히고 코디 무대를 그 트윈으로 연다.
   */
  const wear = async (
    keys: readonly string[],
    message: (count: number) => string,
    on?: PresetTwinKey,
    rows: readonly WornRow[] = wornRows,
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      // 만들 때 고른 착용 방식도 함께 옮긴다.
      const count = await wearLookItems(keys, on, new Map(rows.map((row) => [row.key, row.wear])));
      if (count === 0) {
        notify("이 휴대폰에서 입힐 수 있는 옷이 없어요");
        return;
      }
      setSheet(null);
      setWearRep(null);
      if (router.canDismiss()) router.dismissAll();
      if (on) router.navigate({ pathname: "/fitting/coordi", params: { twin: on } });
      else router.navigate("/fitting/coordi");
      toast.show(message(count));
    } catch {
      notify("트윈에 입히지 못했어요. 다시 눌러 주세요");
    } finally {
      setBusy(false);
    }
  };

  const wearAll = async (look: BookLook, twinKey: PresetTwinKey, rep: PresetTwinKey) => {
    const rows = await loadWornRows(look);
    await wear(
      rows.map((row) => row.key),
      () => `${presetTwin(twinKey).name}에게 입혔어요`,
      twinKey === rep ? undefined : twinKey,
      rows,
    );
  };

  const keepWorn = async () => {
    if (busy || !current) return;
    setBusy(true);
    try {
      const chosen = wornRows.filter((row) => wornPicked.includes(row.key));
      const result = await keepSamplesInCloset(
        chosen.flatMap((row) => {
          const sampleKey = row.sampleKey as SampleGarmentKey | null;
          if (!sampleKey) return [];
          return [
            {
              sampleKey,
              name: row.name,
              category: row.category,
              image: SAMPLE_GARMENT_IMAGES[sampleKey],
            },
          ];
        }),
      );
      setWornPicked([]);
      setWornRows(await loadWornRows(current));
      notify(closetSavedMessage(result.added, chosen.length - result.added), [
        {
          label: "옷장에서 보기",
          onPress: () => {
            setSheet(null);
            if (router.canDismiss()) router.dismissAll();
            router.navigate({ pathname: "/fitting/closet", params: { closet: "wanted" } });
          },
        },
      ]);
    } catch {
      notify("옷장에 담지 못했어요. 다시 눌러 주세요");
    } finally {
      setBusy(false);
    }
  };

  // 담을 벌 수가 남은 칸보다 많으면 한 벌도 넣지 않고 「옷장 N칸이 다 찼어요」 를 연다.
  const keepWornIfRoom = async () => {
    if (busy || !current || keeping.current) return;
    keeping.current = true;
    try {
      const keys = wornRows.flatMap((row) =>
        wornPicked.includes(row.key) && row.sampleKey ? [row.sampleKey] : [],
      );
      const adding = await countSamplesToKeep(keys);
      if (adding === 0) await keepWorn();
      else await slots.guard(adding, keepWorn);
    } finally {
      keeping.current = false;
    }
  };

  /** 입은 옷 시트의 옷 줄: 기본 제공 옷은 기본 제공 옷 상세, 옷장 옷은 옷 상세를 연다 */
  const openWornGarment = (key: string) => {
    if (key.startsWith("s:")) {
      router.push({ pathname: "/garment/sample/[key]", params: { key: key.slice(2) } });
    } else if (key.startsWith("g:")) {
      router.push({ pathname: "/garment/[id]", params: { id: key.slice(2) } });
    }
  };

  // 목록 보기(격자)에서 연 화면이면 그 격자로 돌아가 쌓인 화면이 늘지 않게 한다.
  const toGrid = () => {
    if (from === "grid" && router.canGoBack()) router.back();
    else router.push({ pathname: "/lookbook-grid/[id]", params: { id } });
  };

  return (
    <View testID="lookbook-book" style={styles.screen}>
      <OverlayHeader
        title={book.title}
        onBack={back}
        right={
          // 「모든 룩」 은 이름과 태그를 바꿀 수 없어 ⋯ 를 두지 않는다
          book.id !== null ? (
            <Pressable
              role="button"
              aria-label="룩북 편집"
              onPress={() => setSheet("edit")}
              style={styles.more}
            >
              <Text style={styles.moreIcon}>⋯</Text>
            </Pressable>
          ) : undefined
        }
      />
      <View style={styles.chips}>
        <Pressable
          role="button"
          {...pressedState(!favoritesOnly)}
          onPress={() => switchFavorites(false)}
          style={[styles.chip, !favoritesOnly && styles.chipOn]}
        >
          <Text style={[styles.chipLabel, !favoritesOnly && styles.chipLabelOn]}>
            전체 {book.looks.length}
          </Text>
        </Pressable>
        <Pressable
          role="button"
          {...pressedState(favoritesOnly)}
          onPress={() => switchFavorites(true)}
          style={[styles.chip, favoritesOnly && styles.chipOn]}
        >
          <Text style={[styles.chipLabel, favoritesOnly && styles.chipLabelOn]}>
            즐겨찾기만 {favoriteCount}
          </Text>
        </Pressable>
        {book.visibilityOn && book.id !== null && book.visibility ? (
          <VisibilityPill
            title={book.title}
            visibility={book.visibility}
            onPress={() => {
              if (book.id === null || !book.visibility) return;
              visibility.open(
                { id: book.id, title: book.title, visibility: book.visibility },
                book.looks.flatMap((item) =>
                  item.kind === "server"
                    ? [
                        {
                          lookId: item.look.lookId,
                          imageUrl: item.look.imageUrl,
                          isPublic: item.look.isPublic,
                        },
                      ]
                    : [],
                ),
              );
            }}
          />
        ) : null}
        {book.tags.length > 0 ? (
          <Text style={styles.tagLine} numberOfLines={1} aria-label="룩북 태그">
            {book.tags.map((tag) => `#${tag}`).join("  ")}
          </Text>
        ) : null}
      </View>

      {!current ? (
        favoritesOnly ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>즐겨찾기한 룩이 없어요</Text>
            <Pressable
              role="button"
              onPress={() => {
                setFavoritesOnly(false);
                setCurrentKey(book.looks[0]?.key ?? null);
              }}
              style={styles.emptyButton}
            >
              <Text style={styles.emptyButtonLabel}>전체 룩 보기</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>아직 룩이 없어요</Text>
          </View>
        )
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.photo}>
            <Pressable
              role="button"
              aria-label={`${current.title}, 입은 옷 보기`}
              onPress={() => void openWorn(current)}
              style={styles.fill}
            >
              <BookLookImage
                look={current}
                label={current.kind === "server" ? "완성 룩 사진" : current.title}
                onLoad={() => refetched.current.delete(current.key)}
                onError={() => {
                  // 오래 머물러 서명 주소 기한이 지났다. 한 번만 다시 읽어 새 주소를 받는다.
                  if (refetched.current.has(current.key)) return;
                  refetched.current.add(current.key);
                  void reload();
                }}
              />
            </Pressable>
            <View style={styles.photoTop} pointerEvents="box-none">
              <View style={styles.pill}>
                <Text style={styles.pillLabel}>{edge ?? `${index + 1} / ${pages.length}`}</Text>
              </View>
              {isHome ? <HomeLookBadge variant="page" /> : null}
            </View>
            {server ? (
              <Pressable
                role="button"
                aria-label={server.isFavorite ? "즐겨찾기 해제" : "즐겨찾기"}
                onPress={() => void toggleStar()}
                style={styles.starHit}
              >
                <View style={styles.star}>
                  <Text style={[styles.starIcon, server.isFavorite && styles.starOn]}>
                    {server.isFavorite ? "★" : "☆"}
                  </Text>
                </View>
              </Pressable>
            ) : null}
            {pages.length > 1 ? (
              <>
                <Pressable
                  role="button"
                  aria-label="이전 룩"
                  onPress={() => step(-1)}
                  style={[styles.arrow, styles.arrowLeft, index === 0 && styles.arrowFaded]}
                >
                  <Text style={styles.arrowIcon}>‹</Text>
                </Pressable>
                <Pressable
                  role="button"
                  aria-label="다음 룩"
                  onPress={() => step(1)}
                  style={[
                    styles.arrow,
                    styles.arrowRight,
                    index === pages.length - 1 && styles.arrowFaded,
                  ]}
                >
                  <Text style={styles.arrowIcon}>›</Text>
                </Pressable>
              </>
            ) : null}
            <Pressable
              role="button"
              aria-label={`입은 옷 ${wornCountOf(current)}벌 보기`}
              onPress={() => void openWorn(current)}
              style={styles.wornPill}
            >
              <Text style={styles.wornPillLabel}>입은 옷 {wornCountOf(current)}벌</Text>
            </Pressable>
          </View>
          {server ? <Text style={styles.aiNote}>{AI_IMAGE_NOTE}</Text> : null}
          <Text style={styles.title}>{current.title}</Text>
          <View style={styles.actions}>
            <Pressable
              role="button"
              disabled={isHome}
              aria-label={isHome ? HOME_LOOK_LABEL : HOME_LOOK_SET}
              onPress={() => void chooseHome()}
              style={[styles.action, styles.homeAction, isHome && styles.actionOn]}
            >
              {isHome ? <Text style={[styles.actionLabel, styles.actionLabelOn]}>✓</Text> : null}
              <Text style={[styles.actionLabel, isHome && styles.actionLabelOn]}>
                {isHome ? HOME_LOOK_LABEL : HOME_LOOK_SET}
              </Text>
            </Pressable>
            {server ? (
              <>
                <Pressable role="button" onPress={openPut} style={styles.action}>
                  <Text style={styles.actionLabel}>룩북에 추가</Text>
                </Pressable>
                <ShareLinkButton lookId={server.key} variant="chip" />
                {book.visibilityOn ? (
                  <Pressable
                    role="button"
                    aria-disabled={isFeatured}
                    onPress={() => void featureLook()}
                    style={[
                      styles.action,
                      isFeatured && styles.actionOn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.actionLabel,
                        isFeatured && styles.actionLabelOn,
                      ]}
                    >
                      {isFeatured
                        ? "대표 룩이에요"
                        : "대표 룩에 추가"}
                    </Text>
                  </Pressable>
                ) : null}
                {book.visibilityOn &&
                book.visibility === "partial" &&
                server.look.lookbookId === book.id ? (
                  <Pressable
                    role="button"
                    {...pressedState(server.look.isPublic)}
                    onPress={() => void toggleLookPublic()}
                    style={[styles.action, server.look.isPublic && styles.actionOn]}
                  >
                    <Text
                      style={[styles.actionLabel, server.look.isPublic && styles.actionLabelOn]}
                    >
                      {server.look.isPublic ? "이 룩 공개 중" : "이 룩 비공개"}
                    </Text>
                  </Pressable>
                ) : null}
                {myPost && myPost.resultId === server.look.resultId ? (
                  <Pressable
                    role="button"
                    onPress={() => router.push({ pathname: "/post/[postId]", params: { postId: myPost.postId } })}
                    style={styles.action}
                  >
                    <Text style={styles.actionLabel}>게시물 보기</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
          </View>
        </ScrollView>
      )}

      {current ? (
        <OverlayFooter row style={styles.bar}>
          <Pressable role="button" onPress={toGrid} style={[styles.barButton, styles.barAll]}>
            <Text style={styles.barAllLabel}>목록 보기</Text>
          </Pressable>
          <Pressable
            role="button"
            disabled={busy}
            onPress={() => void loadCurrentTwin().then(setWearRep)}
            style={[styles.barButton, styles.barWear]}
          >
            <Text style={styles.barWearLabel}>트윈에 입혀 보기</Text>
          </Pressable>
        </OverlayFooter>
      ) : null}

      <WearTwinSheet
        visible={wearRep !== null && current !== undefined}
        representative={wearRep ?? DEFAULT_PRESET_TWIN}
        busy={busy}
        onWear={(twinKey) => {
          if (current && wearRep) void wearAll(current, twinKey, wearRep);
        }}
        onClose={() => setWearRep(null)}
      />
      <WornItemsSheet
        visible={sheet === "worn" && current !== undefined}
        rows={wornRows.map(sheetRowOf)}
        picked={wornPicked}
        onPick={setWornPicked}
        onKeep={() => void keepWornIfRoom()}
        onWear={() => void wear(wornPicked, (count) => `${count}벌을 트윈에 입혔어요`)}
        onNotice={notify}
        onClose={() => setSheet(null)}
        onOpen={openWornGarment}
      />
      <PutLookSheet
        visible={sheet === "put" && server !== null}
        lookTitle={current?.title ?? ""}
        rows={rows}
        picked={pickedRow?.id ?? null}
        state={sheetState}
        onPick={pick}
        onNew={() => setSheet("new")}
        onCopy={() => void copy()}
        onMove={() => void move()}
        onClose={() => setSheet(null)}
        followNote={
          book.visibilityOn && book.id !== null && pickedRow
            ? moveFollowsMessage(pickedRow.title)
            : null
        }
      />
      <LookbookEditSheet
        book={sheet === "edit" && book.id !== null ? book : null}
        onClose={() => setSheet(null)}
        onSave={(title, tags) => void saveEdit(title, tags)}
        notify={notify}
      />
      <NewLookbookSheet
        visible={sheet === "new"}
        onClose={() => setSheet("put")}
        onCreate={(title) => void create(title)}
        notify={notify}
      />
      {visibility.sheet}
      {slots.sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  center: { alignItems: "center", justifyContent: "center", gap: 10 },
  more: { width: SIZE.hit, height: SIZE.hit, alignItems: "center", justifyContent: "center" },
  moreIcon: { fontSize: 22, lineHeight: 24, fontWeight: "700", color: COLOR.ink },
  tagLine: { flex: 1, textAlign: "right", fontSize: 13, color: COLOR.sub },
  chips: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: "#F6F5F3" },
  chipOn: { backgroundColor: "#151314" },
  chipLabel: { fontSize: 14, fontWeight: "700", color: "#151314" },
  chipLabelOn: { color: "#fff" },
  body: { paddingHorizontal: 8, paddingBottom: 130, gap: 12 },
  photo: { aspectRatio: 3 / 4, overflow: "hidden", borderRadius: 14 },
  fill: { flex: 1 },
  photoTop: { position: "absolute", top: 12, left: 10, flexDirection: "row", gap: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "rgba(21,19,20,0.72)",
  },
  pillLabel: { color: "#fff", fontSize: 12, fontWeight: "700" },
  starHit: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  star: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: "#fff",
  },
  starIcon: { fontSize: 20, lineHeight: 22, color: "#151314" },
  starOn: { color: CHERRY },
  arrow: {
    position: "absolute",
    top: "50%",
    width: 40,
    height: 40,
    marginTop: -20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  arrowLeft: { left: 6 },
  arrowRight: { right: 6 },
  arrowFaded: { opacity: 0.45 },
  arrowIcon: { fontSize: 24, lineHeight: 26, color: "#151314" },
  wornPill: {
    position: "absolute",
    right: 10,
    bottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: "#fff",
  },
  wornPillLabel: { fontSize: 13, fontWeight: "700", color: "#151314" },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#fff" },
  barButton: { height: 52, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  barAll: { flex: 1, backgroundColor: "#F6F5F3" },
  barAllLabel: { fontSize: 15, fontWeight: "700", color: "#151314" },
  barWear: { flex: 2, backgroundColor: "#151314" },
  barWearLabel: { fontSize: 16, fontWeight: "700", color: "#fff" },
  title: { paddingHorizontal: 8, fontSize: 18, fontWeight: "800", color: "#151314" },
  // 사진 바로 아래 회색 작은 글자. 본문 사이 간격 12 를 줄여 사진에 붙인다
  aiNote: { marginTop: -6, paddingHorizontal: 8, fontSize: 11, color: "#5F5C56" },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 8,
  },
  action: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 20,
    backgroundColor: "#F6F5F3",
  },
  actionLabel: { fontSize: 14, fontWeight: "600", color: "#151314" },
  actionOn: { backgroundColor: "#FBE9EC" },
  homeAction: { flexDirection: "row", alignItems: "center", gap: 4 },
  actionLabelOn: { color: CHERRY },
  muted: { fontSize: 14, color: "#5F5C56", textAlign: "center" },
  link: { fontSize: 14, fontWeight: "700", color: "#151314" },
  empty: { alignItems: "center", gap: 8, paddingTop: 80, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 17, fontWeight: "700", color: "#151314" },
  emptyButton: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: "#F6F5F3",
  },
  emptyButtonLabel: { fontSize: 15, fontWeight: "700", color: "#151314" },
});
