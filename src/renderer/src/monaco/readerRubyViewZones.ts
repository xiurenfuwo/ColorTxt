import type * as monaco from "monaco-editor";
import {
  splitRubyMarkLine,
  mapRubyColumnToPlain,
  lineHasRubyMark,
  lineHasStyleMark,
  type MdRubyLineParts,
} from "../markdown/markdownRuby";
import { getLineSpacingPx } from "./lineSpacing";

/** `replaceRubyMarkLinesWithViewZones` 返回：注音 View Zone id 与删行前 Monaco 行号（降序） */
export type ReplaceRubyMarksResult = {
  zoneIds: string[];
  deletedOriginalLineNumbersDesc: number[];
};

/** 注音行内的链接命中（列区间为原展示行列） */
export type RubyZoneLinkHit = {
  startColumn: number;
  endColumnExclusive: number;
  targetId: string;
  label?: string;
  iconRel?: string;
  externalUrl?: string;
};

/** zone 内链接被点击的载荷 */
export type RubyZoneLinkClickInfo = {
  targetId: string;
  label?: string;
  iconRel?: string;
  externalUrl?: string;
  clientX: number;
  clientY: number;
  /** zone 邻接（上方）的保留展示行：弹窗锚定用 */
  anchorDisplayLine: number;
};

export type ReplaceRubyMarksOptions = {
  /** 展示行号 → 该行链接命中（行号为当前模型展示行，即删图后、删注音行前） */
  getLinkHitsForLine?: (line: number) => readonly RubyZoneLinkHit[];
  /** zone 内链接被点击 */
  onZoneLinkClick?: (info: RubyZoneLinkClickInfo) => void;
  /**
   * ordinal 基座：图片等先建 zone 的数量。同一锚点上 Monaco 按 ordinal 排序，
   * 两轮 pass 都从 0 编号会把注音/样式 zone 排到图片 zone 之前（跑到图片上面）。
   */
  ordinalBase?: number;
};

const RE_ATX_PREFIX = /^\s{0,3}#{1,6}\s+/;

/** 供段间距/字号变更时重测注音行高度（delegate.heightInPx 可变） */
type ActiveRubyZone = {
  zone: monaco.editor.IViewZone;
  frame: HTMLElement;
  small: boolean;
};
const activeRubyZones = new Map<string, ActiveRubyZone>();

/** 扫描全文：含注音段或行样式的行 → ViewZone；其余含标记的行 → 仅剥标记 */
function collectRubyMatches(text: string): {
  zoneLines: Map<number, MdRubyLineParts>;
  stripOnlyLines: Map<number, string>;
} {
  const zoneLines = new Map<number, MdRubyLineParts>();
  const stripOnlyLines = new Map<number, string>();
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.length > 0 ? normalized.split("\n") : [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const hasRuby = lineHasRubyMark(line);
    const hasStyle = lineHasStyleMark(line);
    if (!hasRuby && !hasStyle) continue;
    const parts = splitRubyMarkLine(line);
    const styled = parts.style.center || parts.style.small;
    const zoneWorthy =
      !RE_ATX_PREFIX.test(line) &&
      parts.plainText.trim().length > 0 &&
      ((hasRuby && parts.segments.length > 0) || (hasStyle && styled));
    if (zoneWorthy) {
      zoneLines.set(i + 1, parts);
    } else {
      // 标题行 / 无 base 段 / 空样式行：保留展示行，仅剥标记（样式降级不渲染）
      stripOnlyLines.set(i + 1, parts.plainText);
    }
  }
  return { zoneLines, stripOnlyLines };
}

/**
 * Monaco 将 `.view-zones` 容器宽设为 `max(scrollWidth, contentWidth)`，
 * 与插图 ViewZone 同样把 zone 根节点限制为正文同一 contentWidth。
 */
function syncRubyViewZoneBox(
  editor: monaco.editor.IStandaloneCodeEditor,
  dom: HTMLElement,
): void {
  const { contentWidth } = editor.getLayoutInfo();
  dom.style.width = `${Math.max(0, contentWidth - 14)}px`;
}

