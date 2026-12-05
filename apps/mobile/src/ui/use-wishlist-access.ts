import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { onAccountChange } from "../composition/account";
import { lastReadWishlistAccess, loadWishlistAccess, type WishlistAccess } from "../composition/wishlist";

/**
 * 찜 열림. 마지막 판정 값으로 먼저 그리고, 화면을 옮길 때와 로그인, 로그아웃, 계정 전환 때 다시 읽는다.
 * known 은 이 화면이 서버 판정을 한 번이라도 받았는지다. 받기 전에는 닫힌 것으로 그리되 화면을 옮기지 않는다.
 */
export function useWishlistAccess(): WishlistAccess & { known: boolean } {
  const pathname = usePathname();
  const [access, setAccess] = useState<WishlistAccess & { known: boolean }>(() => {
    const last = lastReadWishlistAccess();
    return last ? { ...last, known: false } : { on: false, styles: false, known: false };
  });
  useEffect(() => {
    let live = true;
    const read = () =>
      void loadWishlistAccess().then(
        (next) => live && setAccess({ ...next, known: true }),
        () => undefined,
      );
    read();
    const off = onAccountChange(read);
    return () => {
      live = false;
      off();
    };
  }, [pathname]);
  return access;
}
