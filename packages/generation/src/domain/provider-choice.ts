// 설정 「시험 도구」 의 「생성 공급사」 줄과 시트, 완성 룩 화면의 공급사 표시. 시험 빌드에서만 보인다.

/** 서버가 판정한 공급사 상태: 쓸 수 있음, API 키 미등록, 출시 설정에서 막음 */
export type ProviderAvailability = "ready" | "key_missing" | "release_blocked";

export interface TestProviderOption {
  configId: string;
  provider: string;
  label: string;
  priceUsd: number;
  availability: ProviderAvailability;
  releaseAllowed: boolean;
  /** 서버 전체의 지금 공급사 줄. 고르면 시험 공급사 선택을 지운다 */
  isDefault: boolean;
  selected: boolean;
}

export const PROVIDER_ROW_TITLE = "생성 공급사";
export const PROVIDER_SHEET_NOTE = "「이대로 입히기」 로 완성 룩을 만들 AI 업체를 골라요";
export const PROVIDER_LOAD_FAILED = "공급사 목록을 불러오지 못했어요";
export const PROVIDER_CHOOSE_FAILED = "생성 공급사를 바꾸지 못했어요";

/** 달러를 원으로 어림할 때 쓰는 환율. 공급사 비교 노트와 같은 값이다 */
const WON_PER_USD = 1400;

/** 화면에 보이는 공급사 이름. 가짜 공급사는 개발 서버에만 있다 */
export function providerDisplayName(provider: string, label: string | null): string {
  if (provider === "fake") return "개발 서버 가짜 공급사";
  return label ?? provider;
}

/** 공급사를 고른 뒤 알림. 공급사 이름이 라틴 글자라 받침을 가리지 않고 「로」 로 쓴다 */
export function providerChosenMessage(name: string): string {
  return `다음 완성 룩부터 ${name}로 만들어요`;
}

/** 「생성 공급사」 줄 오른쪽 글자: 고른 공급사 이름 */
export function providerRowValue(options: readonly TestProviderOption[] | null): string {
  if (!options) return "";
  const selected = options.find((option) => option.selected);
  return selected ? providerDisplayName(selected.provider, selected.label) : "";
}

/** 시트 줄 아래 글자: 한 장 값, 키 상태, 출시 사용 여부 */
export function providerOptionDetail(option: TestProviderOption): string {
  const parts = [`한 장 약 ${Math.round(option.priceUsd * WON_PER_USD).toLocaleString("ko-KR")}원`];
  if (option.provider !== "fake") {
    parts.push(
      option.availability === "ready"
        ? "API 키 등록됨"
        : option.availability === "key_missing"
          ? "API 키 미등록"
          : "출시 설정에서 사용 불가",
    );
    if (!option.releaseAllowed) parts.push("개발 시험 전용");
  }
  return parts.join(", ");
}

/** 고를 수 있는 줄인지. 키가 없거나 막힌 공급사는 눌리지 않는다 */
export function providerSelectable(option: TestProviderOption): boolean {
  return option.availability === "ready";
}

/** 완성 룩 사진 아래 작은 글자(시험 빌드만). 가짜 공급사 결과에는 줄이 없다 */
export function generatedByNote(provider: string | null, label: string | null): string | null {
  if (!provider || provider === "fake") return null;
  return `생성 공급사: ${providerDisplayName(provider, label)}`;
}
