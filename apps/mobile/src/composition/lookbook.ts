import { toKstDateString } from "@nuno/clock";
import {
  clearHomeLook,
  homeLookFirst,
  homeLookKey,
  listLooks,
  lookTitleFromNames,
  readHomeLook,
  resolveHomeLook,
  saveHomeLook,
  setHomeLookCutout,
  type Look,
  type LookbookSummary,
  type LookbookVisibility,
} from "@nuno/lookbook";
import { isSampleGarmentKey, SAMPLE_GARMENTS } from "@nuno/outfit";
import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import {
  closetIdsInLook,
  countLooksByGarment,
  insertGarment,
  listClosetSampleGarments,
  listClosetSampleKeys,
  readGarment,
  type ClosetKey,
  type GarmentCategory,
  type GarmentColor,
  type GarmentFeedSource,
} from "@nuno/wardrobe";
import { apiRequest, hasApiServer } from "../adapters/api-client";
import { assetFileUri } from "../adapters/asset-file";
import { exposeDevHook } from "../adapters/dev-hooks";
import { garmentMedia } from "../adapters/garment-media";
import { lookCutout } from "../adapters/look-cutout";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { canUseLookbookVisibility, forgetSession, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import { loadCurrentTwin, loadTwinParams } from "./twin";
import { notifyClosetChanged } from "./wardrobe";

// 룩북: 저장한 룩을 읽고, 룩의 입은 옷(견본 옷)을 「담은 옷」 칸에 담는다.
// 서버 주소가 있고 가입했으면 서버 완성 룩과 룩북 여러 권을 함께 읽는다. 아니면 기기 견본 룩만이다.

export interface LookbookView {
  looks: Look[];
  /** 지금 트윈. 「트윈에 입혀 보기」 는 룩을 저장한 트윈이 아니라 지금 트윈에 입힌다 */
  twinKey: string;
  /** 두 칸 어디든 남아 있는 견본 옷 키(입은 옷 시트 「옷장에 있음」) */
  inCloset: string[];
}

export async function loadLookbook(): Promise<LookbookView> {
  const { db } = await getDeviceDb();
  const [looks, inCloset, twinKey] = await Promise.all([
    listLooks(db),
    listClosetSampleKeys(db),
    loadCurrentTwin(),
  ]);
  return { looks, inCloset, twinKey };
}

export function newLookId(): string {
  return uuidGenerator.next();
}

export function nowIso(): string {
  return systemClock.now().toISOString();
}

/** 견본 옷 이름 앞말로 고르는 색. 모르면 베이지다 */
const COLOR_WORDS: [string, GarmentColor][] = [
  ["블랙", "black"],
  ["화이트", "white"],
  ["아이보리", "white"],
  ["크림", "white"],
  ["그레이", "gray"],
  ["차콜", "gray"],
  ["베이지", "beige"],
  ["브라운", "brown"],
  ["네이비", "navy"],
  ["레드", "red"],
];

function colorOf(name: string): GarmentColor {
  return COLOR_WORDS.find(([word]) => name.startsWith(word))?.[1] ?? "beige";
}

/** 입은 옷 시트에서 고른 견본 옷. image 는 설치 파일 그림 모듈이다 */
export interface SampleToKeep {
  sampleKey: string;
  name: string;
  category: GarmentCategory;
  image: unknown;
}

/** 「옷장에 담기」 로 실제로 옷장에 들어갈 벌 수. 이미 옷장에 있는 견본 옷은 세지 않는다 */
export async function countSamplesToKeep(sampleKeys: readonly string[]): Promise<number> {
  const { db } = await getDeviceDb();
  const inCloset = new Set(await listClosetSampleKeys(db));
  return new Set(sampleKeys.filter((key) => !inCloset.has(key))).size;
}

/**
 * 「옷장에 담기」: 옷장에 없는 견본 옷을 「담은 옷」 칸에 담는다. 담은 수와 이미 있던 수를 돌려준다.
 * 그림은 설치 파일 견본 그림을 옷 폴더에 쓴다. 넣은 길은 sample, 견본 키를 함께 남긴다.
 * 남의 게시물에서 담으면 그 글쓴이를 피드 출처로 남긴다.
 */
export async function keepSamplesInCloset(
  picked: readonly SampleToKeep[],
  feedSource?: GarmentFeedSource,
): Promise<{ added: number; already: number; addedIds: string[] }> {
  const { db } = await getDeviceDb();
  const inCloset = new Set(await listClosetSampleKeys(db));
  const missing = picked.filter((item) => !inCloset.has(item.sampleKey));
  const addedIds: string[] = [];
  for (const item of missing) {
    const id = uuidGenerator.next();
    const files = await garmentMedia.storeImage(id, await assetFileUri(item.image));
    await db
      .transaction((tx) =>
        insertGarment(
          tx,
          {
            ...files,
            id,
            closet: "wanted",
            category: item.category,
            color: colorOf(item.name),
            name: item.name,
            brand: null,
            seasons: [],
            priceKrw: null,
            linkUrl: null,
            sizeLabel: null,
            measurements: {},
            placement: null,
            accessorySpot: null,
            cutoutSource: "fixture",
            maskEdited: false,
            method: "sample",
            hadPerson: false,
            sampleKey: item.sampleKey,
            // 이미 옷장에 있던 견본 옷은 출처를 바꾸지 않는다
            feedSource,
          },
          nowIso(),
        ),
      )
      .catch(async (error: unknown) => {
        await garmentMedia.remove(id);
        throw error;
      });
    addedIds.push(id);
  }
  if (missing.length > 0) notifyClosetChanged();
  return { added: missing.length, already: picked.length - missing.length, addedIds };
}

/** 기본 제공 옷 상세의 「옷장에 담기 / 옷장에 있어요」: 그 옷이 옷장에 있으면 옷 ID 와 칸, 없으면 null */
export async function findSampleInCloset(
  sampleKey: string,
): Promise<{ garmentId: string; closet: ClosetKey } | null> {
  const { db } = await getDeviceDb();
  const owned = await listClosetSampleGarments(db);
  for (const row of owned) {
    if (row.sampleKey !== sampleKey) continue;
    const garment = await readGarment(db, row.garmentId);
    if (garment) return { garmentId: garment.id, closet: garment.closet };
  }
  return null;
}

/**
 * 웹 개발 빌드 시험 함수 `nunoAddBuiltInGarments(count)` 를 건다. 옷장이 찬 화면을 e2e 가 만들 때 쓴다.
 * 기본 제공 옷 그림을 차례로 돌려 「내 옷」 에 count 벌을 넣는다. 옷 추가와 같은 저장 함수(insertGarment)를 쓴다.
 * 견본 키를 남기지 않아 입은 옷 시트의 「옷장에 있음」 에는 걸리지 않는다. 아이폰 설치 파일에서는 걸지 않는다.
 */
export function exposeBuiltInGarmentFiller(images: Readonly<Record<string, unknown>>): void {
  exposeDevHook("nunoAddBuiltInGarments", async (count) => {
    const keys = Object.keys(SAMPLE_GARMENTS).filter(isSampleGarmentKey);
    const { db } = await getDeviceDb();
    for (let index = 0; index < count; index += 1) {
      const key = keys[index % keys.length];
      if (!key) return;
      const sample = SAMPLE_GARMENTS[key];
      const id = uuidGenerator.next();
      const files = await garmentMedia.storeImage(id, await assetFileUri(images[key]));
      await db.transaction((tx) =>
        insertGarment(
          tx,
          {
            ...files,
            id,
            closet: "mine",
            category: sample.category,
            color: colorOf(sample.name),
            name: sample.name,
            brand: null,
            seasons: [],
            priceKrw: null,
            linkUrl: null,
            sizeLabel: null,
            measurements: {},
            placement: null,
            accessorySpot: null,
            cutoutSource: "fixture",
            maskEdited: false,
            method: "sample",
            hadPerson: false,
          },
          nowIso(),
        ),
      );
    }
    notifyClosetChanged();
  });
}

/** 영수증 카드의 오늘 날짜: 짧게 「11.25」, 길게 「11월 25일」(한국 날짜) */
export function todayLabels(): { short: string; long: string } {
  const [, month = "1", day = "1"] = toKstDateString(systemClock.now()).split("-");
  return { short: `${month}.${day}`, long: `${Number(month)}월 ${Number(day)}일` };
}

/** 서버에 저장한 완성 룩 줄 하나(`GET /v1/looks`) */
export interface ServerLook {
  lookId: string;
  resultId: string;
  /** 서명 주소. 기한이 지나면 다시 읽는다 */
  imageUrl: string;
  /** 만들 때 보낸 입은 옷: id 는 견본 옷 `s:<키>`, 옷장 옷 `g:<옷 ID>` 다. wear 는 「옷 조정」 착용 방식이다 */
  wornItems: { id?: unknown; name?: unknown; wear?: unknown }[];
  isFavorite: boolean;
  savedAt: string;
  /** null 이면 「모든 룩」 줄이다 */
  lookbookId: string | null;
  /** 그 결과가 든 룩북 ID 들 */
  inLookbooks: string[];
  /** 「일부 공개」 룩북에서 고른 줄이다(이 줄) */
  isPublic: boolean;
  /** 그 결과가 어느 룩북에서든 남에게 보인다 */
  resultPublic: boolean;
  /** 그 결과가 대표 룩이다 */
  featured: boolean;
  /** 그 결과를 만든 트윈의 프리셋 키. 판 0033 전 서버이거나 프리셋이 아니면 비어 있다 */
  twinKey?: string | null;
}

/** 대표 룩 하나(`GET /v1/featured-looks`). 무대가 순서대로 보인다 */
export interface FeaturedLook {
  resultId: string;
  /** 「입은 옷」 시트를 열 줄 */
  lookId: string;
  /** 그 줄의 룩북. 「모든 룩」 줄이면 null 이다 */
  lookbookId: string | null;
  position: number;
  imageUrl: string;
  wornItems: { id?: unknown; name?: unknown }[];
}

/** 룩북 크게 보기와 홈 카드가 보이는 룩. 기기 견본 룩(온보딩 「첫 코디」)과 서버 완성 룩 둘이다 */
export type BookLook =
  | { kind: "device"; key: string; title: string; savedAt: string; isFavorite: false; look: Look }
  | {
      kind: "server";
      key: string;
      title: string;
      savedAt: string;
      isFavorite: boolean;
      look: ServerLook;
    };

/** 책장의 서버 룩북 한 권. covers 는 앞 룩 1~4장의 서명 주소다 */
export interface ShelfBook extends LookbookSummary {
  covers: string[];
  visibility: LookbookVisibility;
}

/** 홈 화면 룩. 오린 그림이 있으면 cutoutUri 다 */
export interface ChosenHomeLook {
  /** 룩북 순서를 맞출 홈 화면 룩 키 */
  key: string;
  /** 서버를 읽지 못해 룩을 찾지 못했으면 null 이다. 그때는 오린 그림만 보인다 */
  look: BookLook | null;
  cutoutUri: string | null;
  /** 그 룩을 만든 트윈. 모르면 null */
  twinKey: string | null;
}

/** 홈 무대와 「홈 화면 룩」 카드가 그릴 것 */
export interface HomeLookView {
  /** 대표 트윈과 저장한 헤어, 메이크업. 홈 화면 룩이 없을 때 기본 코디를 그린다 */
  rep: PresetTwinKey;
  repLook: Pick<TwinParams, "hair" | "makeup">;
  /** 고른 홈 화면 룩. 고르지 않았거나 풀렸으면 null */
  chosen: ChosenHomeLook | null;
}

export interface ShelfView {
  /** 가입해서 서버 룩북을 쓸 수 있다(「새 룩북」 카드) */
  signedIn: boolean;
  /** 서버 룩을 다 읽었다. 가입 전이나 서버 없는 빌드는 참이고, 요청이 실패했을 때만 거짓이다 */
  serverRead: boolean;
  home: HomeLookView;
  /** 「모든 룩」: 기기 견본 룩과 서버 완성 룩, 최근 저장 순 */
  allLooks: BookLook[];
  books: ShelfBook[];
  /** 공개 범위 알약, 대표 룩 무대를 보인다(스위치가 켜졌고 가입했다) */
  visibilityOn: boolean;
  /** 대표 룩, 순서대로. visibilityOn 이 아니면 빈 목록이고, 읽지 못했으면 null 이다 */
  featured: FeaturedLook[] | null;
}

export interface BookView {
  /** null 이면 「모든 룩」 */
  id: string | null;
  title: string;
  /** # 없이 저장한 태그. 「모든 룩」 은 빈 목록이다 */
  tags: string[];
  looks: BookLook[];
  /** 「룩북에 추가」 줄로 쓸 서버 룩북 */
  books: ShelfBook[];
  /** 서버 룩북의 공개 범위. 「모든 룩」 은 null 이다 */
  visibility: LookbookVisibility | null;
  /** 공개 범위 알약과 칩을 보인다 */
  visibilityOn: boolean;
  /** 대표 룩 결과 ID, 순서대로. 읽지 못했으면 null 이다. 빈 목록으로 보고 저장하면 앞서 고른 대표 룩이 지워진다 */
  featured: string[] | null;
  /** 홈 화면 룩의 룩 키(`BookLook.key`). 이 룩북에 없거나 고르지 않았으면 null */
  homeLookKey: string | null;
}

const deviceLook = (look: Look): BookLook => ({
  kind: "device",
  key: `device:${look.id}`,
  title: look.title,
  savedAt: look.createdAt,
  isFavorite: false,
  look,
});

const serverLook = (look: ServerLook): BookLook => ({
  kind: "server",
  key: look.lookId,
  title: lookTitleFromNames(
    look.wornItems
      .map((item) => item.name)
      .filter((name): name is string => typeof name === "string"),
  ),
  savedAt: look.savedAt,
  isFavorite: look.isFavorite,
  look,
});

const newestFirst = (a: BookLook, b: BookLook) => b.savedAt.localeCompare(a.savedAt);

/** 서버 룩북을 쓸 수 있으면 세션 토큰, 아니면 null(서버 없는 빌드, 가입 전) */
async function lookbookToken(): Promise<string | null> {
  return hasApiServer() ? sessionToken() : null;
}

/** 요청이 실패하면 null. 서버가 세션을 받지 않으면(401) 기기 세션을 지우고 signed_out 이다 */
async function serverShelf(
  token: string,
): Promise<{ looks: ServerLook[]; books: ShelfBook[] } | "signed_out" | null> {
  const [looks, shelf] = await Promise.all([
    apiRequest<{ looks: ServerLook[] }>("/v1/looks?lookbook=all", { token }),
    apiRequest<{ allCount: number; books: ShelfBook[] }>("/v1/lookbooks", { token }),
  ]);
  if (!looks.ok || !shelf.ok) {
    if ([looks, shelf].some((result) => !result.ok && result.status === 401)) {
      await forgetSession();
      return "signed_out";
    }
    return null;
  }
  // 판 0025 전 서버는 tags 를 주지 않는다. 빈 목록으로 받는다
  const books = shelf.data.books.map((book) => ({
    ...book,
    tags: book.tags ?? [],
    visibility: book.visibility ?? "private",
  }));
  return { looks: looks.data.looks, books };
}

/** 룩의 홈 화면 룩 키. 서버 완성 룩은 결과 하나로 본다 */
export function bookLookHomeKey(look: BookLook): string {
  return look.kind === "server"
    ? homeLookKey({ kind: "server", resultId: look.look.resultId })
    : homeLookKey({ kind: "device", key: look.key });
}

/** 오린 그림 폴더 이름: 결과 ID 나 기기 룩 ID */
const cutoutFolder = (look: BookLook) =>
  look.kind === "server" ? look.look.resultId : look.look.id;

const homeListeners = new Set<() => void>();

/** 홈 화면 룩이 바뀌면(고르기, 풀기, 오린 그림 다 씀) 부른다. 홈 무대와 카드가 다시 읽는다 */
export function onHomeLookChange(listener: () => void): () => void {
  homeListeners.add(listener);
  return () => homeListeners.delete(listener);
}

function homeLookChanged(): void {
  for (const listener of homeListeners) listener();
}

/** 앱을 켠 동안 오리기를 이미 시도한 홈 화면 룩 키. 못 오린 룩을 읽을 때마다 다시 내려받지 않는다 */
const cutoutTried = new Set<string>();

/** 뒤에서 그림을 오린다. 다 쓰면 경로를 적고 홈과 카드가 다시 읽게 한다 */
function cutInBackground(look: BookLook, key: string, source: string | null): void {
  if (!lookCutout.supported || !source || cutoutTried.has(key)) return;
  cutoutTried.add(key);
  const folder = cutoutFolder(look);
  void lookCutout
    .cut(folder, source)
    .then(async (path) => {
      if (!path) return;
      const { db } = await getDeviceDb();
      if (await setHomeLookCutout(db, key, path)) homeLookChanged();
      else lookCutout.remove(folder);
    })
    .catch(() => undefined);
}

/** 저장한 홈 화면 룩을 지금 룩 목록에서 찾는다. 풀렸으면 저장 값과 오린 그림을 지운다 */
async function resolveHome(allLooks: BookLook[], serverRead: boolean): Promise<HomeLookView> {
  const { db } = await getDeviceDb();
  const rep = await loadCurrentTwin();
  const [saved, params] = await Promise.all([readHomeLook(db), loadTwinParams(rep)]);
  const repLook = { hair: params.hair, makeup: params.makeup };
  const state = resolveHomeLook(saved, allLooks, bookLookHomeKey, rep, serverRead);
  if (state.state === "released") {
    await clearHomeLook(db);
    lookCutout.removeAll();
  }
  if (!saved || state.state === "none" || state.state === "released") {
    return { rep, repLook, chosen: null };
  }
  const cutoutUri = saved.cutoutPath ? lookCutout.resolve(saved.cutoutPath) : null;
  if (state.state === "unread") {
    // 서버에 닿지 못했다. 오린 그림이 있을 때만 홈 화면 룩을 보인다
    return {
      rep,
      repLook,
      chosen: cutoutUri ? { key: saved.lookKey, look: null, cutoutUri, twinKey: null } : null,
    };
  }
  const look = state.look;
  if (!saved.cutoutPath && look.kind === "server")
    cutInBackground(look, saved.lookKey, look.look.imageUrl);
  return {
    rep,
    repLook,
    chosen: {
      key: saved.lookKey,
      look,
      cutoutUri,
      twinKey: look.kind === "server" ? (look.look.twinKey ?? null) : look.look.twinKey,
    },
  };
}

/** 룩과 룩북, 홈 화면 룩. 공개 범위와 대표 룩을 쓰지 않는 화면은 이것만 읽어 그 답을 기다리지 않는다 */
export type LooksView = Omit<ShelfView, "visibilityOn" | "featured">;

export async function loadLooks(): Promise<LooksView> {
  const { db } = await getDeviceDb();
  const [device, session] = await Promise.all([listLooks(db), lookbookToken()]);
  const read = session ? await serverShelf(session) : null;
  const token = read === "signed_out" ? null : session;
  const server = read === "signed_out" ? null : read;
  const allLooks = [...device.map(deviceLook), ...(server?.looks ?? []).map(serverLook)].sort(
    newestFirst,
  );
  const serverRead = token === null || server !== null;
  return {
    signedIn: token !== null,
    serverRead,
    home: await resolveHome(allLooks, serverRead),
    allLooks,
    books: server?.books ?? [],
  };
}

/** 피팅룸 「룩북」 책장. 대표 룩은 룩과 함께 읽는다 */
export async function loadShelf(): Promise<ShelfView> {
  const [looks, mine] = await Promise.all([loadLooks(), loadMyFeatured()]);
  const visibilityOn = looks.signedIn && mine.visibilityOn;
  return { ...looks, visibilityOn, featured: visibilityOn ? mine.featured : [] };
}

/** 내 대표 룩과 공개 범위 스위치. 가입 전이거나 스위치가 꺼졌으면 대표 룩을 읽지 않는다 */
async function loadMyFeatured(): Promise<Pick<ShelfView, "visibilityOn" | "featured">> {
  const token = await lookbookToken();
  if (!token || !(await canUseLookbookVisibility())) return { visibilityOn: false, featured: [] };
  return { visibilityOn: true, featured: await loadFeaturedLooks(token) };
}

/** 「대표 룩에 추가」 를 누를 때 화면이 대표 룩을 읽지 못한 채면 다시 읽는다. 여전히 읽지 못하면 null */
export async function loadFeaturedIds(): Promise<string[] | null> {
  const token = await lookbookToken();
  const looks = token ? await loadFeaturedLooks(token) : null;
  return looks && looks.map((look) => look.resultId);
}

/**
 * 홈 화면 룩으로 고른다. 저장을 먼저 하고, 아이폰이면 뒤에서 그림을 오린다.
 * photo 는 기기 저장 룩의 착장 사진(설치 파일 그림 모듈)이다. 서버 완성 룩은 서명 주소를 쓴다.
 */
export async function setHomeLook(look: BookLook, photo?: unknown): Promise<void> {
  const { db } = await getDeviceDb();
  const key = bookLookHomeKey(look);
  const repTwin = await loadCurrentTwin();
  await saveHomeLook(db, { lookKey: key, repTwin }, nowIso());
  // 앞 룩의 오린 그림은 지운다. 새로 고른 룩도 다시 오린다
  lookCutout.removeAll();
  cutoutTried.delete(key);
  homeLookChanged();
  const source =
    look.kind === "server"
      ? look.look.imageUrl
      : lookCutout.supported && photo
        ? await assetFileUri(photo).catch(() => null)
        : null;
  cutInBackground(look, key, source);
}

/** 「홈 화면 룩」 시트의 「기본 코디」: 홈 화면 룩을 풀어 대표 트윈의 기본 코디로 돌아간다 */
export async function clearHomeLookChoice(): Promise<void> {
  const { db } = await getDeviceDb();
  await clearHomeLook(db);
  lookCutout.removeAll();
  homeLookChanged();
}

/** 홈: 「최근 저장한 룩」(최근 저장 순 그대로)과 홈 무대를 책장 한 번 읽기로 함께 준다 */
export async function loadHomeView(): Promise<{
  recent: BookLook[];
  /** 거짓이면 서버 룩을 읽지 못했다. recent 가 비어도 룩이 없는 것이 아니다 */
  serverRead: boolean;
  home: HomeLookView;
}> {
  const { allLooks, serverRead, home } = await loadLooks();
  return { recent: allLooks, serverRead, home };
}

async function loadFeaturedLooks(token: string): Promise<FeaturedLook[] | null> {
  const result = await apiRequest<{ looks: FeaturedLook[] }>("/v1/featured-looks", { token });
  return result.ok ? result.data.looks : null;
}

/**
 * 「내 옷」 카드의 「룩 N개에 썼어요」: 옷장 옷 ID 별 룩 수. 「모든 룩」 에 보이는 룩을 모두 센다.
 * 서버 룩은 입은 옷 키 `g:<옷 ID>` 와 `s:<견본 키>`, 기기 견본 룩은 견본 키로 센다.
 * 견본 키로 든 옷은 그 기본 제공 옷을 옷장에 넣었을 때만 센다. 가입했는데 서버 룩을 읽지 못하면 예외를 던진다.
 */
export async function loadGarmentLookCounts(): Promise<Record<string, number>> {
  const { db } = await getDeviceDb();
  const [device, token, owned] = await Promise.all([
    listLooks(db),
    lookbookToken(),
    listClosetSampleGarments(db),
  ]);
  const read = token ? await serverShelf(token) : null;
  // 가입했는데 서버 룩을 읽지 못하면 기기 룩만 센 수 대신 실패를 알린다. 옷장이 「룩 수를 불러오지 못했어요」 를 보인다
  if (token && !read) throw new Error("server_looks_unavailable");
  const server = read === "signed_out" ? null : read;
  const allLooks = [...device.map(deviceLook), ...(server?.looks ?? []).map(serverLook)];
  const sampleOwners = new Map<string, string[]>();
  for (const { garmentId, sampleKey } of owned) {
    sampleOwners.set(sampleKey, [...(sampleOwners.get(sampleKey) ?? []), garmentId]);
  }
  return countLooksByGarment(
    allLooks.map((book) =>
      closetIdsInLook(
        book.kind === "server"
          ? book.look.wornItems.map((item) => textOf(item.id))
          : book.look.items.map((item) => `s:${item.sampleKey}`),
        sampleOwners,
      ),
    ),
  );
}

/** 화면이 들고 있는 값이 그 ID 의 룩북인지. 읽기 전, 없음, 읽지 못함은 거짓이다 */
export function isBookOf(
  view: BookView | "missing" | "unread" | null,
  id: string,
): view is BookView {
  return view !== null && typeof view === "object" && view.id === (id === "all" ? null : id);
}

/**
 * 룩북 크게 보기. id 는 `all` 이나 서버 룩북 ID 다. 없거나 남의 룩북이면 null 이다.
 * 서버를 읽지 못해 있는지 모르면 unread 다. 「모든 룩」 은 기기에 저장한 룩이 있으면 그것만 준다.
 */
export async function loadBook(id: string): Promise<BookView | "unread" | null> {
  const shelf = await loadShelf();
  if (!shelf.serverRead && (id !== "all" || shelf.allLooks.length === 0)) return "unread";
  const books = shelf.books;
  const visibilityOn = shelf.visibilityOn;
  const featured = shelf.featured && shelf.featured.map((look) => look.resultId);
  const homeKey = shelf.home.chosen?.key ?? null;
  // 홈 화면 룩이 든 룩북은 그 룩이 1번째다. 크게 보기와 목록 보기가 같은 순서를 쓴다
  const ordered = (looks: BookLook[]) => {
    const next = homeLookFirst(looks, bookLookHomeKey, homeKey);
    const first = next[0];
    return {
      looks: next,
      homeLookKey: first && bookLookHomeKey(first) === homeKey ? first.key : null,
    };
  };
  if (id === "all") {
    return {
      id: null,
      title: "모든 룩",
      tags: [],
      ...ordered(shelf.allLooks),
      books,
      visibility: null,
      visibilityOn,
      featured,
    };
  }
  const book = books.find((item) => item.id === id);
  const token = await lookbookToken();
  if (!book || !token) return null;
  const result = await apiRequest<{ looks: ServerLook[] }>(
    `/v1/looks?lookbook=${encodeURIComponent(id)}`,
    { token },
  );
  if (!result.ok) return result.status === 404 ? null : "unread";
  return {
    id,
    title: book.title,
    tags: book.tags,
    ...ordered(result.data.looks.map(serverLook)),
    books,
    visibility: book.visibility,
    visibilityOn,
    featured,
  };
}

/** 룩 사진 오른쪽 위 별. 같은 결과가 든 다른 룩북 줄도 함께 바뀐다 */
export async function setLookFavorite(lookId: string, on: boolean): Promise<boolean> {
  const token = await lookbookToken();
  if (!token) return false;
  const result = await apiRequest(`/v1/looks/${encodeURIComponent(lookId)}/favorite`, {
    method: "POST",
    token,
    body: { on },
  });
  return result.ok;
}

/** 「복사해서 추가」. 이미 그 룩북에 있으면 already 다 */
export async function copyLook(
  lookId: string,
  lookbookId: string,
): Promise<{ ok: boolean; already: boolean }> {
  const token = await lookbookToken();
  if (!token) return { ok: false, already: false };
  const result = await apiRequest<{ already?: boolean }>(
    `/v1/looks/${encodeURIComponent(lookId)}/copy`,
    { method: "POST", token, body: { lookbookId } },
  );
  return { ok: result.ok, already: result.ok && result.data.already === true };
}

/**
 * 「옮기기」 와 「되돌리기」. 되돌리기는 받은 fromLookbookId 로 다시 옮긴다.
 * 옮긴 줄은 고른 룩북의 공개 범위를 따른다. wasPublic 은 옮기기 전 일부 공개에서 고른 줄이었는지, unfeatured 는 대표 룩에서 뺀 수다.
 */
export async function moveLook(
  lookId: string,
  lookbookId: string,
): Promise<
  | { ok: true; fromLookbookId: string; wasPublic: boolean; unfeatured: number }
  | { ok: false; error: string }
> {
  const token = await lookbookToken();
  if (!token) return { ok: false, error: "unauthorized" };
  const result = await apiRequest<{
    fromLookbookId: string;
    wasPublic?: boolean;
    unfeatured?: number;
  }>(`/v1/looks/${encodeURIComponent(lookId)}/move`, {
    method: "POST",
    token,
    body: { lookbookId },
  });
  return result.ok
    ? {
        ok: true,
        fromLookbookId: result.data.fromLookbookId,
        wasPublic: result.data.wasPublic === true,
        unfeatured: result.data.unfeatured ?? 0,
      }
    : { ok: false, error: result.error };
}

/** 공개 범위 시트 저장. 일부 공개면 고른 룩 줄 ID 를 보낸다 */
export async function saveLookbookVisibility(
  lookbookId: string,
  visibility: LookbookVisibility,
  lookIds: readonly string[] = [],
): Promise<{ ok: true; publicCount: number; unfeatured: number } | { ok: false }> {
  const token = await lookbookToken();
  if (!token) return { ok: false };
  const result = await apiRequest<{ publicCount: number; unfeatured: number }>(
    `/v1/lookbooks/${encodeURIComponent(lookbookId)}/visibility`,
    {
      method: "PUT",
      token,
      body: visibility === "partial" ? { visibility, lookIds } : { visibility },
    },
  );
  return result.ok ? { ok: true, ...result.data } : { ok: false };
}

/** 크게 보기 「이 룩 비공개」/「이 룩 공개 중」 칩 */
export async function setLookPublic(
  lookId: string,
  on: boolean,
): Promise<{ ok: true; unfeatured: number } | { ok: false }> {
  const token = await lookbookToken();
  if (!token) return { ok: false };
  const result = await apiRequest<{ unfeatured: number }>(
    `/v1/looks/${encodeURIComponent(lookId)}/public`,
    { method: "PUT", token, body: { on } },
  );
  return result.ok ? { ok: true, unfeatured: result.data.unfeatured } : { ok: false };
}

/** 「공개하기」. 룩북에 든 적 없는 룩이면 not_in_lookbook 이다 */
export async function publishLook(
  lookId: string,
): Promise<{ ok: true; lookbookId: string; lookbookTitle: string } | { ok: false; error: string }> {
  const token = await lookbookToken();
  if (!token) return { ok: false, error: "unauthorized" };
  const result = await apiRequest<{ lookbookId: string; lookbookTitle: string }>(
    `/v1/looks/${encodeURIComponent(lookId)}/publish`,
    { method: "POST", token },
  );
  return result.ok ? { ok: true, ...result.data } : { ok: false, error: result.error };
}

/** 공개 범위 시트의 룩 칸. 읽지 못하면 빈 목록이다 */
export async function loadVisibilityLooks(
  lookbookId: string,
): Promise<{ lookId: string; imageUrl: string; isPublic: boolean }[] | null> {
  const token = await lookbookToken();
  if (!token) return null;
  const result = await apiRequest<{ looks: ServerLook[] }>(
    `/v1/looks?lookbook=${encodeURIComponent(lookbookId)}`,
    { token },
  );
  return result.ok
    ? result.data.looks.map(({ lookId, imageUrl, isPublic }) => ({ lookId, imageUrl, isPublic }))
    : null;
}

/** 「선택 완료」 와 「대표 룩에 추가」: 대표 룩을 순서대로 통째로 저장한다 */
export async function saveFeaturedLooks(resultIds: readonly string[]): Promise<boolean> {
  const token = await lookbookToken();
  if (!token) return false;
  const result = await apiRequest("/v1/featured-looks", {
    method: "PUT",
    token,
    body: { resultIds },
  });
  return result.ok;
}

/** 「새 룩북 만들기」 의 「만들기」. 이름은 서버가 앞뒤 공백을 빼고 12자까지 받는다 */
export async function createLookbook(title: string): Promise<{ id: string; title: string } | null> {
  const token = await lookbookToken();
  if (!token) return null;
  const result = await apiRequest<{ id: string; title: string }>("/v1/lookbooks", {
    method: "POST",
    token,
    body: { title },
  });
  return result.ok ? result.data : null;
}

/** 「룩북 편집」 의 「저장」: 이름과 태그를 함께 바꾼다. 서버는 만들기와 같은 이름 규칙, 태그는 판 0025 규칙으로 받는다 */
export async function updateLookbook(
  id: string,
  title: string,
  tags: readonly string[],
): Promise<{ id: string; title: string; tags: string[] } | null> {
  const token = await lookbookToken();
  if (!token) return null;
  const result = await apiRequest<{ id: string; title: string; tags: string[] }>(
    `/v1/lookbooks/${encodeURIComponent(id)}`,
    { method: "PATCH", token, body: { title, tags } },
  );
  return result.ok ? result.data : null;
}

/** 「검색」 의 「룩북」 묶음이 찾을 서버 룩북. 가입 전이면 빈 목록이고, 읽지 못하면 null 이다 */
export async function loadShelfBooks(): Promise<LookbookSummary[] | null> {
  const token = await lookbookToken();
  if (!token) return [];
  const shelf = await apiRequest<{ books: ShelfBook[] }>("/v1/lookbooks", { token });
  return shelf.ok
    ? shelf.data.books.map(({ id, title, lookCount, tags }) => ({
        id,
        title,
        lookCount,
        tags: tags ?? [],
      }))
    : null;
}

/** 입은 옷 시트의 한 줄. 룩북 크게 보기의 기기 견본 룩과 서버 완성 룩이 함께 쓴다 */
export interface WornRow {
  /** 룩 옷 키: 견본 옷 `s:<키>`, 옷장 옷 `g:<옷 ID>`. 「트윈에 입혀 보기」 에 그대로 넘긴다 */
  key: string;
  name: string;
  category: GarmentCategory;
  /** 견본 옷 키. 옷장 옷이면 null */
  sampleKey: string | null;
  /** 옷장 옷 카드 그림 주소. 견본 옷이면 null 이고 설치 파일 그림을 쓴다 */
  thumbUri: string | null;
  /** 옷장에 있다. 견본 옷은 두 칸 어디든, 옷장 옷은 「내 옷」 칸이다 */
  inCloset: boolean;
  /** 이 휴대폰에 없어 고를 수 없다(지운 옷장 옷, 다른 휴대폰에서 넣은 옷) */
  gone: boolean;
  /** 만들 때 고른 착용 방식(읽은 그대로). 다시 입힐 때 그 옷 자리에 맞는 값만 옮긴다 */
  wear?: string;
}

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * 룩의 입은 옷을 시트 줄로 읽는다. 서버 완성 룩은 만들 때 보낸 옷 키로 견본 옷과 이 휴대폰 옷장 옷을 찾는다.
 * 키를 알아볼 수 없는 줄은 뺀다.
 */
export async function loadWornRows(look: BookLook): Promise<WornRow[]> {
  const { db } = await getDeviceDb();
  const inCloset = new Set(await listClosetSampleKeys(db));
  const items =
    look.kind === "device"
      ? look.look.items.map((item) => ({ id: `s:${item.sampleKey}`, name: item.name, wear: "" }))
      : look.look.wornItems.map((item) => ({
          id: textOf(item.id),
          name: textOf(item.name),
          wear: textOf(item.wear),
        }));
  const rows: WornRow[] = [];
  for (const item of items) {
    if (item.id.startsWith("s:")) {
      const sampleKey = item.id.slice(2);
      if (!isSampleGarmentKey(sampleKey)) continue;
      const sample = SAMPLE_GARMENTS[sampleKey];
      rows.push({
        key: item.id,
        name: item.name || sample.name,
        category: sample.category,
        sampleKey,
        thumbUri: null,
        inCloset: inCloset.has(sampleKey),
        gone: false,
        ...(item.wear ? { wear: item.wear } : {}),
      });
    } else if (item.id.startsWith("g:")) {
      const garment = await readGarment(db, item.id.slice(2));
      const mine = garment?.closet === "mine";
      rows.push({
        key: item.id,
        name: item.name || garment?.name || "",
        category: garment?.category ?? "top",
        sampleKey: null,
        thumbUri: garment && mine ? await garmentMedia.resolve(garment.thumbPath) : null,
        inCloset: mine,
        gone: !mine,
        ...(item.wear ? { wear: item.wear } : {}),
      });
    }
  }
  return rows;
}
