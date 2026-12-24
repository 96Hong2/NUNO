import { useCallback, useRef, useState } from "react";
import { rereadPages } from "../composition/feed";

export interface PostCell {
  postId: string;
  imageUrl: string;
  title: string;
}

export interface PostPage {
  posts: PostCell[];
  /** 첫 쪽 기준 전체 수 */
  total: number | null;
  nextCursor: string | null;
}

export interface PostPages extends PostPage {
  status: "loading" | "ready" | "failed";
  /** 다음 쪽을 읽는 중 */
  more: boolean;
  /** 다음 쪽을 받지 못했다 */
  moreFailed: boolean;
}

const EMPTY: PostPages = {
  status: "loading",
  posts: [],
  total: null,
  nextCursor: null,
  more: false,
  moreFailed: false,
};

/**
 * 커서로 이어 받는 게시물 목록. read 는 렌더마다 바뀌지 않는 함수여야 한다.
 * 다시 읽을 때는 받은 쪽 수만큼 다시 받아 보던 자리를 지키고, 읽지 못하면 보던 목록을 그대로 둔다.
 */
export function usePostPages(read: (cursor: string | null) => Promise<PostPage | null>) {
  const [list, setList] = useState<PostPages>(EMPTY);
  const shown = useRef(list);
  shown.current = list;
  const pages = useRef(1);

  const reread = useCallback(async (): Promise<boolean> => {
    const keep = (now: PostPages) => now.status === "ready";
    setList((now) => (keep(now) ? now : { ...now, status: "loading" }));
    const wanted = pages.current;
    const page = await rereadPages(read, wanted);
    // 다시 받는 사이 아래로 내려 다음 쪽이 붙었다. 늘어난 길이로 다시 받는다.
    if (page && pages.current !== wanted) return reread();
    setList((now) => {
      if (page) {
        const { posts, total, nextCursor } = page;
        return { status: "ready", posts, total, nextCursor, more: false, moreFailed: false };
      }
      return keep(now) ? now : { ...EMPTY, status: "failed" };
    });
    return page !== null;
  }, [read]);

  const loadMore = useCallback(() => {
    const { status, more, nextCursor: cursor } = shown.current;
    if (status !== "ready" || more || !cursor) return;
    setList((now) => ({ ...now, more: true, moreFailed: false }));
    void read(cursor).then((page) => {
      // 그사이 목록을 다시 읽었으면 붙이지 않는다.
      if (shown.current.nextCursor !== cursor) return;
      if (page) pages.current += 1;
      setList((now) => {
        if (!page) return { ...now, more: false, moreFailed: true };
        const known = new Set(now.posts.map((post) => post.postId));
        return {
          ...now,
          posts: [...now.posts, ...page.posts.filter((post) => !known.has(post.postId))],
          nextCursor: page.nextCursor,
          more: false,
        };
      });
    });
  }, [read]);

  return { list, reread, loadMore };
}
