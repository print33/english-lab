const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse, match } = require("./english-lab");
test("BOM, CRLF, multiline, fractional seconds and sorting", () => {
  assert.deepEqual(
    parse(
      "\ufeff1\r\n01:00:02,050 --> 01:00:03.5\r\n<i>a</i>\r\nb\r\n\r\n00:00:01,000 --> 00:00:02,000\nfirst",
    ),
    [
      { start: 1, end: 2, text: "first" },
      { start: 3602.05, end: 3603.5, text: "a b" },
    ],
  );
});
test("invalid or untimed cues", () =>
  assert.deepEqual(
    parse(
      "plain\n\n00:00:03,000 --> 00:00:01,000\na\n\n00:00:99 --> 00:01:40\nb",
    ),
    [],
  ));
test("match positive overlaps, exclude touching endpoints and gaps", () => {
  const en = parse("[00:00] a\n[00:02] b\n[00:04] c");
  const kr = parse("[00:01] 가\n[00:02] 나\n[00:03] 다\n[00:04] 끝");
  assert.deepEqual(match(en, kr.slice(0, 3)), ["가", "나 / 다", ""]);
  assert.deepEqual(match(en, [{ start: 1, end: 3, text: "둘" }]), [
    "둘",
    "",
    "",
  ]);
});
test("SMI blank sync ends previous cue", () =>
  assert.deepEqual(
    parse('<SYNC Start=500><P>가<br>나<sync start="2500"><p>&nbsp;'),
    [{ start: 0.5, end: 2.5, text: "가 나" }],
  ));
test("independent SAMI clocks and blank end markers", () => {
  const { bilingual } = require("./english-lab");
  const source =
    "<SYNC Start=500><P Class=ENCC>A<SYNC Start=1000><P Class=KRCC>가<SYNC Start=2500><P Class=ENCC>&nbsp;<SYNC Start=2000><P Class=KRCC>&nbsp;";
  assert.deepEqual(bilingual(source), {
    en: [{ start: 0.5, end: 2.5, text: "A" }],
    kr: [{ start: 1, end: 2, text: "가" }],
  });
  assert.equal(bilingual("<SYNC Start=0><P Class=KRCC>가"), null);
});
test("best overlap, Korean shift, and credit removal", () => {
  const en = parse("[00:01] A\n[00:03] B");
  const kr = parse("[00:02.9] 가\n[00:04] 한글번역 : example");
  assert.deepEqual(match(en, kr), ["", "가"]);
  assert.deepEqual(match(en, kr, -1), ["가", ""]);
});