function applyEditorFontStyles(
  monacoApi: typeof monaco,
  editor: monaco.editor.IStandaloneCodeEditor,
  dom: HTMLElement,
): void {
  const fontInfo = editor.getOption(monacoApi.editor.EditorOption.fontInfo);
  dom.style.fontFamily = fontInfo.fontFamily;
  dom.style.fontSize = `${fontInfo.fontSize}px`;
  dom.style.lineHeight = `${fontInfo.lineHeight}px`;
  dom.style.letterSpacing = fontInfo.letterSpacing
    ? `${fontInfo.letterSpacing}px`
    : "";
}

function createLinkSpan(
  text: string,
  hit: RubyZoneLinkHit,
): HTMLElement {
  const span = document.createElement("span");
  span.className = "readerRubyZoneLink";
  span.dataset.colortxtTarget = hit.targetId;
  if (hit.label) span.dataset.colortxtLabel = hit.label;
  if (hit.iconRel) span.dataset.colortxtIconRel = hit.iconRel;
  if (hit.externalUrl) span.dataset.colortxtExternal = hit.externalUrl;
  span.style.pointerEvents = "auto";
  span.style.cursor = "pointer";
  span.style.color = "var(--reader-ebook-link-color)";
  span.appendChild(document.createTextNode(text));
  return span;
}

/** 按列区间把 text 写入 parent，命中区间的子串渲染为可点链接 */
function emitTextWithLinks(
  parent: HTMLElement,
  text: string,
  textStartCol: number,
  mappedLinks: { start: number; endExclusive: number; hit: RubyZoneLinkHit }[],
): void {
  if (!text) return;
  const start = textStartCol;
  const end = textStartCol + text.length;
  const overlapping = mappedLinks
    .filter((l) => l.endExclusive > start && l.start < end)
    .sort((a, b) => a.start - b.start);
  let cursor = start;
  for (const l of overlapping) {
    const s = Math.max(cursor, l.start);
    const e = Math.min(end, l.endExclusive);
    if (s >= e) continue;
    if (s > cursor) {
      parent.appendChild(
        document.createTextNode(text.slice(cursor - start, s - start)),
      );
    }
    let linkText = text.slice(s - start, e - start);
    if (/^[\u3000\u200b]+$/.test(linkText)) {
      // 图标链接占位符：zone 无装饰渲染，改为可见文字
      linkText = l.hit.label?.trim() || "注";
    }
    parent.appendChild(createLinkSpan(linkText, l.hit));
    cursor = e;
  }
  if (cursor < end) {
    parent.appendChild(document.createTextNode(text.slice(cursor - start)));
  }
}

/** 用真实 `<ruby>/<rt>` 元素重建整行内容；文本一律走 textContent 防注入 */
function buildRubyLineDom(
  parts: MdRubyLineParts,
  mappedLinks: { start: number; endExclusive: number; hit: RubyZoneLinkHit }[],
): HTMLElement {
  const frame = document.createElement("div");
  frame.className = "readerRubyViewZoneFrame";
  // 与正文一致的换行策略（CJK 逐字断行），保证测量与实际渲染宽度行为一致
  frame.style.whiteSpace = "pre-wrap";
  frame.style.wordBreak = "break-all";
  let cursor = 1;
  for (const seg of parts.segments) {
    emitTextWithLinks(
      frame,
      parts.plainText.slice(cursor - 1, seg.start - 1),
      cursor,
      mappedLinks,
    );
    const ruby = document.createElement("ruby");
    ruby.className = "readerRubyViewZoneRuby";
    ruby.style.rubyAlign = "center";
    const baseEl = document.createElement("span");
    emitTextWithLinks(baseEl, seg.base, seg.start, mappedLinks);
    ruby.appendChild(baseEl);
    const rt = document.createElement("rt");
    rt.textContent = seg.annotation;
    rt.style.fontSize = "0.55em";
    rt.style.opacity = "0.78";
    rt.style.userSelect = "none";
    ruby.appendChild(rt);
    frame.appendChild(ruby);
    cursor = seg.endExclusive;
  }
  emitTextWithLinks(frame, parts.plainText.slice(cursor - 1), cursor, mappedLinks);
  return frame;
}

