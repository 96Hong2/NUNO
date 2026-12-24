import { SAMPLE_GARMENTS, type SampleGarmentKey } from "@nuno/outfit";
import { categoryLabel } from "@nuno/wardrobe";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { MAX_FONT_SCALE } from "./font-scale";
import { LookImage, lookCaption, type LookPicture } from "./look-image";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";
import { TextInput } from "./text-input";

interface LookSaveSheetProps {
  visible: boolean;
  look: Omit<LookPicture, "items"> & { items: readonly { sampleKey: string; name: string }[] };
  /** 영수증 맨 아래 「@<이름>의 <날짜> 코디」 의 이름. 없으면 「내 트윈」 */
  owner: string | null;
  date: { short: string; long: string };
  saving: boolean;
  onSave: (title: string) => void;
  onClose: () => void;
}

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const DEFAULT_TITLE = "첫 코디";
/** 글자를 키우지 않았을 때 제목 한 줄 높이. 칸은 두 줄까지 늘고 그 뒤로는 늘지 않는다 */
const TITLE_LINE = 24;

function kindLabel(sampleKey: string): string | null {
  const sample = SAMPLE_GARMENTS[sampleKey as SampleGarmentKey];
  return sample ? categoryLabel(sample.category) : null;
}

/**
 * 「룩북 저장」 시트. 영수증 맨 위 제목이 곧 입력 칸이다(점선 아랫줄과 연필 「제목 수정」).
 * 제목은 영수증 폭을 다 써서 30자가 두 줄 안에 든다.
 * 옷 줄마다 종류를 붙이고, 저장 단추 위에 저장할 룩북을 보인다.
 * 온보딩 때는 가입 전이라 저장할 룩북이 「모든 룩」 하나뿐이어서 고르는 칸을 두지 않는다.
 */
export function LookSaveSheet(props: LookSaveSheetProps) {
  const { visible, look, owner, date, saving } = props;
  // 시트를 닫았다 다시 열어도 고친 제목을 남긴다.
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const titleLine = Math.ceil(
    TITLE_LINE * Math.min(useWindowDimensions().fontScale, MAX_FONT_SCALE),
  );
  const [titleHeight, setTitleHeight] = useState(titleLine);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const shown = title.trim() || DEFAULT_TITLE;

  return (
    <OverlaySheet visible={visible} title="룩북 저장" onClose={props.onClose}>
      <View style={styles.receipt}>
        <View style={styles.receiptHead}>
          <Text style={styles.receiptTitle}>OUTFIT RECEIPT</Text>
          <Text style={styles.muted}>{date.short}</Text>
        </View>
        <View style={styles.titleRow}>
          <TextInput
            ref={input}
            aria-label="제목"
            value={title}
            // Return 은 줄을 넣지 않고 입력을 끝낸다. 붙여 넣은 줄바꿈은 공백으로 바꾼다.
            onChangeText={(text) => setTitle(text.replace(/\r?\n/g, " "))}
            multiline
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
            maxLength={30}
            placeholder={DEFAULT_TITLE}
            placeholderTextColor={SUB}
            scrollEnabled={false}
            onContentSizeChange={(event) =>
              setTitleHeight(
                Math.min(
                  titleLine * 2,
                  Math.max(titleLine, Math.ceil(event.nativeEvent.contentSize.height)),
                ),
              )
            }
            style={[styles.titleInput, { height: titleHeight }]}
          />
          <Pressable
            role="button"
            aria-label="제목 수정"
            hitSlop={10}
            onPress={() => input.current?.focus()}
            style={styles.pencil}
          >
            <Text style={styles.pencilMark} aria-hidden>
              ✎
            </Text>
          </Pressable>
        </View>
        <View style={styles.receiptBody}>
          <View style={styles.photoColumn}>
            <View style={styles.photo}>
              <LookImage look={look} label={`${shown} 사진`} />
            </View>
            <Text style={styles.caption}>{lookCaption(look)}</Text>
          </View>
          <View style={styles.lines}>
            {look.items.map((item, index) => {
              const kind = kindLabel(item.sampleKey);
              return (
                <View
                  key={item.sampleKey}
                  style={[styles.itemRow, index > 0 && styles.itemRowDivided]}
                >
                  {kind ? <Text style={styles.kind}>{kind}</Text> : null}
                  <Text style={styles.line} numberOfLines={2}>
                    {item.name}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
        <View style={styles.receiptFoot}>
          <Text style={styles.muted}>
            {owner ? `@${owner}` : "내 트윈"}의 {date.long} 코디
          </Text>
          <Text style={styles.brand}>NUNO</Text>
        </View>
      </View>
      <View style={styles.bookRow}>
        <Text style={styles.bookLabel}>저장할 룩북</Text>
        <View style={styles.bookValue}>
          <View style={styles.bookMark} aria-hidden />
          <Text style={styles.bookName}>모든 룩</Text>
        </View>
      </View>
      <Pressable
        role="button"
        aria-disabled={saving}
        onPress={() => !saving && props.onSave(shown)}
        style={styles.save}
      >
        <Text style={styles.saveLabel}>룩북에 저장</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  receipt: { gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: LINE },
  receiptHead: { flexDirection: "row", justifyContent: "space-between" },
  receiptTitle: { fontSize: 13, fontWeight: "800", letterSpacing: 2, color: INK },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderStyle: "dashed",
    borderColor: SUB,
  },
  titleInput: {
    flex: 1,
    padding: 0,
    fontSize: 17,
    lineHeight: TITLE_LINE,
    fontWeight: "800",
    color: INK,
    textAlignVertical: "top",
  },
  pencil: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  pencilMark: { fontSize: 16, lineHeight: 20, color: SUB },
  receiptBody: { flexDirection: "row", gap: 12 },
  photoColumn: { width: 120, gap: 4 },
  photo: { width: 120, height: 160, overflow: "hidden", borderRadius: 10 },
  caption: { fontSize: 10, lineHeight: 14, color: SUB },
  // 와이어프레임처럼 옷 줄을 세로 가운데에 모으고 줄 사이에 1px 선을 둔다.
  lines: { flex: 1, justifyContent: "center" },
  itemRow: { gap: 2, paddingVertical: 10 },
  itemRowDivided: { borderTopWidth: 1, borderColor: LINE },
  kind: { fontSize: 12, lineHeight: 16, color: SUB },
  line: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: INK },
  receiptFoot: { flexDirection: "row", justifyContent: "space-between" },
  muted: { fontSize: 12, color: SUB },
  brand: { fontSize: 12, fontWeight: "800", color: INK },
  bookRow: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#F6F5F3",
  },
  bookLabel: { fontSize: 14, fontWeight: "600", color: SUB },
  bookValue: { flexDirection: "row", alignItems: "center", gap: 6 },
  // 책 표지 모양 작은 네모(왼쪽 책등을 굵게)
  bookMark: {
    width: 12,
    height: 15,
    borderRadius: 2,
    borderWidth: 1.5,
    borderLeftWidth: 3,
    borderColor: INK,
  },
  bookName: { fontSize: 15, fontWeight: "700", color: INK },
  save: {
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: INK,
  },
  saveLabel: { color: "#fff", fontSize: 16, fontWeight: "700" },
});
