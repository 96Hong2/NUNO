// 찜: 옷장 「담은 옷」 과 다른 목록이다. 찜은 살까 말까 하는 상품을, 「담은 옷」 은 트윈에 입혀 볼 옷을 모은다.
// 서로 옮기지 않는다. 찜할 수 있는 것은 기본 제공 옷(sample)과 트윈 마켓 상품(market)이다.

export type WishKind = "sample" | "market";

/** 찜 한 줄. createdAt 은 서버가 준 ISO 시각이다 */
export interface WishItem {
  kind: WishKind;
  key: string;
  createdAt: string;
}

const SAMPLE_KEY = /^w[0-9]{2,3}$/;

/** 기본 제공 옷 찜 키 꼴(w01). 입은 옷 줄의 `s:w01` 은 앞붙이를 뗀 뒤 본다 */
export function isSampleWishKey(key: string): boolean {
  return SAMPLE_KEY.test(key);
}

/** 찜한 시각 최근 순. 같은 시각이면 키 순이다 */
export function sortWishItems(items: readonly WishItem[]): WishItem[] {
  return [...items].sort((a, b) =>
    a.createdAt === b.createdAt ? a.key.localeCompare(b.key) : a.createdAt < b.createdAt ? 1 : -1,
  );
}

export const WISH_TITLE = "찜";
export const WISH_SAMPLE_GROUP = "기본 제공 옷";
export const WISH_EMPTY_ITEMS = "찜한 옷이 아직 없어요";
export const WISH_EMPTY_ITEMS_NOTE = "게시물 옷 정보의 「찜」을 누르면 여기에 모여요";
export const WISH_EMPTY_STYLES = "찜한 꾸미기가 아직 없어요";
export const WISH_EMPTY_STYLES_NOTE = "마켓 칸의 하트를 누르면 여기에 모여요";
export const WISH_GO_MARKET = "마켓 보러 가기";
export const WISH_LOAD_FAILED = "찜 목록을 불러오지 못했어요";
export const WISHED = "찜했어요";
export const WISHED_MARKET = "찜했어요. 찜 탭의 「꾸미기」에서 볼 수 있어요";
/** 찜 해제 알림. 찜 탭 두 칸, 트윈 마켓, 기본 제공 옷 상세가 모두 쓴다 */
export const UNWISHED = "찜을 해제했어요";
export const WISH_FAILED = "찜하지 못했어요. 다시 시도해 주세요";
export const UNWISH_FAILED = "찜을 해제하지 못했어요. 다시 시도해 주세요";

/** 찜 탭 탭 줄 글자 「옷 N」, 「꾸미기 N」 */
export function wishTabLabel(kind: WishKind, count: number): string {
  return `${kind === "sample" ? "옷" : "꾸미기"} ${count}`;
}

/** 입은 옷 시트 「찜 N」 단추 글자. N 은 고른 기본 제공 옷 수다 */
export function wishPickedLabel(pickedSamples: number): string {
  return `찜 ${pickedSamples}`;
}

export type WishPickedPlan =
  | { kind: "notice"; message: string }
  | { kind: "send"; keys: string[] };

/**
 * 「찜 N」 을 눌렀을 때 할 일. 고른 기본 제공 옷 가운데 아직 찜하지 않은 것만 보낸다.
 * 고른 옷이 없으면 「찜할 옷을 골라 주세요」, 모두 찜했으면 「고른 옷은 이미 찜했어요」 다.
 */
export function planWishPicked(pickedSamples: readonly string[], wished: ReadonlySet<string>): WishPickedPlan {
  if (pickedSamples.length === 0) return { kind: "notice", message: "찜할 옷을 골라 주세요" };
  const keys = [...new Set(pickedSamples)].filter((key) => !wished.has(key));
  if (keys.length === 0) return { kind: "notice", message: "고른 옷은 이미 찜했어요" };
  return { kind: "send", keys };
}

/** 「찜 N」 뒤 알림. 새로 찜한 수를 센다 */
export function wishPickedMessage(added: number): string {
  return added > 0 ? `${added}벌을 찜했어요` : "고른 옷은 이미 찜했어요";
}

/** 입은 옷 시트 줄 아래 상태 글. 둘 다 아니면 null */
export function wornRowStatus(wished: boolean, inCloset: boolean): string | null {
  if (wished && inCloset) return "찜함, 옷장에 있음";
  if (wished) return "찜함";
  if (inCloset) return "옷장에 있음";
  return null;
}