/** 原展示行列区间 → plainText 列区间；落在标记间隙时按邻接片段钳制，无法映射返回 null */
function mapLinkHitToPlain(
  parts: MdRubyLineParts,
  hit: RubyZoneLinkHit,
): { start: number; endExclusive: number; hit: RubyZoneLinkHit } | null {
  let s = mapRubyColumnToPlain(parts, hit.startColumn);
  if (!s) {
    // 起点在标记间隙：向右找到首个可映射列
    for (let c = hit.startColumn; c < hit.endColumnExclusive; c++) {
      s = mapRubyColumnToPlain(parts, c);
      if (s) break;
    }
  }
  if (!s) return null;
  let eLast = mapRubyColumnToPlain(parts, Math.max(1, hit.endColumnExclusive - 1));
  if (!eLast) eLast = s;
  const plainLen = parts.plainText.length;
  const start = Math.max(1, Math.min(s, plainLen));
  const endExclusive = Math.max(start + 1, Math.min(eLast + 1, plainLen + 1));
  return { start, endExclusive, hit };
}

/** 离屏测量注音行按当前正文栏宽软换行后的实际高度 */
function measureRubyFrameHeight(
  editor: monaco.editor.IStandaloneCodeEditor,
  frame: HTMLElement,
): number {
  const probe = frame.cloneNode(true) as HTMLElement;
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.left = "-99999px";
  probe.style.top = "0";
  // 旧布局的高度上限不能参与新布局测量，否则变窄后永远测不到新增的行。
  probe.style.maxHeight = "none";
  syncRubyViewZoneBox(editor, probe);
  document.body.appendChild(probe);
  const h = Math.max(1, Math.ceil(probe.getBoundingClientRect().height));
  probe.remove();
  return h;
}

/**
 * 删去含注音标记的展示行并插入 `<ruby>` ViewZone；
 * 标题行/裸标记行仅剥标记（模型内编辑），不产生 ViewZone。
 * 行内链接命中渲染为可点元素，点击经 `onZoneLinkClick` 上抛（弹注释/跳转）。
 */
