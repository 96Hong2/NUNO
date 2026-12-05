import { closetSavedMessage } from "@nuno/lookbook";
import { SAMPLE_GARMENTS, type SampleGarmentKey } from "@nuno/outfit";
import { DIRECT_ITEM_NOTE, type PublicWornItem } from "@nuno/social";
import { categoryLabel, type GarmentCategory } from "@nuno/wardrobe";
import { useRouter } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { countSamplesToKeep, keepSamplesInCloset } from "../composition/lookbook";
import { loadPublicWornRows, wearPickedSamples, type PublicWornRow } from "../composition/social";
import { useAppToast } from "./app-toast";
import { useClosetSlotGuard } from "./closet-slot-sheets";
import { SAMPLE_GARMENT_IMAGES } from "./sample-assets";
import { WornItemsSheet, type WornSheetRow } from "./worn-items-sheet";

const sheetRowOf = (row: PublicWornRow): WornSheetRow => {
  const sampleKey = row.sampleKey as SampleGarmentKey | null;
  return {
    key: row.key,
    name: row.name,
    fullName: sampleKey ? SAMPLE_GARMENTS[sampleKey].name : undefined,
    categoryLabel: row.category ? categoryLabel(row.category as GarmentCategory) : "",
    image: sampleKey ? SAMPLE_GARMENT_IMAGES[sampleKey] : null,
    inCloset: row.inCloset,
    unavailable: sampleKey ? undefined : DIRECT_ITEM_NOTE,
    sampleKey: sampleKey ?? undefined,
  };
};

/**
 * 남의 룩 입은 옷 시트. 견본 옷만 「옷장에 담기」 와 「트윈에 입혀 보기」 를 고를 수 있다.
 * 주인이 직접 등록한 옷은 그림 없이 「직접 등록한 옷이라 입혀 볼 수 없어요」 다.
 * 「트윈에 입혀 보기 N」 은 고른 견본 옷만 지금 코디 위에 얹고 「코디」 로 간다.
 * 게시물 상세는 「이 사진의 옷 N」 제목과 「게시자가 등록한 옷 N」 구역으로, 고를 수 있는 옷을 모두 골라 둔 채 연다.
 * 견본 옷 줄은 끝에 「›」 가 있고 누르면 기본 제공 옷 상세가 열린다.
 */
/** 시트를 여는 방식. 게시물은 제목과 구역 제목을 바꾸고, 고를 수 있는 옷을 모두 골라 둔 채 연다 */
export interface PublicWornSheetOptions {
  title?: (count: number) => string;
  section?: (count: number) => string;
  pickAll?: boolean;
  /** 남의 게시물에서 열었으면 그 글쓴이. 「옷장에 담기」 로 담은 옷의 「<닉네임> 피드에서」 가 된다 */
  fromFeed?: { userId: string; nickname: string };
}

export function usePublicWornSheet(): {
  open: (items: readonly PublicWornItem[], options?: PublicWornSheetOptions) => void;
  sheet: ReactNode;
} {
  const router = useRouter();
  const toast = useAppToast();
  const slots = useClosetSlotGuard();
  const [visible, setVisible] = useState(false);
  const [rows, setRows] = useState<PublicWornRow[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const items = useRef<readonly PublicWornItem[]>([]);
  const keeping = useRef(false);

  const [options, setOptions] = useState<PublicWornSheetOptions>({});

  const open = (next: readonly PublicWornItem[], how: PublicWornSheetOptions = {}) => {
    items.current = next;
    setOptions(how);
    setPicked([]);
    void loadPublicWornRows(next).then((loaded) => {
      setRows(loaded);
      if (how.pickAll) setPicked(loaded.filter((row) => row.sampleKey).map((row) => row.key));
      setVisible(true);
    });
  };

  const keep = async () => {
    setBusy(true);
    try {
      const chosen = rows.filter((row) => picked.includes(row.key) && row.sampleKey);
      const result = await keepSamplesInCloset(
        chosen.map((row) => {
          const sampleKey = row.sampleKey as SampleGarmentKey;
          return {
            sampleKey,
            name: row.name,
            category: SAMPLE_GARMENTS[sampleKey].category,
            image: SAMPLE_GARMENT_IMAGES[sampleKey],
          };
        }),
        options.fromFeed,
      );
      setPicked([]);
      setRows(await loadPublicWornRows(items.current));
      toast.show(closetSavedMessage(result.added, result.already), [
        {
          label: "옷장에서 보기",
          onPress: () => {
            setVisible(false);
            if (router.canDismiss()) router.dismissAll();
            router.navigate({ pathname: "/fitting/closet", params: { closet: "wanted" } });
          },
        },
      ]);
    } catch {
      toast.show("옷장에 담지 못했어요. 다시 눌러 주세요");
    } finally {
      setBusy(false);
    }
  };

  // 담을 벌 수가 남은 칸보다 많으면 한 벌도 넣지 않고 「옷장 N칸이 다 찼어요」 를 연다.
  const keepIfRoom = async () => {
    if (busy || keeping.current) return;
    keeping.current = true;
    try {
      const keys = rows.flatMap((row) => (picked.includes(row.key) && row.sampleKey ? [row.sampleKey] : []));
      const adding = await countSamplesToKeep(keys);
      if (adding === 0) await keep();
      else await slots.guard(adding, keep);
    } finally {
      keeping.current = false;
    }
  };

  const wear = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const count = await wearPickedSamples(picked);
      if (count === 0) {
        toast.show("이 휴대폰에서 입힐 수 있는 옷이 없어요");
        return;
      }
      setVisible(false);
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/fitting/coordi");
      toast.show(`${count}벌을 트윈에 입혔어요`);
    } catch {
      toast.show("트윈에 입히지 못했어요. 다시 눌러 주세요");
    } finally {
      setBusy(false);
    }
  };

  // 견본 옷 줄은 기본 제공 옷 상세를 연다. 시트는 그대로 두어 뒤로 오면 시트가 남은 화면이다.
  const openSample = (key: string) => {
    const sampleKey = rows.find((row) => row.key === key)?.sampleKey;
    if (sampleKey) router.push({ pathname: "/garment/sample/[key]", params: { key: sampleKey } });
  };

  const sheet = (
    <>
      <WornItemsSheet
        visible={visible}
        rows={rows.map(sheetRowOf)}
        title={options.title?.(rows.length)}
        section={options.section?.(rows.length)}
        picked={picked}
        onPick={setPicked}
        onKeep={() => void keepIfRoom()}
        onWear={() => void wear()}
        onNotice={(message) => toast.show(message)}
        onClose={() => setVisible(false)}
        onOpen={openSample}
        showOpenMark
      />
      {slots.sheets}
    </>
  );
  return { open, sheet };
}
