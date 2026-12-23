import { useState, type ReactElement } from "react";
import { RefreshControl, type RefreshControlProps } from "react-native";
import { useAppToast } from "./app-toast";
import { COLOR } from "./theme";

export const PULL_REFRESH_FAILED = "새로 불러오지 못했어요. 잠시 후 다시 시도해 주세요";

/**
 * 서버 목록을 아래로 당기면 다시 읽는다. ScrollView 와 FlatList 의 refreshControl 에 넘긴다.
 * read 는 다시 읽었으면 true, 읽지 못했으면 false 다. 읽지 못하면 보던 목록을 두고 알림만 띄운다.
 * 웹은 당기기가 없어 아무것도 하지 않는다.
 */
export function usePullRefresh(read: () => Promise<boolean>): ReactElement<RefreshControlProps> {
  const toast = useAppToast();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    void read()
      .catch(() => false)
      .then((done) => {
        setRefreshing(false);
        if (!done) toast.show(PULL_REFRESH_FAILED);
      });
  };
  return <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLOR.sub} />;
}
