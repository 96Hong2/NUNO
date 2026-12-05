import { useEffect, useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type LayoutChangeEvent,
} from "react-native";

/** 사진 끝 줄을 몇 화면 점 늘릴지. 한 점만 늘리면 JPEG 가장자리 번짐이 줄무늬로 보여 두 점을 쓴다 */
const EDGE = 2;

/**
 * 사진을 칸에 비율 그대로(contain) 넣었을 때 남는 칸 바깥 자리를, 사진의 맨 끝 줄을 늘려 채운다.
 * 사진 뒤에 깔아 쓴다. 벽과 바닥의 경계처럼 가로로 흐르는 배경은 끊기지 않고 칸 끝까지 이어진다.
 */
export function PhotoEdgeFill({
  source,
  testID,
}: {
  source: ImageSourcePropType;
  testID?: string;
}) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const ratio = usePhotoRatio(source);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setBox((old) =>
      old && old.width === width && old.height === height ? old : { width, height },
    );
  };
  let strips = null;
  if (box && ratio) {
    const wide = box.width / box.height > ratio;
    const photoWidth = wide ? box.height * ratio : box.width;
    const photoHeight = wide ? box.height : box.width / ratio;
    // 칸 바깥 한쪽 폭. 사진 경계에 틈이 보이지 않게 한 점 겹친다
    const margin = (wide ? box.width - photoWidth : box.height - photoHeight) / 2 + 1;
    if (margin > 1) {
      const scale = margin / EDGE;
      const photo = { position: "absolute" as const, width: photoWidth, height: photoHeight };
      strips = wide ? (
        <>
          <View style={[styles.strip, { left: 0, top: 0, width: margin, height: box.height }]}>
            <Image
              source={source}
              resizeMode="stretch"
              style={[
                photo,
                { left: 0, top: 0, transform: [{ scaleX: scale }], transformOrigin: "left" },
              ]}
            />
          </View>
          <View style={[styles.strip, { right: 0, top: 0, width: margin, height: box.height }]}>
            <Image
              source={source}
              resizeMode="stretch"
              style={[
                photo,
                { right: 0, top: 0, transform: [{ scaleX: scale }], transformOrigin: "right" },
              ]}
            />
          </View>
        </>
      ) : (
        <>
          <View style={[styles.strip, { left: 0, top: 0, width: box.width, height: margin }]}>
            <Image
              source={source}
              resizeMode="stretch"
              style={[
                photo,
                { left: 0, top: 0, transform: [{ scaleY: scale }], transformOrigin: "top" },
              ]}
            />
          </View>
          <View style={[styles.strip, { left: 0, bottom: 0, width: box.width, height: margin }]}>
            <Image
              source={source}
              resizeMode="stretch"
              style={[
                photo,
                { left: 0, bottom: 0, transform: [{ scaleY: scale }], transformOrigin: "bottom" },
              ]}
            />
          </View>
        </>
      );
    }
  }
  return (
    <View testID={testID} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {strips}
    </View>
  );
}

/**
 * 사진의 가로 나누기 세로. 앱에 묶인 그림은 바로, 주소 사진은 받아 본 뒤에 안다.
 * 서명 주소만 바뀐 같은 사진에서 띠가 깜빡이지 않게, 새 값이 오기 전까지 앞 값을 쓴다.
 */
function usePhotoRatio(source: ImageSourcePropType): number | null {
  const uri = typeof source === "object" && source && "uri" in source ? source.uri : undefined;
  const [fetched, setFetched] = useState<number | null>(null);
  useEffect(() => {
    if (!uri) return;
    let live = true;
    Image.getSize(
      uri,
      (width, height) => {
        if (live && width > 0 && height > 0) setFetched(width / height);
      },
      (error) => console.warn("홈 무대 사진 크기를 읽지 못해 양옆을 채우지 않는다", error),
    );
    return () => {
      live = false;
    };
  }, [uri]);
  return uri ? fetched : bundledRatio(source);
}

function bundledRatio(source: ImageSourcePropType): number | null {
  if (typeof source !== "number") return null;
  const asset = Image.resolveAssetSource(source);
  const width = asset?.width ?? 0;
  const height = asset?.height ?? 0;
  return width > 0 && height > 0 ? width / height : null;
}

const styles = StyleSheet.create({
  strip: { position: "absolute", overflow: "hidden" },
});