export function replaceRubyMarkLinesWithViewZones(
  monacoApi: typeof monaco,
  editor: monaco.editor.IStandaloneCodeEditor,
  options?: ReplaceRubyMarksOptions,
): ReplaceRubyMarksResult {
  const model = editor.getModel();
  if (!model) return { zoneIds: [], deletedOriginalLineNumbersDesc: [] };
  const doc = model;

  const workingText = doc.getValue();
  const { zoneLines, stripOnlyLines } = collectRubyMatches(workingText);
  if (zoneLines.size === 0 && stripOnlyLines.size === 0) {
    return { zoneIds: [], deletedOriginalLineNumbersDesc: [] };
  }

  // 标题行/裸标记行：就地剥标记，行号不变
  if (stripOnlyLines.size > 0) {
    const edits: monaco.editor.IIdentifiedSingleEditOperation[] = [];
    for (const [lineNumber, plain] of stripOnlyLines) {
      const lineContent = doc.getLineContent(lineNumber);
      if (lineContent === plain) continue;
      edits.push({
        range: new monacoApi.Range(
          lineNumber,
          1,
          lineNumber,
          lineContent.length + 1,
        ),
        text: plain,
      });
    }
    if (edits.length > 0) doc.applyEdits(edits);
  }
  if (zoneLines.size === 0) {
    return { zoneIds: [], deletedOriginalLineNumbersDesc: [] };
  }

  const lineNumbersAsc = [...zoneLines.keys()].sort((a, b) => a - b);
  const deletedOriginalLineNumbersDesc = [...lineNumbersAsc].sort(
    (a, b) => b - a,
  );
  const zoneLineSet = new Set(lineNumbersAsc);

  function deletedBefore(row: number): number {
    return lineNumbersAsc.filter((x) => x < row).length;
  }

  /**
   * View Zone 插在上一条非注音内容行之后；向上只跳过其它注音行，
   * 不跳过「注音行、空行、注音行」里的空行（与插图同规则）。
   */
  function afterLineNumberFor(line: number): number {
    let k = line - 1;
    while (k >= 1 && zoneLineSet.has(k)) {
      k -= 1;
    }
    if (k < 1) return 0;
    return k - deletedBefore(k);
  }

  // 链接命中须在删行前取（列区间为删行前展示行）
  const zoneSpecs: {
    afterLineNumber: number;
    parts: MdRubyLineParts;
    mappedLinks: { start: number; endExclusive: number; hit: RubyZoneLinkHit }[];
  }[] = [];
  for (const specLine of lineNumbersAsc) {
    const parts = zoneLines.get(specLine)!;
    const hits = options?.getLinkHitsForLine?.(specLine) ?? [];
    const mappedLinks = hits
      .map((h) => mapLinkHitToPlain(parts, h))
      .filter((x): x is NonNullable<typeof x> => x != null);
    zoneSpecs.push({
      afterLineNumber: afterLineNumberFor(specLine),
      parts,
      mappedLinks,
    });
  }

  // 用 applyEdits 逐行删除（而非 setValue 整体替换）：Monaco 对增量编辑会自动平移
  // 已有 zone（插图 zone）的锚点行号；整模型替换不会，插图会随前面的删行逐个下漂
  const deletionEdits: monaco.editor.IIdentifiedSingleEditOperation[] = [];
  const lineCountBefore = doc.getLineCount();
  for (const specLine of lineNumbersAsc) {
    if (specLine < lineCountBefore) {
      // 连同行尾换行一起删
      deletionEdits.push({
        range: new monacoApi.Range(specLine, 1, specLine + 1, 1),
        text: "",
      });
    } else {
      // 末行无换行：仅清空内容
      deletionEdits.push({
        range: new monacoApi.Range(
          specLine,
          1,
          specLine,
          doc.getLineMaxColumn(specLine) + 1,
        ),
        text: "",
      });
    }
  }
  doc.applyEdits(deletionEdits);

  const gapPx = getLineSpacingPx();
  const zoneIds: string[] = [];
  const ordinalBase = Math.max(0, Math.floor(options?.ordinalBase ?? 0));
  let zoneOrdinal = 0;
  editor.changeViewZones((accessor) => {
    for (const spec of zoneSpecs) {
      const afterLineNumber = spec.afterLineNumber;
      const afterColumn =
        afterLineNumber > 0
          ? doc.getLineMaxColumn(afterLineNumber)
          : undefined;
      const dom = document.createElement("div");
      dom.className = "readerRubyViewZone";
      dom.style.display = "block";
      dom.style.overflow = "hidden";
      dom.style.pointerEvents = "none";
      dom.style.boxSizing = "border-box";
      syncRubyViewZoneBox(editor, dom);
      const frame = buildRubyLineDom(spec.parts, spec.mappedLinks);
      frame.style.boxSizing = "border-box";
      // 字体设在 frame 上：离屏测量克隆的是 frame，必须自带字体上下文
      applyEditorFontStyles(monacoApi, editor, frame);
      if (spec.parts.style.center) {
        frame.style.textAlign = "center";
      }
      if (spec.parts.style.small) {
        const fi = editor.getOption(monacoApi.editor.EditorOption.fontInfo);
        frame.style.fontSize = `${Math.max(9, Math.round(fi.fontSize * 0.85))}px`;
      }
      dom.appendChild(frame);
      const contentHeightPx = measureRubyFrameHeight(editor, frame);
      const total = contentHeightPx + gapPx;
      dom.style.height = `${total}px`;
      dom.style.paddingBottom = gapPx > 0 ? `${gapPx}px` : "";
      frame.style.maxHeight = `${contentHeightPx}px`;
      if (options?.onZoneLinkClick && spec.mappedLinks.length > 0) {
        const anchorLine = afterLineNumber > 0 ? afterLineNumber : 1;
        // editorHost 捕获阶段 pointerdown 会先行处理（点击翻页/内链），
        // 把锚定展示行记在 frame 上，供捕获阶段直接激活链接
        frame.dataset.colortxtAnchorLine = String(anchorLine);
        frame.addEventListener("click", (ev) => {
          const target = ev.target as Element | null;
          const linkEl = target?.closest?.(".readerRubyZoneLink");
          if (!(linkEl instanceof HTMLElement)) return;
          ev.preventDefault();
          ev.stopPropagation();
          options.onZoneLinkClick?.({
            targetId: linkEl.dataset.colortxtTarget ?? "",
            label: linkEl.dataset.colortxtLabel || undefined,
            iconRel: linkEl.dataset.colortxtIconRel || undefined,
            externalUrl: linkEl.dataset.colortxtExternal || undefined,
            clientX: ev.clientX,
            clientY: ev.clientY,
            anchorDisplayLine: anchorLine,
          });
        });
      }
      const zone: monaco.editor.IViewZone = {
        afterLineNumber,
        afterColumn,
        ordinal: ordinalBase + zoneOrdinal++,
        heightInPx: total,
        domNode: dom,
        onDomNodeTop: () => {
          syncRubyViewZoneBox(editor, dom);
        },
      };
      const id = accessor.addZone(zone);
      activeRubyZones.set(id, { zone, frame, small: Boolean(spec.parts.style.small) });
      zoneIds.push(id);
    }
  });
  // 双 rAF 自愈：CJK 字体回退 / ruby 实际排布与离屏测量的偏差，挂载后用真实 DOM 实测修正；
  // 自定义字体异步加载完成后再修一次
  const selfHeal = () => {
    if (zoneIds.length > 0 && editor.getModel() === doc) {
      syncRubyViewZonesLayout(monacoApi, editor, zoneIds);
    }
  };
  requestAnimationFrame(() => requestAnimationFrame(selfHeal));
  document.fonts?.ready.then(selfHeal).catch(() => {});
  return { zoneIds, deletedOriginalLineNumbersDesc };
}

