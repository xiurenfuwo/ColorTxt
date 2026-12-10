/**
 * epub `<ruby>` 注音标记与段落样式标记的阅读端解析。
 * 转换层把 base 与注音一起写进自定界标记 `<span rt="…">base</span>`
 * （见 ebookMarkdownEmit.formatRubyAnnotationMark），把居中/小字样式写进行首
 * `<span ct="c s"></span>`（见 formatLineStyleMark）；阅读器只读态据此把
 * 含注音/样式的行替换为 ViewZone 渲染；标题行/无 base 段仅剥标记为纯文本。
 */

export type MdRubySegment = {
  /** base 文本在 plainText 中的起始列（1-based） */
  start: number;
  endExclusive: number;
  base: string;
  annotation: string;
};

/** 原行列 → plainText 列的连续映射片段（标记处无片段） */
export type MdRubyColumnPiece = {
  /** 原行 1-based 起始列（含） */
  origStart: number;
  /** 原行 1-based 结束列（不含） */
  origEnd: number;
  /** plainText 1-based 起始列（含） */
  plainStart: number;
};

export type MdRubyLineParts = {
  /** 剥离标记（base 归位展开）后的整行文本 */
  plainText: string;
  /** 按出现顺序的注音段（start/endExclusive 为 plainText 内 1-based 列区间） */
  segments: MdRubySegment[];
  /** 原行列映射片段；链接命中列换算用 */
  pieces: MdRubyColumnPiece[];
  /** `<span ct>` 行样式标记（c=居中，s=小一号） */
  style: { center: boolean; small: boolean };
};

/** rt=注音（捕获 1 属性、2 base）；ct=行样式（捕获 3 标志）。属性与内容都经 HTML 转义 */
export const RE_RUBY_MARK =
  /<span rt="([^"]*)">([\s\S]*?)<\/span>|<span ct="([^"]*)"><\/span>/g;

const RE_HTML_ATTR_UNESCAPES: ReadonlyArray<[RegExp, string]> = [
  [/&quot;/g, '"'],
  [/&lt;/g, "<"],
  [/&gt;/g, ">"],
  [/&amp;/g, "&"],
];

export function unescapeRubyMarkAttrText(s: string): string {
  let out = s;
  for (const [re, to] of RE_HTML_ATTR_UNESCAPES) out = out.replace(re, to);
  return out;
}

/** 剥标记并把 base 内容归位（标题行/裸标记行用），保留其余文本原样 */
export function stripRubyMarksFromLine(line: string): string {
  return line.replace(
    RE_RUBY_MARK,
    (
      _full,
      _ann: string | undefined,
      base: string | undefined,
      ct: string | undefined,
    ) => (ct !== undefined ? "" : unescapeRubyMarkAttrText(base ?? "")),
  );
}

/** 行内是否含注音标记 */
export function lineHasRubyMark(line: string): boolean {
  return line.includes('<span rt="');
}

/** 行内是否含段落样式标记 */
export function lineHasStyleMark(line: string): boolean {
  return line.includes('<span ct="');
}

/**
 * 拆分单行：标记自定界（base 在标记内容里），标记之间的普通文本保持原样
 * （含全角空格缩进与链接占位符），不会并入任何注音段。
 * `<span ct>` 行样式标记不产生文本，只记录行样式。
 */
export function splitRubyMarkLine(line: string): MdRubyLineParts {
  const segments: MdRubySegment[] = [];
  const pieces: MdRubyColumnPiece[] = [];
  const textPieces: string[] = [];
  const style = { center: false, small: false };
  let lastEnd = 0;
  let cursor = 0; // plainText 已累积的字符数
  RE_RUBY_MARK.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RE_RUBY_MARK.exec(line)) != null) {
    if (m[3] !== undefined) {
      // 行样式标记（ct）：无文本，只记样式
      if (m.index > lastEnd) {
        const plain = line.slice(lastEnd, m.index);
        textPieces.push(plain);
        pieces.push({
          origStart: lastEnd + 1,
          origEnd: m.index,
          plainStart: cursor + 1,
        });
        cursor += plain.length;
      }
      lastEnd = m.index + m[0].length;
      style.center = style.center || /(^|\s)c(\s|$)/.test(m[3]);
      style.small = style.small || /(^|\s)s(\s|$)/.test(m[3]);
      continue;
    }
    // 标记前的普通文本原样保留
    if (m.index > lastEnd) {
      const plain = line.slice(lastEnd, m.index);
      textPieces.push(plain);
      pieces.push({
        origStart: lastEnd + 1,
        origEnd: m.index,
        plainStart: cursor + 1,
      });
      cursor += plain.length;
    }
    const base = unescapeRubyMarkAttrText(m[2] ?? "");
    const annotation = unescapeRubyMarkAttrText(m[1] ?? "");
    lastEnd = m.index + m[0].length;
    if (base.length === 0 || annotation.length === 0) continue;
    textPieces.push(base);
    // base 来自标记内容：原行侧映射到整个标记区间
    pieces.push({
      origStart: m.index + 1,
      origEnd: m.index + 1 + m[0].length,
      plainStart: cursor + 1,
    });
    segments.push({
      start: cursor + 1,
      endExclusive: cursor + base.length + 1,
      base,
      annotation,
    });
    cursor += base.length;
  }
  if (lastEnd < line.length) textPieces.push(line.slice(lastEnd));
  // 尾巴（最后一个标记之后的文本）同样要登记列映射片段
  if (lastEnd < line.length) {
    pieces.push({
      origStart: lastEnd + 1,
      origEnd: line.length + 1,
      plainStart: cursor + 1,
    });
  }
  const plainText = textPieces.join("");
  return { plainText, segments, pieces, style };
}

/**
 * 原行列 → plainText 列。列落在标记间隙（无映射片段）时返回 0。
 */
export function mapRubyColumnToPlain(
  parts: MdRubyLineParts,
  column: number,
): number {
  const col = Math.max(1, Math.floor(column));
  for (const piece of parts.pieces) {
    if (col >= piece.origStart && col < piece.origEnd) {
      return piece.plainStart + (col - piece.origStart);
    }
  }
  return 0;
}
