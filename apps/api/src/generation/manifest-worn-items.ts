/** 결과 화면과 룩북에 보일 입은 옷 한 벌 */
export interface ManifestWornItem {
  id: string;
  name: string;
  category: string;
  /** 접수 때 옷이 있던 옷장 칸. 기본 제공 옷은 null 이다 */
  closet: string | null;
  /** 「옷 조정」 으로 고른 착용 방식. 고르지 않았으면 없다 */
  wear?: string;
}

/** 입력 목록에서 입은 옷을 읽는다. 올린 그림 ID, 해시, 무대 자리는 뺀다. 꼴이 틀린 줄은 건너뛴다. */
export function manifestWornItems(manifest: unknown): ManifestWornItem[] {
  if (typeof manifest !== "object" || manifest === null || !("items" in manifest)) return [];
  const { items } = manifest;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { id, name, category, closet, wear } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string" || typeof category !== "string") {
      return [];
    }
    return [
      {
        id,
        name,
        category,
        closet: typeof closet === "string" ? closet : null,
        ...(typeof wear === "string" ? { wear } : {}),
      },
    ];
  });
}
