import { Image, type ImageProps } from "react-native";
import { forgetPhotoUrl } from "../composition/photo";

/**
 * 서버가 준 서명 주소의 사진. 열지 못하면 그 주소를 버려, 화면을 다시 읽을 때 새 주소로 다시 받는다.
 * 서버 사진은 RN 의 Image 대신 이것으로 그린다. 아니면 한 번 실패한 사진이 몇 분 동안 빈 채로 남는다.
 */
export function ServerPhoto({ uri, onError, ...rest }: Omit<ImageProps, "source"> & { uri: string }) {
  return (
    <Image
      {...rest}
      source={{ uri }}
      onError={(event) => {
        forgetPhotoUrl(uri);
        onError?.(event);
      }}
    />
  );
}
