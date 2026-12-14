import assert from "node:assert/strict";
import { normalizeSearchText } from "../../pages/assets/js/search-normalization.js";

assert.equal(normalizeSearchText("数学"), "数学");
assert.equal(normalizeSearchText("數學"), "数学");
assert.equal(normalizeSearchText("數學"), normalizeSearchText("数学"));

assert.equal(normalizeSearchText("頭髮"), "头发");
assert.equal(normalizeSearchText("头发"), "头发");
assert.equal(normalizeSearchText("乾乾淨淨"), "干干净净");

const catalog = ["数学", "數學", "高等数学", "高等數學", "物理"];
const simpleQuery = normalizeSearchText("数学");
const traditionalQuery = normalizeSearchText("數學");
const simpleResults = catalog.filter(title => normalizeSearchText(title).includes(simpleQuery));
const traditionalResults = catalog.filter(title => normalizeSearchText(title).includes(traditionalQuery));

assert.deepEqual(simpleResults, ["数学", "數學", "高等数学", "高等數學"]);
assert.deepEqual(traditionalResults, simpleResults);

const metadata = ["講義", "數學", "Kim"];
assert.ok(normalizeSearchText(metadata.join(" ")).includes(normalizeSearchText("数学")));
assert.ok(normalizeSearchText("數學").includes(normalizeSearchText("学")));
assert.equal(normalizeSearchText("數學／数学"), "数学/数学");

console.log("Bidirectional Simplified/Traditional Chinese search normalization tests passed.");
