import { test } from "node:test";
import assert from "node:assert/strict";
import { STARS_HEADER, formatStarsSection, withStars } from "../../src/lib/prompts/stars.ts";

test("별이 없으면 시스템 프롬프트를 그대로 둔다", () => {
  assert.equal(withStars("[인격]\n친절하다", []), "[인격]\n친절하다");
  assert.equal(formatStarsSection([]), "");
});

test("별 I1, I2…를 번호와 함께 참고 칸으로 붙인다", () => {
  const out = withStars("[인격]\n친절하다", [
    { id: 1, content: "시험 앞에서는 범위가 넓은 것부터 걱정한다" },
    { id: 3, content: " 재즈를 들으며 쉰다 " },
  ]);
  assert.ok(out.startsWith("[인격]\n친절하다\n\n" + STARS_HEADER));
  assert.ok(out.includes("- I1: 시험 앞에서는 범위가 넓은 것부터 걱정한다"));
  assert.ok(out.includes("- I3: 재즈를 들으며 쉰다"));
});

test("참고만 하게: 그대로 읊거나 기억을 드러내지 않고, 지금 대화가 다르면 지금 대화를 따른다", () => {
  const sec = formatStarsSection([{ id: 1, content: "x" }]);
  assert.ok(sec.includes("참고만"));
  assert.ok(sec.includes("드러내지 않는다"));
  assert.ok(sec.includes("지금 대화를 따른다"));
});
