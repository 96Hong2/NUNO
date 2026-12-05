// 시험용 공급사 설정 줄을 넣는 SQL 을 낸다. scripts/e2e-api.mjs 가 로컬 개발 DB 와 e2e DB 에 넣는다.
// 줄은 꺼 둔 채(enabled false) 시험용으로만 연다(test_selectable). 동의 문구 판은 앱 번들 판과 같은 1 이다.
// 이미 있는 줄은 고치지 않는다. 값을 바꾸려면 판 4 규칙대로 새 줄을 넣는다.
import { PROVIDER_CATALOG } from "../generation/provider-catalog.ts";

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const values = PROVIDER_CATALOG.map(
  (entry) =>
    `(${quote(entry.provider)}, ${quote(entry.model)}, ${quote(entry.modelVersion)}, 'sync', 2, ` +
    `${quote(entry.country)}, 2, ${entry.priceUsd}, false, true)`,
).join(",\n  ");

process.stdout.write(`INSERT INTO provider_configs
  (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled,
   test_selectable)
VALUES
  ${values}
ON CONFLICT (provider, model, model_version, mode) DO NOTHING;
`);
