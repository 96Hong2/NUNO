import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { cartCount, onMarketChange } from "../composition/market";
import { CartIcon } from "./line-icon";
import { Text } from "./text";

const INK = "#151314";
const CHERRY = "#B8233F";

/**
 * 장바구니 아이콘 단추. 트윈 마켓 머리 줄과 2차 출시 홈 머리글이 쓴다.
 * 기기 장바구니에 담은 수를 배지로 달고, 담기, 삭제, 구매, 로그인 때 다시 센다.
 */
export function CartButton({ onPress }: { onPress: () => void }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const reload = () => void cartCount().then(setCount);
    reload();
    return onMarketChange(reload);
  }, []);
  return (
    <Pressable
      role="button"
      aria-label={count > 0 ? `장바구니, ${count}개` : "장바구니"}
      onPress={onPress}
      style={styles.button}
    >
      <CartIcon color={INK} />
      {count > 0 ? (
        <View testID="cart-count" style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText}>{count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: 4,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  badgeText: { fontSize: 11, fontWeight: "700", color: "#fff" },
});
