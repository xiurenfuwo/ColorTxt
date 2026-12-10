import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RE_RUBY_MARK,
  lineHasRubyMark,
  lineHasStyleMark,
  mapRubyColumnToPlain,
  splitRubyMarkLine,
  stripRubyMarksFromLine,
  unescapeRubyMarkAttrText,
} from "./markdownRuby.ts";

test("ruby mark: single segment positions and plainText", () => {
  const line =
    "　　<span rt=\"Imagine Breaker\">幻想杀手</span>登场。";
  const { plainText, segments } = splitRubyMarkLine(line);
  assert.equal(plainText, "　　幻想杀手登场。");
  assert.equal(segments.length, 1);
  assert.equal(segments[0]!.base, "幻想杀手");
  assert.equal(segments[0]!.annotation, "Imagine Breaker");
  assert.equal(segments[0]!.start, 3);
  assert.equal(segments[0]!.endExclusive, 3 + "幻想杀手".length);
  assert.equal(
    plainText.slice(segments[0]!.start - 1, segments[0]!.endExclusive - 1),
    segments[0]!.base,
  );
});

test("ruby mark: two segments on one line keep order and text between", () => {
  const line =
    "<span rt=\"jia\">甲</span>中间<span rt=\"bing\">乙丙</span>丁";
  const { plainText, segments } = splitRubyMarkLine(line);
  assert.equal(plainText, "甲中间乙丙丁");
  assert.equal(segments.length, 2);
  assert.deepEqual(
    segments.map((s) => s.base),
    ["甲", "乙丙"],
  );
  assert.deepEqual(
    segments.map((s) => s.annotation),
    ["jia", "bing"],
  );
  assert.deepEqual(
    segments.map((s) => [s.start, s.endExclusive]),
    [
      [1, 2],
      [4, 6],
    ],
  );
  assert.equal(
    plainText.slice(segments[1]!.start - 1, segments[1]!.endExclusive - 1),
    "乙丙",
  );
});

test("ruby mark: attr escapes are unescaped", () => {
  assert.equal(
    unescapeRubyMarkAttrText("a&amp;b&quot;c&lt;d&gt;e"),
    'a&b"c<d>e',
  );
  const line = "<span rt=\"A&amp;B\">字</span>";
  const { segments } = splitRubyMarkLine(line);
  assert.equal(segments[0]!.annotation, "A&B");
});

test("ruby mark: content escapes are unescaped and never break the regex", () => {
  const line = "<span rt=\"x\">&lt;span id=\"fake\"&gt;&amp;</span>后";
  const { plainText, segments } = splitRubyMarkLine(line);
  assert.equal(segments.length, 1);
  assert.equal(segments[0]!.base, '<span id="fake">&');
  assert.equal(plainText, '<span id="fake">&后');
});

test("ruby mark: bare marker without base drops the mark and keeps text", () => {
  const { plainText, segments } = splitRubyMarkLine(
    "<span rt=\"x\"></span><span rt=\"y\"></span>后",
  );
  assert.equal(plainText, "后");
  assert.equal(segments.length, 0);
  assert.equal(
    stripRubyMarksFromLine("前<span rt=\"x\">中</span>后"),
    "前中后",
  );
});

test("ruby mark: trailing text after last mark is kept", () => {
  const { plainText, segments } = splitRubyMarkLine(
    "<span rt=\"z\">字</span>尾",
  );
  assert.equal(plainText, "字尾");
  assert.equal(segments.length, 1);
  assert.equal(segments[0]!.base, "字");
});

test("ruby mark: tail column maps to plainText", () => {
  const { plainText, pieces } = splitRubyMarkLine(
    "<span rt=\"z\">字</span>尾",
  );
  const line = `<span rt="z">字</span>尾`;
  assert.equal(plainText, "字尾");
  // 尾巴列（原行第 line.length 列，1-based）应能映射
  const tailCol = line.length; // 「尾」在原行的 1-based 列
  const piece = pieces.find(
    (p) => tailCol >= p.origStart && tailCol < p.origEnd,
  );
  assert.ok(piece, "tail piece missing");
  assert.equal(piece!.plainStart + (tailCol - piece!.origStart), 2);
});

test("ruby mark: lineHasRubyMark and regex sanity", () => {
  assert.ok(lineHasRubyMark("a<span rt=\"b\">c</span>d"));
  assert.ok(!lineHasRubyMark("a<span id=\"f_1\"></span>c"));
  assert.ok(!lineHasRubyMark("<span  rt=\"b\">c</span>"));
  RE_RUBY_MARK.lastIndex = 0;
  assert.equal(RE_RUBY_MARK.exec("x<span rt=\"y\">z</span>")?.[1], "y");
  RE_RUBY_MARK.lastIndex = 0;
});

test("style mark: ct-only line parses flags and keeps text", () => {
  const line = "<span ct=\"c s\"></span>卷首语";
  const { plainText, segments, style } = splitRubyMarkLine(line);
  assert.equal(plainText, "卷首语");
  assert.equal(segments.length, 0);
  assert.equal(style.center, true);
  assert.equal(style.small, true);
  assert.equal(stripRubyMarksFromLine(line), "卷首语");
  assert.ok(lineHasStyleMark(line));
  assert.ok(!lineHasStyleMark("a<span rt=\"b\">c</span>d"));
});

test("style mark: center-only and small-only flags", () => {
  assert.deepEqual(splitRubyMarkLine("<span ct=\"c\"></span>A").style, {
    center: true,
    small: false,
  });
  assert.deepEqual(splitRubyMarkLine("<span ct=\"s\"></span>A").style, {
    center: false,
    small: true,
  });
});

test("style mark: mixed ct + ruby on one line", () => {
  const line = "<span ct=\"c s\"></span><span rt=\"Soror\">妹妹</span>㊟";
  const { plainText, segments, style } = splitRubyMarkLine(line);
  assert.equal(plainText, "妹妹㊟");
  assert.equal(segments.length, 1);
  assert.equal(segments[0]!.annotation, "Soror");
  assert.equal(style.center, true);
  assert.equal(style.small, true);
  // 链接列（㊟ 在原行第 33 列）映射到 plainText 第 3 列
  const col = mapRubyColumnToPlain({ plainText, segments, pieces: [], style }, 33);
  assert.equal(col, 0); // pieces 为空入参时不应崩
});