/**
 * 段间距 / 字号变更后：重套字体样式并重测注音行高度，刷新 ViewZone 总高度。
 */
export function syncRubyViewZonesLayout(
  monacoApi: typeof monaco,
  editor: monaco.editor.IStandaloneCodeEditor,
  zoneIds: readonly string[],
): void {
  if (zoneIds.length === 0) return;
  const gapPx = getLineSpacingPx();
  editor.changeViewZones((accessor) => {
    for (const id of zoneIds) {
      const rec = activeRubyZones.get(id);
      if (!rec?.zone.domNode) continue;
      const dom = rec.zone.domNode;
      syncRubyViewZoneBox(editor, dom);
      applyEditorFontStyles(monacoApi, editor, rec.frame);
      if (rec.small) {
        const fi = editor.getOption(monacoApi.editor.EditorOption.fontInfo);
        rec.frame.style.fontSize = `${Math.max(9, Math.round(fi.fontSize * 0.85))}px`;
      }
      const contentHeightPx = measureRubyFrameHeight(editor, rec.frame);
      const total = contentHeightPx + gapPx;
      dom.style.height = `${total}px`;
      dom.style.paddingBottom = gapPx > 0 ? `${gapPx}px` : "";
      rec.frame.style.maxHeight = `${contentHeightPx}px`;
      rec.zone.heightInPx = total;
      accessor.layoutZone(id);
    }
  });
}

export function removeRubyViewZonesById(
  editor: monaco.editor.IStandaloneCodeEditor,
  zoneIds: readonly string[],
): void {
  if (zoneIds.length === 0) return;
  editor.changeViewZones((accessor) => {
    for (const id of zoneIds) {
      accessor.removeZone(id);
      activeRubyZones.delete(id);
    }
  });
}
