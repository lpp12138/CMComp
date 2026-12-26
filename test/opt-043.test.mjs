import test from "node:test";
import assert from "node:assert/strict";
import { capRecommendations, reviewDiscovery } from "../src/chatDiscovery.js";

for (const [name, kept, extra] of [
  ["plain bullets", "- 甲\n- 乙", "- 丙"],
  ["nested evidence", "推荐\n1. 甲\n   - **证据**\n2. 乙\n   1. 引文", "3. 丙"],
  ["mixed markers", "＊ 甲\n\t- 来源\n• 乙", "+ 丙"],
  ["common indent", "推荐\n  - 甲\n    - 来源\n  - 乙", "  - 丙"],
]) {
  test("discovery caps only top-level items: " + name, () => {
    const answer = kept + "\n" + extra;
    assert.deepEqual(reviewDiscovery(answer, { limit: 2 }, []), [
      "最多列出2个结果，不附备选。",
    ]);
    assert.equal(capRecommendations(answer, 2), kept);
    assert.deepEqual(reviewDiscovery(kept, { limit: 2 }, []), []);
    assert.equal(capRecommendations(kept, 2), kept);
  });
}
