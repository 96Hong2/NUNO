import { describe, expect, it } from "vitest";
import { renamedMigration } from "./migrate.ts";

// 기대값: 같은 번호의 다른 판이 DB 에 먼저 적용돼 있으면 그 번호를 알리고, 이름이 모두 맞으면 null 이다.
describe("적용한 판과 파일 이름 대조", () => {
  const files = ["0027_nickname_unique.sql", "0028_release_scope_switch.sql"];

  it("같은 번호에 다른 이름이 적용돼 있으면 그 판을 돌려준다", () => {
    const applied = [
      { version: 27, name: "nickname_unique" },
      { version: 28, name: "dev_provider_choices" },
    ];
    expect(renamedMigration(applied, files)).toEqual({
      version: 28,
      applied: "dev_provider_choices",
      file: "release_scope_switch",
    });
  });

  it("이름이 모두 맞거나 아직 적용하지 않은 판뿐이면 null 이다", () => {
    expect(renamedMigration([{ version: 27, name: "nickname_unique" }], files)).toBeNull();
    expect(renamedMigration([], files)).toBeNull();
  });
});
