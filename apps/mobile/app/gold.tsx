import {
  goldAmountLabel,
  goldWonLabel,
  ledgerDateLabel,
  WITHDRAWAL_NOTICE,
} from "@nuno/generation";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  lastReadAccount,
  loadAccount,
  onAccountChange,
  type GoldSummary,
} from "../src/composition/account";
import { useGoldCharge } from "../src/ui/gold-charge";
import { LoadFailed, LoadingMark } from "../src/ui/load-failed";
import { OverlayHeader } from "../src/ui/overlay-screen";
import { Text } from "../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";

// 「내 골드」: 잔액, 원화 값, 「충전하기」, 사용 내역, 원화 값과 청약철회 안내.
// 「충전하기」 는 충전 스위치가 꺼지면 숨긴다. 충전이 끝나면 잔액과 내역을 다시 읽는다.
export default function GoldScreen() {
  const router = useRouter();
  const [gold, setGold] = useState<GoldSummary | null>(() => lastReadAccount()?.gold ?? null);
  const [chargeOn, setChargeOn] = useState(() => lastReadAccount()?.chargeOn === true);
  const [loaded, setLoaded] = useState(false);
  const charge = useGoldCharge();

  const reload = useCallback(() => {
    void loadAccount().then((state) => {
      setGold(state.gold);
      setChargeOn(state.chargeOn);
      setLoaded(true);
    });
  }, []);
  useFocusEffect(reload);
  useEffect(() => onAccountChange(reload), [reload]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/my"));

  return (
    <View testID="gold-screen" style={styles.screen}>
      <OverlayHeader title="내 골드" onBack={back} />
      <ScrollView contentContainerStyle={styles.body}>
        {gold ? (
          <>
            <View style={styles.balanceBlock}>
              <Text style={styles.balance}>{gold.balance}골드</Text>
              <Text style={styles.won}>{goldWonLabel(gold.balance)}</Text>
            </View>
            {chargeOn ? (
              <Pressable role="button" onPress={() => charge.open()} style={styles.charge}>
                <Text style={styles.chargeLabel}>충전하기</Text>
              </Pressable>
            ) : null}
            <Text role="heading" aria-level={2} style={styles.section}>
              사용 내역
            </Text>
            <View aria-label="사용 내역">
              {gold.entries.length === 0 ? (
                <Text style={styles.empty}>아직 사용 내역이 없어요</Text>
              ) : (
                gold.entries.map((entry, index) => (
                  <View key={`${entry.at}-${index}`} style={styles.row}>
                    <Text style={styles.date}>{ledgerDateLabel(entry.at)}</Text>
                    <Text style={styles.label}>{entry.label}</Text>
                    <Text style={[styles.amount, entry.amount > 0 ? styles.plus : styles.minus]}>
                      {goldAmountLabel(entry.amount)}
                    </Text>
                  </View>
                ))
              )}
            </View>
            <Text style={styles.foot}>{`1골드는 100원이에요. ${WITHDRAWAL_NOTICE}`}</Text>
          </>
        ) : loaded ? (
          <LoadFailed
            message="골드를 불러오지 못했어요"
            onRetry={() => {
              setLoaded(false);
              reload();
            }}
          />
        ) : (
          <LoadingMark label="골드를 불러오는 중" />
        )}
      </ScrollView>
      {charge.sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 8 },
  balanceBlock: { marginTop: 12, gap: 4 },
  charge: {
    alignItems: "center",
    justifyContent: "center",
    height: 48,
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: INK,
  },
  chargeLabel: { color: "#fff", fontSize: 15, fontWeight: "700" },
  balance: { fontSize: 38, fontWeight: "800", color: INK },
  won: { fontSize: 14, color: SUB },
  section: { fontSize: 17, fontWeight: "800", color: INK, marginTop: 28, marginBottom: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E7E6E3",
  },
  date: { width: 68, fontSize: 13, color: SUB },
  label: { flex: 1, fontSize: 15, color: INK },
  amount: { fontSize: 15, fontWeight: "800" },
  plus: { color: INK },
  minus: { color: SUB },
  empty: { fontSize: 14, color: SUB, paddingVertical: 16 },
  foot: { fontSize: 13, lineHeight: 20, color: SUB, marginTop: 16 },
});
