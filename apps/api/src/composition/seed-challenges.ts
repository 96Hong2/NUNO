// 견본 챌린지 「가을 레이어드」 를 이번 주부터 다섯 주에 넣는 SQL 을 낸다.
// scripts/e2e-api.mjs 가 로컬 개발 DB 와 e2e DB 에 넣는다. 그 주에 살아 있는 챌린지가 있으면 고치지 않는다.
// 주는 API 와 같은 한국 날짜 월요일 계산(challenge-week.ts)으로 정한다.
import { kstWeekStarts } from "../feed/challenge-week.ts";

const SAMPLE_TITLE = "가을 레이어드";
const WEEKS = 5;

const values = kstWeekStarts(new Date(), WEEKS)
  .map((week) => `('${week}', '${SAMPLE_TITLE}', 'scripts/e2e-api.mjs')`)
  .join(",\n  ");

process.stdout.write(`INSERT INTO challenges (week_start, title, created_by)
VALUES
  ${values}
ON CONFLICT (week_start) WHERE removed_at IS NULL DO NOTHING;
`);
