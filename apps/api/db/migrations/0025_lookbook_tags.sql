-- 판 25: 룩북에 태그를 붙인다.
-- 태그는 # 없이 저장하고 화면에서 # 를 붙인다. 「모든 룩」 은 표에 없는 책이라 태그가 없다.
-- 한 권에 10개까지, 한 개는 1~10자이고 공백과 # 가 없다. 같은 태그를 두 번 붙이지 않는다.
-- 앞뒤 공백 정리와 중복 빼기는 API(apps/api/src/lookbook/tags.ts)가 하고, 여기서는 꼴만 막는다.

CREATE FUNCTION nuno_lookbook_tags_ok(p_tags text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT cardinality(p_tags) <= 10
    AND NOT EXISTS (
      SELECT 1 FROM unnest(p_tags) AS t(tag)
      WHERE tag IS NULL OR char_length(tag) NOT BETWEEN 1 AND 10 OR tag ~ '[#[:space:]]'
    )
    AND (SELECT count(DISTINCT tag) FROM unnest(p_tags) AS t(tag)) = cardinality(p_tags);
$$;

ALTER TABLE lookbooks
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}'
  CONSTRAINT lookbooks_tags_ok CHECK (nuno_lookbook_tags_ok(tags));

-- 새 함수는 기본 권한이 없다. 룩북을 만들고 고치는 nuno_api 가 CHECK 안에서 부를 수 있게 준다.
GRANT EXECUTE ON FUNCTION nuno_lookbook_tags_ok(text[]) TO nuno_api;
