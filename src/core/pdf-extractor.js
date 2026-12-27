/**
 * Next-Gen Document Extractor (PDF, DOCX, EPUB, TXT)
 * - Adaptive 1D two-cluster space threshold per PDF page (prevents kerning-split words like "si vil" & "başarıla r")
 * - Preface-preserving front-matter filtering
 * - Complete footnote & photo-caption elimination
 * - Pure assembly function `assemblePdfDocumentFromRawPages` for deterministic testing
 */

import {
  trLower,
  trUpper,
  isBinaryContent,
  normalizeTurkishChars,
  repairBrokenTokens,
  cleanTocTitleText,
  normalizeForMatch,
  tokenizeText,
  isEnglishDocument,
  hasSplitWords,
  isDecimalOrAbbreviation,
  VALID_TR_TWO_LETTER_WORDS,
  VALID_SHORT_FOREIGN_OR_ABBR,
  EN_FLEX_TWO_LETTER
} from './turkish-text.js';

export const PARSER_VERSION = 2;

const PDF_EN_TWO_LETTER_GUARD = new Set([
  'am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'hi', 'if',
  'in', 'is', 'it', 'me', 'my', 'no', 'of', 'oh', 'ok', 'on', 'or',
  'ox', 'so', 'to', 'up', 'us', 'we'
]);

function isPdfSentenceEndToken(w) {
  return Boolean(w) && /[.!?…][”"’')]*$/.test(w) && !isDecimalOrAbbreviation(w);
}

function snapChapterWordIndexToSentence(words, idx, maxForward = 30) {
  if (!words || words.length === 0 || idx <= 0) return 0;
  const clamped = Math.max(0, Math.min(words.length - 1, idx));
  if (clamped === 0 || isPdfSentenceEndToken(words[clamped - 1])) {
    return clamped;
  }
  // Check previous sentence start if within 3 words
  for (let back = 1; back <= 3; back++) {
    const cand = clamped - back;
    if (cand <= 0) return 0;
    if (isPdfSentenceEndToken(words[cand - 1])) {
      return cand;
    }
  }
  // Check next sentence start within maxForward words
  const maxFwd = Math.min(words.length - 1, clamped + maxForward);
  for (let fwd = clamped; fwd < maxFwd; fwd++) {
    if (isPdfSentenceEndToken(words[fwd]) && fwd + 1 < words.length) {
      return fwd + 1;
    }
  }
  return clamped;
}

function splitAllCapsGroupPrefix(titleStr) {
  if (!titleStr) return null;
  const tokens = String(titleStr).trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 4) return null;

  let capsEnd = 0;
  let capsWordCount = 0;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const letters = t.match(/[a-zA-ZğüşıöçĞÜŞİÖÇ]/g) || [];
    const uppers = t.match(/[A-ZĞÜŞİÖÇ]/g) || [];
    const isAllCapsWord = letters.length >= 2 && uppers.length / letters.length >= 0.85 && !/:$/.test(t);
    const isNumConnector = capsWordCount > 0 && /^(?:\d{1,3}|[IVXLCDM]{1,5}|·|-|–)$/.test(t);
    if (isAllCapsWord) {
      capsWordCount++;
      capsEnd = i + 1;
    } else if (isNumConnector) {
      capsEnd = i + 1;
    } else {
      break;
    }
  }

  if (capsWordCount < 2 || capsEnd >= tokens.length) return null;

  const restTokens = tokens.slice(capsEnd);
  if (restTokens.length < 2) return null;
  const restStr = restTokens.join(' ');
  const firstRest = restTokens[0];
  const startsWithTitleCase = /^[A-ZĞÜŞİÖÇ][a-zğüşıöç]/.test(firstRest);
  const restHasLower = /[a-zğüşıöç]{2,}/.test(restStr);
  if (!startsWithTitleCase || !restHasLower || restStr.length < 5) return null;

  const groupPrefix = tokens.slice(0, capsEnd).join(' ').replace(/[·\-–\s]+$/, '').trim();
  if (!groupPrefix) return null;

  return { groupPrefix, chapterTitle: restStr };
}

import {
  isPrefaceLine,
  isIntroOrChapterHeadingLine,
  parseTocLineEntry,
  isTocPage,
  filterNativePdfOutline,
  extractChaptersFromPlainText
} from './toc-detector.js';

/**
 * Deterministic 1D 2-cluster split on gapX/fontSize ratios to distinguish
 * intra-word kerning from actual word spaces on a PDF page.
 */
export function computeAdaptiveSpaceThreshold(ratios) {
  const valid = (ratios || []).filter(r => Number.isFinite(r) && r >= 0.03 && r <= 0.70);
  if (valid.length < 12) return 0.24;

  const sorted = [...valid].sort((a, b) => a - b);
  const n = sorted.length;
  const prefixSum = new Float64Array(n + 1);
  const prefixSq = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = sorted[i];
    prefixSum[i + 1] = prefixSum[i] + v;
    prefixSq[i + 1] = prefixSq[i] + v * v;
  }
  const totalSum = prefixSum[n];
  const totalSq = prefixSq[n];

  let bestThreshold = 0.24;
  let bestSse = Infinity;
  let bestGap = 0;

  for (let k = 2; k < n - 2; k++) {
    if (sorted[k] === sorted[k - 1]) continue;
    const sumL = prefixSum[k];
    const sumR = totalSum - sumL;
    const meanL = sumL / k;
    const meanR = sumR / (n - k);
    if (meanR - meanL < 0.08) continue;

    const sseL = prefixSq[k] - k * meanL * meanL;
    const sseR = (totalSq - prefixSq[k]) - (n - k) * meanR * meanR;
    const sse = sseL + sseR;

    if (sse < bestSse) {
      bestSse = sse;
      bestThreshold = (meanL + meanR) / 2;
      bestGap = meanR - meanL;
    }
  }

  if (bestGap < 0.08) return 0.24;
  return Math.max(0.14, Math.min(0.34, bestThreshold));
}

export function isPublisherOrBioPage(pageText, linesOrPageNum, maybePageNum) {
  const lines = Array.isArray(linesOrPageNum) ? linesOrPageNum : [];
  const pageNum = Array.isArray(linesOrPageNum) ? (maybePageNum || 1) : (linesOrPageNum || 1);

  if (pageNum > 14) return false;

  // CRITICAL: Never discard a page that starts with Preface / Önsöz / Sunuş / Giriş!
  for (let i = 0; i < Math.min(4, lines.length); i++) {
    const t = typeof lines[i] === 'string' ? lines[i] : (lines[i]?.text || '');
    if (isPrefaceLine(t) || isIntroOrChapterHeadingLine(t)) {
      return false;
    }
  }
  const headSlice = (pageText || '').slice(0, 140);
  if (isPrefaceLine(headSlice)) return false;

  const lower = trLower(pageText || '');
  const strongTriggers = ['isbn', 'sertifika no', 'yayın hakları', 'tüm hakları saklıdır', 'fikir ve sanat eserleri yasası'];
  const secondaryTriggers = [
    'baskı ve cilt', 'kapak tasarım', 'sayfa tasarım', 'yayına hazırlayan',
    'matbaa', 'kitabevi yayın', 'tel :', 'tel:', 'faks :', 'faks:', 'yayımlanmış eserleri',
    'eserleri şunlardır', 'kitapları şunlardır', 'yükseköğrenimini', 'mezun oldu', 'www.',
    'doğdu. ilk ve orta öğrenimini', 'copyright ©', 'printed in'
  ];

  let strongCount = 0;
  strongTriggers.forEach(t => { if (lower.includes(t)) strongCount++; });
  let totalCount = strongCount;
  secondaryTriggers.forEach(t => { if (lower.includes(t)) totalCount++; });

  if (strongCount >= 1 && totalCount >= 2) return true;
  const isAuthorBioWithBiblio =
    /(?:doğdu|doğmuş|doğmuştur)/.test(lower) &&
    /(?:yayımlanmış eserleri|eserleri şunlardır|ilk ve orta öğrenimini|mezun olmuştur|tahsilini|tercüme eseri|başlıca romanları)/.test(lower);
  if (isAuthorBioWithBiblio && pageNum <= 10) return true;
  const wordCount = (pageText || '').trim().split(/\s+/).filter(Boolean).length;
  return totalCount >= 3 && wordCount < 320;
}

export function isCoverOrFrontMatterJunkPage(lines, pageNum, lastTocPdfPage = 0) {
  if (!lines || lines.length === 0) return true;
  const pageText = lines.map(l => l.text || '').join(' ').trim();
  if (!pageText) return true;

  // Protect Preface / Intro even if placed before TOC!
  for (let i = 0; i < Math.min(4, lines.length); i++) {
    if (isPrefaceLine(lines[i].text) || isIntroOrChapterHeadingLine(lines[i].text)) {
      return false;
    }
  }

  if (isPublisherOrBioPage(pageText, lines, pageNum)) {
    return true;
  }

  // Only treat very short pre-TOC pages (covers, half-titles, dedications) as junk
  if (lastTocPdfPage > 0 && pageNum < lastTocPdfPage) {
    const wordCount = pageText.split(/\s+/).filter(Boolean).length;
    if (wordCount <= 22) return true;
  }

  return false;
}

function isTextSizeLine(lineObj, medianFontSize) {
  return !(medianFontSize > 0) || !(lineObj.fontSize < medianFontSize * 0.92);
}

// "Tablo 3.5: ...", "Resim 5 Atatürk ..." and "Levha XII", but not "Tablo 3.5'te ...", "Tabloya baktı" or "resim yapardı"
function hasCaptionLabel(text) {
  const lower = trLower(text);
  const label = lower.match(/^(?:fotoğraf|resim|şekil|tablo|harita|belge|levha|gravür|kaynak)\s*(?:[-–]?\s*(\d+(?:[.\-–]\d+)*[a-z]?|[ıivx]+)(?![\p{L}\d]))?\s*/u);
  if (!label || text[0] === lower[0]) return false;
  const rest = text.slice(label[0].length);
  if (rest.startsWith(':')) return true;
  return Boolean(label[1]) && (!rest || /^(?:[.)\-–—](?!\s*\p{Ll})|[\p{Lu}“"(])/u.test(rest));
}

export function isPhotoCaptionText(lineObj, medianFontSize, bodyLeftX, bodyWidth, pageHasImages) {
  if (!lineObj || !lineObj.text) return false;
  const trimmed = lineObj.text.trim();
  const lower = trLower(trimmed);

  if (hasCaptionLabel(trimmed)) return true;

  // In the type size of the text only "Soldan sağa: ..." is a caption, "Ortada kimse yoktu." is not
  if (isTextSizeLine(lineObj, medianFontSize)) {
    return /(?:^(?:üstte|altta|yanda|solda|sağda|ortada|arka sıra|ön sıra)|sağ baştan|sol baştan|soldan sağa|sağdan sola|oturanlar|ayaktakiler)[^:]{0,12}:/.test(lower);
  }

  if (/^(?:sağ baştan|sol baştan|soldan sağa|sağdan sola|oturanlar|ayaktakiler|üstte|altta|yanda|solda|sağda|ortada|arka sıra|ön sıra)(?!\p{L})/u.test(lower) && trimmed[0] !== lower[0]) {
    return true;
  }

  if (/sağ baştan|sol baştan|soldan sağa|oturanlar:|ayaktakiler:/.test(lower) && trimmed.length < 250) {
    return true;
  }

  if (medianFontSize > 0 && lineObj.fontSize > 0) {
    const captionFsRatio = pageHasImages ? 0.91 : 0.78;
    if (lineObj.fontSize < medianFontSize * captionFsRatio) {
      return true;
    }
  }

  const hasLargeGapAbove = lineObj.gapAbove > medianFontSize * 2.3;
  if ((pageHasImages || hasLargeGapAbove) && trimmed.length < 150) {
    if (/\(\d{4}\)\.?$/.test(trimmed) || /\([a-zA-ZğüşıöçĞÜŞİÖÇ\s,]+\d{4}\)\.?$/.test(trimmed)) {
      return true;
    }
    if (/(görülüyor|görünmektedir|birlikte|hatıra|ziyaretinde|incelemelerde|bulunurken|çıkarken|karşılarken|fotoğrafı|kupürü)/i.test(trimmed)) {
      return true;
    }
  }

  return false;
}

// "3", "3.", "[3]", "*" or "†" at the start of a line (\uF02A is the asterisk of the Symbol font),
// but not the start of "3.5", "294-348", "16(1)" or "10 Mart"
const FOOTNOTE_MARK_RX = /^(?:[*∗†‡§\uF02A]|\[\d{1,3}\]|\d{1,3}(?!\d|\s?[.,(–-]\s?\d|\s?(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)))/i;
// "20. yüzyılın" and "100 akçe" go on with a sentence, "3 age., s. 64" and "4. bkz. ..." do not
const COUNTED_WORD_RX = /^\d{1,3}\.?\s(?!a\.|ag[emt]|bkz|krş|ibid|aynı|adı geçen|see|cf)\p{Ll}/u;
const hasFootnoteMark = text => FOOTNOTE_MARK_RX.test(text) && !COUNTED_WORD_RX.test(text);

export function isFootnoteStartLine(lineObj, medianFontSize, isLowerHalf) {
  if (!lineObj || !lineObj.text || !isLowerHalf) return false;
  const trimmed = lineObj.text.trim();
  if (!isTextSizeLine(lineObj, medianFontSize)) {
    return hasFootnoteMark(trimmed);
  }

  // Same type size as the text, as in scanned books: "33 Sinan Meydan, ... Kitabevi", "102 age.,s.64."
  // Lines such as "250 sayfalık", "20. yüzyıl", "6.3 Yöntem" and "19 Mayıs" belong to the text.
  if (/^\d{1,3}\s*(?:age\.|a\.g\.e|agm|bkz\.?|ibid|aynı eser)/i.test(trimmed)) {
    return true;
  }
  if (!/^\d{1,3}\s?["“'‘]?[A-ZĞÜŞİÖÇ]/.test(trimmed) || !hasFootnoteMark(trimmed)) {
    return false;
  }
  if (/[a-zA-ZğüşıöçĞÜŞİÖÇ]{22,}/.test(trimmed)) {
    return true;
  }
  if (/a\.g\.e|bkz\.|çev\.|yayın|kitabevi|basımevi|\bcilt\b|sayfa|\bs\.\s*\d|bas\.,/i.test(trimmed)) {
    return true;
  }
  // Glued OCR footnote like "33BediaAkarsu,AtatürkDevrimiveTemelleri,3.bas.,İstanbul,2003,s.180"
  return /^\d{1,3}[A-ZĞÜŞİÖÇ][a-zğüşıöç]+[A-ZĞÜŞİÖÇ]/.test(trimmed);
}

// "[3] Yazar ..." with "[4] ..." further down opens a list of notes. A single "[3] Yazar ..." or "* ..." is a note when
// it stands apart from the text and its mark occurs above. A bullet or a citation such as "[3], ..." does neither.
function opensNotes(lines, idx, isLowerHalf) {
  const mark = lines[idx].text.trim().match(/^(?:(?:\*{1,4}|[†‡])(?=\s*\S)|\[(\d{1,3})\](?=\s*(?:["“‘(]?\p{Lu}|https?:|www\.)))/u);
  if (!mark || lines.slice(idx + 1).some(l => l.fontSize > lines[idx].fontSize * 1.1)) return false;
  if (mark[1] && lines.slice(idx + 1).some(l => l.text.trim().startsWith(`[${Number(mark[1]) + 1}]`))) return true;
  const standsApart = lines[idx].gapAbove > lines[idx].fontSize * 1.5;
  return standsApart && isLowerHalf(lines[idx]) && lines.slice(0, idx).some(l => l.text.trim().indexOf(mark[0]) > 0);
}

/**
 * Index of the first footnote line on a page, or -1.
 * Footnotes run down to the bottom of the page. A citation, a superscript or a quote in small type
 * can look like the start of one, but the text continues below it.
 */
export function findFootnoteStart(lines, medianFontSize, isLowerHalf, openNoteFontSize = 0) {
  const isLongLine = l => l.text.length > 38;
  // A page can hold nothing but small type, such as a document in an appendix
  const textFontSize = lines.some(l => isTextSizeLine(l, medianFontSize))
    ? medianFontSize
    : Math.max(0, ...lines.filter(isLongLine).map(l => l.fontSize));
  const isTextLine = l => isTextSizeLine(l, textFontSize);
  // A page number in the margin can share a line with a note number ("3 78")
  const isBareNumber = l => /^[\d\s]{1,10}$/.test(l.text);

  let blockStart = lines.length;
  while (blockStart > 0 && (!isTextLine(lines[blockStart - 1]) || isBareNumber(lines[blockStart - 1]))) blockStart--;
  while (blockStart < lines.length && isTextLine(lines[blockStart])) blockStart++;

  if (blockStart > 0 && blockStart < lines.length) {
    // A long note goes on at the bottom of the next page, without a mark
    if (openNoteFontSize > 0 && Math.abs(lines[blockStart].fontSize - openNoteFontSize) < 0.3) {
      return blockStart;
    }
    const hasTextAbove = lines.slice(0, blockStart).some(l => isTextLine(l) && isLongLine(l));
    const marked = lines.findIndex((l, idx) => idx >= blockStart && hasFootnoteMark(l.text.trim()));
    if (marked >= 0 && (hasTextAbove || isLowerHalf(lines[marked]))) {
      return marked;
    }
  }
  return lines.findIndex((l, idx) =>
    opensNotes(lines, idx, isLowerHalf) ||
    (isTextLine(l) && isFootnoteStartLine(l, textFontSize, isLowerHalf(l)))
  );
}

export function extractStructuredLinesFromPage(content, opts = {}) {
  const rawItems = [];
  (content.items || []).forEach(item => {
    if (!item.str) return;
    const cleanedStr = normalizeTurkishChars(item.str)
      .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])\u00AD\s*([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1$2')
      .replace(/\u00AD$/g, '-')
      .replace(/\u00AD/g, '');
    if (!cleanedStr.trim()) return;
    const x = item.transform[4];
    const y = item.transform[5];
    const w = item.width || 0;
    const fontSize = Math.hypot(item.transform[0], item.transform[1]) || Math.abs(item.transform[3]) || 10;
    rawItems.push({ str: cleanedStr, x, y, w, fontSize });
  });

  if (rawItems.length === 0) {
    return { lines: [], medianFontSize: 10, minY: 0, maxY: 800, bodyLeftX: 50, bodyWidth: 400 };
  }

  rawItems.sort((a, b) => b.y - a.y);

  const groupedLines = [];
  rawItems.forEach(item => {
    let targetLine = null;
    for (let i = groupedLines.length - 1; i >= Math.max(0, groupedLines.length - 5); i--) {
      if (Math.abs(groupedLines[i].y - item.y) <= 2.8) {
        targetLine = groupedLines[i];
        break;
      }
    }
    if (!targetLine) {
      targetLine = { y: item.y, items: [] };
      groupedLines.push(targetLine);
    }
    targetLine.items.push(item);
  });

  groupedLines.sort((a, b) => b.y - a.y);

  // Collect gap/fontSize ratios across all lines to learn this page's adaptive space threshold
  const pageGapRatios = [];
  const pageRawSampleParts = [];
  groupedLines.forEach(g => {
    g.items.sort((a, b) => a.x - b.x);
    if (pageRawSampleParts.length < 120) {
      pageRawSampleParts.push(g.items.map(it => it.str).join(' '));
    }
    for (let k = 1; k < g.items.length; k++) {
      const prev = g.items[k - 1];
      const cur = g.items[k];
      const prevW = prev.w > 0 ? prev.w : (prev.str.length * (prev.fontSize || 10) * 0.52);
      const gapX = cur.x - (prev.x + prevW);
      const fs = cur.fontSize || prev.fontSize || 10;
      if (fs > 0 && gapX > 0) {
        pageGapRatios.push(gapX / fs);
      }
    }
  });
  const adaptiveSpaceRatio = computeAdaptiveSpaceThreshold(pageGapRatios);
  const pageIsEnglish = (opts && typeof opts.isEnglish === 'boolean')
    ? opts.isEnglish
    : isEnglishDocument(pageRawSampleParts.join(' '));
  const repairOpts = { isEnglish: pageIsEnglish };

  const fontSizes = [];
  const leftXs = [];
  const widths = [];

  const lines = groupedLines.map((g, idx) => {
    let text = '';
    let maxFs = 0;
    const minX = g.items[0].x;
    const lastItem = g.items[g.items.length - 1];
    const maxX = lastItem.x + (lastItem.w || 20);

    for (let k = 0; k < g.items.length; k++) {
      const it = g.items[k];
      if (it.fontSize > maxFs) maxFs = it.fontSize;
      if (k > 0) {
        const prev = g.items[k - 1];
        const prevWidth = prev.w > 0 ? prev.w : (prev.str.length * (prev.fontSize || 10) * 0.52);
        const gapX = it.x - (prev.x + prevWidth);
        const fs = it.fontSize || prev.fontSize || 10;
        let spaceThreshold = Math.max(1.0, fs * adaptiveSpaceRatio);

        // Keep only directional quotes here so gapX > spaceThreshold decides for ambiguous straight '"'
        const prevEndsWithOpenPunct = /[“«(\[\-\u2010\u2011\u2012\u2013\u2014]$/.test(text);
        const curTrim = it.str.trim();
        const curStartsWithClosePunct = /^[”»)\]'’.,;:!?]/.test(curTrim);

        // Lower gap threshold after sentence-ending punctuation before capitalized next sentence (e.g. "blue." + "Ad")
        const prevEndsSentencePunct = /(?:[a-zğüşıöç]{2,}|[12]\d{3}|[”"»')])[.!?…]$/.test(text);
        const curStartsSentenceUpper = /^[A-ZĞÜŞİÖÇ]/.test(curTrim) && !/^[A-ZĞÜŞİÖÇ]\.$/.test(curTrim);
        if (prevEndsSentencePunct && curStartsSentenceUpper) {
          spaceThreshold = Math.min(spaceThreshold, Math.max(0.4, fs * 0.08));
        }

        // Kerning-break guard for detached single letter or 2-letter non-word Turkish syllable
        const curBare = curTrim.replace(/[.,;:!?”"')]$/, '');
        const curLower = trLower(curBare);
        const curAsciiLower = /^[a-zA-Z]{2}$/.test(curBare) ? curBare.toLowerCase() : null;
        const isDetachedSingleLower =
          /^[a-zğüşıöç][.,;:!?”"')]?$/.test(curTrim) &&
          curTrim[0] !== 'o' &&
          !(pageIsEnglish && (curTrim[0] === 'a' || curTrim[0] === 'i'));
        const isDetachedTwoLetterSyllable =
          !pageIsEnglish &&
          /^[a-zğüşıöç]{2}$/.test(curLower) &&
          !VALID_TR_TWO_LETTER_WORDS.has(curLower) &&
          !VALID_SHORT_FOREIGN_OR_ABBR.has(curLower) &&
          !EN_FLEX_TWO_LETTER.has(curLower) &&
          !(curAsciiLower !== null && PDF_EN_TWO_LETTER_GUARD.has(curAsciiLower));

        let forceAttachToPrev = false;
        if ((isDetachedSingleLower || isDetachedTwoLetterSyllable) && /[a-zA-ZğüşıöçĞÜŞİÖÇ]$/.test(text)) {
          const nextIt = k + 1 < g.items.length ? g.items[k + 1] : null;
          const itW = it.w > 0 ? it.w : (curTrim.length * fs * 0.52);
          const gapRight = nextIt ? (nextIt.x - (it.x + itW)) : 999;
          if (!nextIt) {
            if (gapX < fs * 0.42) forceAttachToPrev = true;
          } else if (gapX <= gapRight * 0.85 || gapX < fs * 0.16) {
            forceAttachToPrev = true;
          }
        }

        if (
          !forceAttachToPrev &&
          gapX > spaceThreshold &&
          !text.endsWith(' ') &&
          !it.str.startsWith(' ') &&
          !prevEndsWithOpenPunct &&
          !curStartsWithClosePunct
        ) {
          text += ' ';
        }
      }
      text += it.str;
    }

    // One line is too short to tell a torn syllable from a word, assemblePdfDocumentFromRawPages decides
    const cleanText = repairBrokenTokens(text.replace(/\s+/g, ' ').trim(), { hasSplitWords: false });

    // Geometric right-aligned TOC page number detection
    let rightNumber = null;
    let rightNumberX = null;
    let leftTitle = null;
    if (g.items.length >= 2) {
      let m = g.items.length - 1;
      let numStr = '';
      let rightmostNumX = null;
      while (m >= 1 && /^\d{1,4}$/.test(g.items[m].str.trim())) {
        const curIt = g.items[m];
        const prevIt = g.items[m - 1];
        const prevW = prevIt.w > 0 ? prevIt.w : (prevIt.str.length * (prevIt.fontSize || 10) * 0.5);
        const gap = curIt.x - (prevIt.x + prevW);
        if (rightmostNumX === null) rightmostNumX = curIt.x + (curIt.w || 10);
        numStr = curIt.str.trim() + numStr;
        if (gap > (curIt.fontSize || 10) * 0.40 || !/^\d+$/.test(prevIt.str.trim())) {
          m--;
          break;
        }
        m--;
      }
      if (/^[1-9]\d{0,3}$/.test(numStr) && m >= 0) {
        const firstNumItem = g.items[m + 1];
        const prevItem = g.items[m];
        const gapX = firstNumItem.x - (prevItem.x + (prevItem.w || 0));
        const rawLeft = g.items.slice(0, m + 1).map(it => it.str).join(' ');
        const hasDots = /(?:\s*[.\u2026\u00b7•_-]\s*){2,}/.test(rawLeft);
        const cleanedLeft = cleanTocTitleText(rawLeft, repairOpts);
        if (cleanedLeft.length >= 2 && (hasDots || gapX > 18)) {
          rightNumber = parseInt(numStr, 10);
          rightNumberX = rightmostNumX;
          leftTitle = cleanedLeft;
        }
      }
    }

    if (cleanText.length > 25) {
      fontSizes.push(maxFs);
      leftXs.push(minX);
      widths.push(maxX - minX);
    }
    const prevY = idx > 0 ? groupedLines[idx - 1].y : g.y;
    const gapAbove = Math.max(0, prevY - g.y);

    return {
      text: cleanText,
      y: g.y,
      minX,
      maxX,
      fontSize: maxFs,
      gapAbove,
      rightNumber,
      rightNumberX,
      leftTitle
    };
  }).filter(l => l.text.length > 0);

  fontSizes.sort((a, b) => a - b);
  leftXs.sort((a, b) => a - b);
  widths.sort((a, b) => a - b);

  const medianFontSize = fontSizes.length > 0 ? fontSizes[Math.floor((fontSizes.length - 1) / 2)] : 10;
  const bodyLeftX = leftXs.length > 0 ? leftXs[Math.floor(leftXs.length / 2)] : 50;
  const bodyWidth = widths.length > 0 ? widths[Math.floor(widths.length / 2)] : 400;
  const maxY = lines.length > 0 ? lines[0].y : 800;
  const minY = lines.length > 0 ? lines[lines.length - 1].y : 0;

  return { lines, medianFontSize, minY, maxY, bodyLeftX, bodyWidth };
}

/**
 * Pure 3-pass PDF document assembly from structured rawPages + optional native outline.
 * Directly testable without PDF.js binary parsing.
 */
export function assemblePdfDocumentFromRawPages(rawPages, nativeOutline = [], options = {}) {
  const smartPdfClean = options.smartPdfClean !== false;
  const totalPages = options.totalPages || rawPages.length;

  // Document-level language detection (English vs Turkish)
  const docLangSample = rawPages
    .slice(0, 30)
    .map(p => (p.lines || []).map(l => l.text || '').join(' '))
    .join(' ');
  const docIsEnglish = typeof options.isEnglish === 'boolean'
    ? options.isEnglish
    : isEnglishDocument(docLangSample);
  const repairOpts = { isEnglish: docIsEnglish };

  const docText = rawPages.map(p => (p.lines || []).map(l => l.text || '').join('\n')).join('\n');
  const bodyRepairOpts = { isEnglish: docIsEnglish, hasSplitWords: !docIsEnglish && hasSplitWords(docText) };
  if (bodyRepairOpts.hasSplitWords) {
    rawPages.forEach(p => (p.lines || []).forEach((l, k) => {
      // The second half of a word hyphenated on the line above stays apart from the next word
      const isSecondHalf = k > 0 && /[a-zğüşıöç]-$/.test(p.lines[k - 1].text || '');
      const start = isSecondHalf ? (l.text || '').indexOf(' ') + 1 : 0;
      l.text = (l.text || '').slice(0, start) + repairBrokenTokens((l.text || '').slice(start), bodyRepairOpts);
    }));
  }

  // PASS 1: Detect contiguous TOC pages and parse genuine TOC entries
  const tocEntries = [];
  let currentTocGroup = '';
  let pendingTitlePrefix = '';
  let lastTocPdfPage = 0;
  let seenFirstTocPage = false;
  let nonTocStreakAfterToc = 0;
  let tocBlockEnded = false;
  let lastGroupHeaderEntry = null;

  function applyTocGroupHeader(groupText) {
    const trimmedRaw = String(groupText || '').trim();
    const numberedLabelMatch = trimmedRaw.match(/^(pro\s*je|bölüm|kısım|cilt|kitap)\s*(\d+)$/i);
    const cleanGroup = numberedLabelMatch
      ? `${numberedLabelMatch[1].replace(/\s+/g, '').toUpperCase()} ${numberedLabelMatch[2]}`
      : cleanTocTitleText(trimmedRaw, repairOpts);
    if (!cleanGroup) return;
    if (
      lastGroupHeaderEntry &&
      /^(?:proje|bölüm|kısım|cilt|kitap)\s*\d+$/i.test(trLower(lastGroupHeaderEntry.title)) &&
      !/^(?:proje|bölüm|kısım|cilt|kitap)\s*\d+$/i.test(trLower(cleanGroup))
    ) {
      const combinedGroup = `${lastGroupHeaderEntry.title} · ${cleanGroup}`;
      lastGroupHeaderEntry.title = combinedGroup;
      lastGroupHeaderEntry.group = combinedGroup;
      currentTocGroup = combinedGroup;
    } else {
      currentTocGroup = cleanGroup;
      const grpEntry = {
        title: cleanGroup,
        group: cleanGroup,
        page: null,
        pdfPage: null,
        wordIndex: null,
        isGroupHeader: true
      };
      tocEntries.push(grpEntry);
      lastGroupHeaderEntry = grpEntry;
    }
  }

  for (let idx = 0; idx < rawPages.length; idx++) {
    const p = rawPages[idx];
    const i = p.pdfPageNum;
    const pageIsToc = isTocPage(p.lines, i, totalPages, tocBlockEnded);
    p.isToc = pageIsToc;

    if (pageIsToc) {
      seenFirstTocPage = true;
      nonTocStreakAfterToc = 0;
      lastTocPdfPage = i;

      // If this TOC page clearly uses dotted/geometric page numbers, forbid loose trailing-number parsing
      // so group labels like "PRO JE 1" are never misread as page 1.
      let strictEntryCountOnPage = 0;
      for (let m = 0; m < p.lines.length; m++) {
        if (parseTocLineEntry(p.lines[m], totalPages, false)) {
          strictEntryCountOnPage++;
        }
      }
      const allowTrailingOnThisTocPage = strictEntryCountOnPage < 3;

      for (let k = 0; k < p.lines.length; k++) {
        const lineObj = p.lines[k];
        const lineStr = lineObj.text.trim();
        if (!lineStr) continue;
        if (/^(?:içindekiler|fihrist|contents|table of contents)$/i.test(trLower(lineStr))) continue;
        if (/^\d{1,4}$/.test(lineStr)) continue;

        const parsedEntry = parseTocLineEntry(lineObj, totalPages, allowTrailingOnThisTocPage);
        if (parsedEntry) {
          const rawCombined = pendingTitlePrefix
            ? `${pendingTitlePrefix} ${parsedEntry.title}`
            : parsedEntry.title;
          let fullTitle = cleanTocTitleText(rawCombined, repairOpts);
          pendingTitlePrefix = '';

          // Split ALL-CAPS group header prefix fused with Title-Case chapter title on same TOC line
          const splitGroup = splitAllCapsGroupPrefix(fullTitle);
          if (splitGroup) {
            applyTocGroupHeader(splitGroup.groupPrefix);
            fullTitle = cleanTocTitleText(splitGroup.chapterTitle, repairOpts);
          }

          lastGroupHeaderEntry = null;

          if (fullTitle.length >= 2) {
            let assignedGroup = cleanTocTitleText(currentTocGroup, repairOpts);
            const isPref = isPrefaceLine(fullTitle);
            if (!assignedGroup && isPref) {
              assignedGroup = 'ÖNSÖZ';
            } else if (!assignedGroup && tocEntries.length === 1 && isPrefaceLine(tocEntries[0].title) && parsedEntry.page === tocEntries[0].page) {
              assignedGroup = 'ÖNSÖZ';
            }

            tocEntries.push({
              title: fullTitle,
              group: assignedGroup,
              page: parsedEntry.page,
              pdfPage: null,
              wordIndex: null,
              isGroupHeader: false
            });
          }
        } else {
          const numberedGroupRaw = lineStr.match(/^(pro\s*je|bölüm|kısım|cilt|kitap)\s*(\d+)$/i);
          if (numberedGroupRaw) {
            pendingTitlePrefix = '';
            applyTocGroupHeader(`${numberedGroupRaw[1].replace(/\s+/g, '').toUpperCase()} ${numberedGroupRaw[2]}`);
            continue;
          }

          const cleanLine = cleanTocTitleText(lineStr, repairOpts);
          if (!cleanLine) continue;

          // Split ALL-CAPS group header prefix fused with Title-Case continuation on a non-entry TOC line
          const splitLine = splitAllCapsGroupPrefix(cleanLine);
          if (splitLine) {
            pendingTitlePrefix = '';
            applyTocGroupHeader(splitLine.groupPrefix);
            pendingTitlePrefix = splitLine.chapterTitle;
            continue;
          }

          const allLetters = cleanLine.match(/[a-zA-ZğüşıöçĞÜŞİÖÇ]/g) || [];
          const upperLetters = cleanLine.match(/[A-ZĞÜŞİÖÇ]/g) || [];
          const upperRatio = allLetters.length > 0 ? upperLetters.length / allLetters.length : 0;
          const isAllCaps = allLetters.length >= 3 && upperRatio >= 0.85;
          const compactClean = trLower(cleanLine).replace(/\s+/g, '');
          const isExplicitSectionHeader = /^(?:giriş|önsöz|sunuş|sonuç|sonsöz|(?:proje|bölüm|kısım|cilt|kitap)\d+)$/i.test(compactClean);

          if (isAllCaps || isExplicitSectionHeader) {
            pendingTitlePrefix = '';
            applyTocGroupHeader(cleanLine);
          } else {
            pendingTitlePrefix = pendingTitlePrefix ? `${pendingTitlePrefix} ${cleanLine}` : cleanLine;
          }
        }
      }
    } else if (seenFirstTocPage) {
      nonTocStreakAfterToc++;
      if (nonTocStreakAfterToc >= 1) {
        tocBlockEnded = true;
      }
    }
  }

  // Only fallback to native PDF outline if no visual TOC page existed AND outline passes quality filter
  if (tocEntries.length === 0 && nativeOutline && nativeOutline.length > 0) {
    const filteredOutline = filterNativePdfOutline(nativeOutline, totalPages);
    filteredOutline.forEach(no => tocEntries.push({
      title: cleanTocTitleText(no.title, repairOpts),
      group: no.group ? cleanTocTitleText(no.group, repairOpts) : '',
      page: no.page || 1,
      pdfPage: no.pdfPage || null,
      wordIndex: null,
      isGroupHeader: false
    }));
  }

  // Compute global body font size
  const allLongLineFontSizes = [];
  rawPages.filter(p => !p.isToc).forEach(p => {
    p.lines.forEach(l => {
      if (l.text.length > 38 && !/^\*|^sağ baştan|^sol baştan|^soldan sağa/i.test(l.text)) {
        allLongLineFontSizes.push(l.fontSize || 10);
      }
    });
  });
  allLongLineFontSizes.sort((a, b) => a - b);
  const globalBodyFontSize = allLongLineFontSizes.length > 0
    ? allLongLineFontSizes[Math.floor(allLongLineFontSizes.length / 2)]
    : 10;

  // Assign expected page bounds to group headers from their surrounding numbered TOC entries
  for (let t = 0; t < tocEntries.length; t++) {
    const te = tocEntries[t];
    if (te.isGroupHeader && !te.page) {
      let prevP = 1;
      for (let b = t - 1; b >= 0; b--) {
        if (tocEntries[b].page) { prevP = tocEntries[b].page; break; }
      }
      let nextP = null;
      for (let f = t + 1; f < tocEntries.length; f++) {
        if (tocEntries[f].page) { nextP = tocEntries[f].page; break; }
      }
      te._minPage = prevP;
      te._maxPage = nextP || totalPages;
      te._expectedPage = nextP || prevP;
    }
  }

  function isPageCompatibleWithTocEntry(te, displayPageNum, pdfPageNum) {
    if (!te) return false;
    if (te.page) {
      return Math.abs(displayPageNum - te.page) <= 8 || Math.abs(pdfPageNum - te.page) <= 15;
    }
    if (te.isGroupHeader) {
      const minP = Math.max(1, (te._minPage || 1) - 2);
      const maxP = (te._maxPage || totalPages) + 4;
      return (displayPageNum >= minP && displayPageNum <= maxP) ||
        (pdfPageNum >= minP && pdfPageNum <= maxP + 10);
    }
    return true;
  }

  const knownHeadingNorms = new Set();
  const tocNormMap = new Map();
  tocEntries.forEach(te => {
    const n = normalizeForMatch(te.title);
    if (n) {
      knownHeadingNorms.add(n);
      if (!tocNormMap.has(n)) tocNormMap.set(n, []);
      tocNormMap.get(n).push(te);
    }
    if (te.group) {
      knownHeadingNorms.add(normalizeForMatch(te.group));
      te.group.split('·').forEach(part => {
        const pn = normalizeForMatch(part);
        if (pn) {
          knownHeadingNorms.add(pn);
          if (!tocNormMap.has(pn)) tocNormMap.set(pn, []);
          tocNormMap.get(pn).push(te);
        }
      });
    }
  });

  // PASS 1.5: Detect repeated running headers/footers across non-TOC pages (>= 4 occurrences)
  const topHeaderCounts = new Map();
  const bottomFooterCounts = new Map();
  const normalizeHeaderCandidate = (txt) => {
    if (!txt) return '';
    const stripped = String(txt).replace(/\d+/g, '').trim();
    if (!stripped) return '';
    const norm = normalizeForMatch(stripped);
    return (norm.length >= 2 && norm.length <= 80) ? norm : '';
  };

  for (let idx = 0; idx < rawPages.length; idx++) {
    const p = rawPages[idx];
    if (p.isToc || !p.lines || p.lines.length < 3) continue;
    let firstNonNumIdx = -1;
    let lastNonNumIdx = -1;
    for (let k = 0; k < p.lines.length; k++) {
      const t = (p.lines[k].text || '').trim();
      if (t && !/^\d{1,4}$/.test(t)) {
        if (firstNonNumIdx === -1) firstNonNumIdx = k;
        lastNonNumIdx = k;
      }
    }
    if (firstNonNumIdx >= 0) {
      const topNorm = normalizeHeaderCandidate(p.lines[firstNonNumIdx].text);
      if (topNorm) topHeaderCounts.set(topNorm, (topHeaderCounts.get(topNorm) || 0) + 1);
    }
    if (lastNonNumIdx > firstNonNumIdx) {
      const botNorm = normalizeHeaderCandidate(p.lines[lastNonNumIdx].text);
      if (botNorm) bottomFooterCounts.set(botNorm, (bottomFooterCounts.get(botNorm) || 0) + 1);
    }
  }

  const runningTopHeaders = new Set();
  topHeaderCounts.forEach((cnt, norm) => { if (cnt >= 4) runningTopHeaders.add(norm); });
  const runningBottomFooters = new Set();
  bottomFooterCounts.forEach((cnt, norm) => { if (cnt >= 4) runningBottomFooters.add(norm); });

  // PASS 2: Filter junk front-matter, running headers/footers, dividers, footnotes, captions while PRESERVING Preface/Önsöz
  const allFinalWords = [];
  let runningWordCount = 0;
  const pageBreakIndices = [];
  const printedPageToWordIdx = new Map();
  const pdfPageToWordIdx = new Map();
  const pageRecords = [];
  let detectedOpeningHeading = null;
  const autoNoTocChapters = [];
  let seenFirstProsePage = false;
  let detectedBackNotesChapter = false;
  let openNoteFontSize = 0; // type size of a footnote that was cut off at the end of the previous page

  // Pre-check if document has later prose pages (so cover/translator half-titles <= p.4 can be skipped safely)
  const hasLaterProsePage = rawPages.some(p =>
    p.pdfPageNum >= 5 &&
    p.pdfPageNum <= 15 &&
    (p.lines || []).map(l => l.text || '').join(' ').split(/\s+/).filter(Boolean).length >= 30
  );
  // Pre-check if back-matter has consecutive endnote pages starting with [1], [2], ...
  const endnoteStartPages = new Set();
  if (tocEntries.length === 0 && totalPages >= 15) {
    const tailNotePages = rawPages.filter(p =>
      p.pdfPageNum >= Math.floor(totalPages * 0.75) &&
      p.lines && p.lines.length > 0 &&
      /^\[\d+\](?:\s|$)/.test((p.lines[0].text || '').trim())
    );
    if (tailNotePages.length >= 2) {
      tailNotePages.forEach(p => endnoteStartPages.add(p.pdfPageNum));
    }
  }

  for (let idx = 0; idx < rawPages.length; idx++) {
    const p = rawPages[idx];
    const i = p.pdfPageNum;

    if (p.isToc) continue;
    if (smartPdfClean && isCoverOrFrontMatterJunkPage(p.lines, i, lastTocPdfPage)) {
      continue;
    }
    if (
      smartPdfClean &&
      tocEntries.length === 0 &&
      hasLaterProsePage &&
      !seenFirstProsePage &&
      i <= 4
    ) {
      const preWords = (p.lines || []).map(l => l.text || '').join(' ').split(/\s+/).filter(Boolean).length;
      if (preWords <= 15) {
        continue;
      }
    }

    let printedPageNum = null;
    const lines = p.lines || [];
    const effectiveBodyFs = globalBodyFontSize > 0 ? globalBodyFontSize : (p.medianFontSize || 10);
    if (lines.length > 0) {
      const firstLine = lines[0].text.trim();
      const lastLine = lines[lines.length - 1].text.trim();
      if (/^\d{1,4}$/.test(lastLine)) {
        printedPageNum = parseInt(lastLine, 10);
      } else if (/^\d{1,4}$/.test(firstLine)) {
        printedPageNum = parseInt(firstLine, 10);
      } else if (lines.length >= 2 && lines[0].fontSize < effectiveBodyFs * 0.95) {
        const hdrMatch =
          firstLine.match(/^(\d{1,4})\s*[•|·\-–—]\s*\S/) ||
          firstLine.match(/\S\s*[•|·\-–—]\s*(\d{1,4})$/);
        if (hdrMatch) {
          printedPageNum = parseInt(hdrMatch[1], 10);
        }
      }
    }
    const displayPageNum = printedPageNum || i;

    let firstNonNumIdx = -1;
    let lastNonNumIdx = -1;
    if (lines.length >= 3) {
      for (let k = 0; k < lines.length; k++) {
        const t = (lines[k].text || '').trim();
        if (t && !/^\d{1,4}$/.test(t)) {
          if (firstNonNumIdx === -1) firstNonNumIdx = k;
          lastNonNumIdx = k;
        }
      }
    }

    const pageSpanY = Math.max(100, (p.maxY || 800) - (p.minY || 0));
    const filteredLineObjs = [];
    const rawHeadingLinesOnPage = [];
    let skipCaptionContinuation = 0;
    let captionFontSize = 0;
    // The lines of one caption share a type size, a note number inside a quote is much smaller than the quote
    const isSameTypeSize = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.1;

    const isPageNumberLine = lineIdx =>
      (lineIdx === 0 || lineIdx === lines.length - 1) && /^\d{1,4}$/.test(lines[lineIdx].text.trim());

    // Confirmed running header/footer OR small-font "<num> • <title>" running header
    const isRunningHeaderOrFooter = lineIdx => {
      if (!smartPdfClean || (lineIdx !== firstNonNumIdx && lineIdx !== lastNonNumIdx)) return false;
      const line = lines[lineIdx].text.trim();
      const candNorm = normalizeHeaderCandidate(line);
      const isBulletedPageHeader =
        lines.length >= 3 &&
        (lineIdx === 0 || lineIdx === lines.length - 1) &&
        lines[lineIdx].fontSize < effectiveBodyFs * 0.95 &&
        /^(?:\d{1,4}\s*[•|·\-–—]\s*\S.+|\S.+\s*[•|·\-–—]\s*\d{1,4})$/.test(line);
      const isRunning =
        isBulletedPageHeader ||
        (lineIdx === firstNonNumIdx && candNorm && runningTopHeaders.has(candNorm)) ||
        (lineIdx === lastNonNumIdx && candNorm && runningBottomFooters.has(candNorm));
      if (!isRunning) return false;
      const matchedTocList = tocNormMap.get(normalizeForMatch(line)) || tocNormMap.get(candNorm);
      const isRealTocHeadingHere = Boolean(
        matchedTocList && matchedTocList.some(e => isPageCompatibleWithTocEntry(e, displayPageNum, i))
      );
      return !isRealTocHeadingHere;
    };

    let footnoteStartIdx = lines.length;
    if (smartPdfClean) {
      const contentLines = lines.filter((l, idx) => l.text.trim() && !isPageNumberLine(idx) && !isRunningHeaderOrFooter(idx));
      const isLowerHalf = l => ((p.maxY || 800) - (l.y || 400)) > pageSpanY * 0.40;
      const start = findFootnoteStart(contentLines, effectiveBodyFs, isLowerHalf, openNoteFontSize);
      openNoteFontSize = 0;
      if (start >= 0) {
        footnoteStartIdx = lines.indexOf(contentLines[start]);
        const lastLine = contentLines[contentLines.length - 1];
        // "... tarihinde kabul edildi." and "s. 45." end a note, "... Ankara 1988, s." does not
        if (!/(?:\d|\p{L}{3})[.!?…”"’')\]]+$/u.test(lastLine.text.trim())) openNoteFontSize = lastLine.fontSize;
      }
    }

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const lineObj = lines[lineIdx];
      const line = lineObj.text.trim();
      if (!line) continue;

      if (isPageNumberLine(lineIdx) || isRunningHeaderOrFooter(lineIdx) || lineIdx >= footnoteStartIdx) {
        continue;
      }

      if (smartPdfClean) {
        const nonSpaceLen = line.replace(/\s+/g, '').length;
        const hasDigit = /\d/.test(line);
        const letterCount = (line.match(/[a-zA-ZğüşıöçĞÜŞİÖÇ]/g) || []).length;
        if (nonSpaceLen <= 4 && !hasDigit && letterCount <= 1 && !/^[Oo][.,;:!?]?$/.test(line)) {
          continue;
        }
      }

      if (smartPdfClean && i <= 5 && line.length < 95) {
        if (/^(?:[a-zA-ZğüşıöçĞÜŞİÖÇ]+\s+aslından\s+çeviren|çeviren|çeviri|tercüme|yayına\s+hazırlayan|editör|kapak\s+tasarım|dizi\s+editörü)\s*:/i.test(line)) {
          continue;
        }
      }

      if (skipCaptionContinuation > 0) {
        if (
          (effectiveBodyFs > 0 && lineObj.fontSize >= effectiveBodyFs * 0.94) ||
          (lineObj.fontSize > captionFontSize && !isSameTypeSize(lineObj.fontSize, captionFontSize))
        ) {
          skipCaptionContinuation = 0;
        } else {
          skipCaptionContinuation--;
          if (line.length < 95 && !/[.!?]$/.test(line)) {
            continue;
          }
        }
      }

      if (smartPdfClean && isPhotoCaptionText(lineObj, effectiveBodyFs, p.bodyLeftX, p.bodyWidth, p.pageHasImages)) {
        if (filteredLineObjs.length > 0) {
          const prevObj = filteredLineObjs[filteredLineObjs.length - 1];
          const prevAdded = prevObj.text;
          const prevIsSmallCaption = effectiveBodyFs > 0 && prevObj.fontSize > 0 && prevObj.fontSize < effectiveBodyFs * 0.94;
          if (
            prevIsSmallCaption &&
            isSameTypeSize(prevObj.fontSize, lineObj.fontSize) &&
            prevAdded.length < 95 &&
            (!/[.!?]$/.test(prevAdded) || /(yılında|günlerinde|sırasında|birlikte|hatırası|önünde|kongresi|cephesi)/i.test(prevAdded))
          ) {
            filteredLineObjs.pop();
          }
        }
        skipCaptionContinuation = 2;
        captionFontSize = lineObj.fontSize;
        continue;
      }

      rawHeadingLinesOnPage.push(line);
      filteredLineObjs.push(lineObj);
    }

    if (filteredLineObjs.length === 0) continue;

    if (smartPdfClean) {
      const filteredJoined = filteredLineObjs.map(o => o.text).join(' ').trim();
      const totalFilteredLetters = (filteredJoined.match(/[a-zA-ZğüşıöçĞÜŞİÖÇ]/g) || []).length;
      if (totalFilteredLetters <= 4 && !/[a-zA-ZğüşıöçĞÜŞİÖÇ]{3,}/.test(filteredJoined)) {
        continue;
      }
    }

    // Divider page detection (e.g. "PROJE 1 / ÇAĞDAŞ TÜRKİYE PROJESİ" or OCR "Projei / ÇAĞDAŞ TÜRKİYE PROJESİ")
    const isDecorativeLabelLine = (txt) => {
      const t = String(txt || '').trim();
      return /^(?:pro\s*je[i1l!]?|proje[i1l!]?)(?:\s+\d{1,2})?$/i.test(t) ||
        /^(?:bölüm|kısım|cilt|kitap)\s+\d{1,2}$/i.test(t) ||
        /^\d{1,2}$/.test(t);
    };
    const preCleanCheck = filteredLineObjs.map(o => o.text).join(' ').trim();
    const preWordCount = preCleanCheck.split(/\s+/).filter(Boolean).length;
    const hasDecorativeLabel = filteredLineObjs.length <= 6 && isDecorativeLabelLine(filteredLineObjs[0].text);
    const isDividerPage =
      filteredLineObjs.length <= 6 &&
      preWordCount <= 18 &&
      (hasDecorativeLabel || preCleanCheck === trUpper(preCleanCheck));

    if (isDividerPage) {
      const nonLabelText = filteredLineObjs
        .filter(o => !isDecorativeLabelLine(o.text))
        .map(o => o.text.trim())
        .join(' ')
        .trim();
      const nonLabelNorm = normalizeForMatch(nonLabelText);
      const fullDivNorm = normalizeForMatch(preCleanCheck);
      let matchedDivider = false;

      [nonLabelNorm, fullDivNorm].forEach(candNorm => {
        if (candNorm && tocNormMap.has(candNorm)) {
          tocNormMap.get(candNorm).forEach(te => {
            if (te.wordIndex === null && isPageCompatibleWithTocEntry(te, displayPageNum, i)) {
              te.wordIndex = runningWordCount;
              if (!te.page) te.page = displayPageNum;
              matchedDivider = true;
            }
          });
        }
      });

      // Fallback for divider pages with extra parenthetical subtitle (e.g. PROJE 6) or broken lines:
      if (!matchedDivider) {
        const compatibleGroup = tocEntries.find(te =>
          te.isGroupHeader &&
          te.wordIndex === null &&
          isPageCompatibleWithTocEntry(te, displayPageNum, i) &&
          (
            (nonLabelNorm && normalizeForMatch(te.title).includes(nonLabelNorm)) ||
            (nonLabelNorm && nonLabelNorm.includes(normalizeForMatch(te.title.split('·')[1] || te.title))) ||
            hasDecorativeLabel
          )
        );
        if (compatibleGroup) {
          compatibleGroup.wordIndex = runningWordCount;
          if (!compatibleGroup.page) compatibleGroup.page = displayPageNum;
          matchedDivider = true;
        }
      }

      if (matchedDivider || hasDecorativeLabel) {
        continue;
      }
    }

    const keptBodyLines = [];
    const pendingHeadingMatches = [];
    let lPtr = 0;

    while (lPtr < filteredLineObjs.length) {
      const curLineObj = filteredLineObjs[lPtr];
      const curTrim = curLineObj.text.trim();
      if (
        smartPdfClean &&
        tocEntries.length === 0 &&
        i <= 15 &&
        filteredLineObjs.length >= 3
      ) {
        const isExplicitKeywordHeading =
          lPtr <= 4 &&
          curLineObj.fontSize >= effectiveBodyFs * 1.25 &&
          /^(?:başlangıç|önsöz|ön söz|sunuş|giriş|prolog|prologue)$/i.test(trLower(curTrim));
        const isOpeningSectionHeading =
          lPtr === 0 &&
          i >= 5 &&
          i <= 12 &&
          totalPages >= 15 &&
          curTrim.length >= 3 &&
          curTrim.length <= 45 &&
          !/[.!?…]$/.test(curTrim) &&
          (curLineObj.fontSize >= effectiveBodyFs * 1.15 ||
            /üzerine$/i.test(trLower(curTrim)) ||
            (/^[A-ZĞÜŞİÖÇ"“]/.test(curTrim) && curTrim.split(/\s+/).length <= 4));

        if (isExplicitKeywordHeading || isOpeningSectionHeading) {
          const dupTitle = autoNoTocChapters.some(ch => trLower(ch.title) === trLower(curTrim));
          if (!dupTitle) {
            const newAutoChap = {
              title: curTrim,
              group: '',
              page: displayPageNum,
              wordIndex: null
            };
            if (!detectedOpeningHeading) detectedOpeningHeading = newAutoChap;
            autoNoTocChapters.push(newAutoChap);
            pendingHeadingMatches.push({ entry: newAutoChap, lineOffset: keptBodyLines.length });
            lPtr++;
            continue;
          }
        }
      }
      if (
        smartPdfClean &&
        tocEntries.length === 0 &&
        !detectedBackNotesChapter &&
        endnoteStartPages.has(i) &&
        lPtr === 0
      ) {
        detectedBackNotesChapter = true;
        const closingEntry = {
          title: 'Kapanış · Notlar',
          group: '',
          page: displayPageNum,
          wordIndex: null
        };
        autoNoTocChapters.push(closingEntry);
        pendingHeadingMatches.push({ entry: closingEntry, lineOffset: keptBodyLines.length });
      }
      if (isDecorativeLabelLine(curTrim)) {
        const lblMatch = curTrim.match(/^(?:pro\s*je|proje)\s*(\d+)$/i);
        const compatibleGrp = tocEntries.find(te =>
          te.isGroupHeader &&
          te.wordIndex === null &&
          isPageCompatibleWithTocEntry(te, displayPageNum, i) &&
          (!lblMatch || normalizeForMatch(te.title).startsWith(`proje ${lblMatch[1]}`))
        );
        if (compatibleGrp) {
          pendingHeadingMatches.push({ entry: compatibleGrp, lineOffset: keptBodyLines.length });
        }
        lPtr++;
        continue;
      }
      const norm1 = normalizeForMatch(curTrim);
      const norm2 = (lPtr + 1 < filteredLineObjs.length)
        ? normalizeForMatch(curTrim + ' ' + filteredLineObjs[lPtr + 1].text.trim())
        : '';

      const isNumberedListProse = /^\d+\.\s+/.test(curTrim);

      if (!isNumberedListProse && norm2 && tocNormMap.has(norm2)) {
        const matchedList = tocNormMap.get(norm2);
        const targetEntry = matchedList.find(e => e.wordIndex === null && isPageCompatibleWithTocEntry(e, displayPageNum, i));
        if (targetEntry) {
          pendingHeadingMatches.push({ entry: targetEntry, lineOffset: keptBodyLines.length });
          lPtr += 2;
          continue;
        }
      }

      if (!isNumberedListProse && norm1 && tocNormMap.has(norm1)) {
        const matchedList = tocNormMap.get(norm1);
        const targetEntry = matchedList.find(e => e.wordIndex === null && isPageCompatibleWithTocEntry(e, displayPageNum, i));
        if (targetEntry) {
          pendingHeadingMatches.push({ entry: targetEntry, lineOffset: keptBodyLines.length });
          lPtr++;
          continue;
        }
        // Only strip repeated running heading lines if they are actually near that heading's page
        const anyNearPage = matchedList.some(e => isPageCompatibleWithTocEntry(e, displayPageNum, i));
        if (anyNearPage && curTrim.length < 90) {
          lPtr++;
          continue;
        }
      }

      keptBodyLines.push(curTrim);
      lPtr++;
    }

    if (keptBodyLines.length === 0) {
      pendingHeadingMatches.forEach(({ entry }) => {
        if (entry.wordIndex === null) {
          entry.wordIndex = runningWordCount;
          if (!entry.page) entry.page = displayPageNum;
        }
      });
      continue;
    }

    const cleanPageChunk = (rawChunk, doRepair = true) => {
      const base = rawChunk
        .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])-[\r\n\s]+([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1$2')
        .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])-\s+\d{1,4}\s+([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1$2')
        .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9.,;!?])\*{1,3}(?=\s|$)/g, '$1')
        .replace(/\s{2,}/g, ' ')
        .trim();
      return doRepair ? repairBrokenTokens(base, bodyRepairOpts) : base;
    };

    const joinedBodyCheck = keptBodyLines.join(' ').trim();
    const cleanedPage = cleanPageChunk(joinedBodyCheck, false);

    if (!cleanedPage) {
      pendingHeadingMatches.forEach(({ entry }) => {
        if (entry.wordIndex === null) {
          entry.wordIndex = runningWordCount;
          if (!entry.page) entry.page = displayPageNum;
        }
      });
      continue;
    }

    let pageTokens = tokenizeText(cleanedPage, 500000, bodyRepairOpts);
    if (pageTokens.length === 0) {
      pendingHeadingMatches.forEach(({ entry }) => {
        if (entry.wordIndex === null) {
          entry.wordIndex = runningWordCount;
          if (!entry.page) entry.page = displayPageNum;
        }
      });
      continue;
    }

    // Cross-page hyphen join directly on allFinalWords so indices NEVER drift
    if (allFinalWords.length > 0 && allFinalWords[allFinalWords.length - 1].endsWith('-')) {
      const prevHyphenWord = allFinalWords[allFinalWords.length - 1];
      if (/^[a-zA-ZğüşıöçĞÜŞİÖÇ]+-$/.test(prevHyphenWord)) {
        if (/^\d{1,4}$/.test(pageTokens[0]) && pageTokens.length > 1) {
          pageTokens.shift();
        }
        if (pageTokens.length > 0 && /^[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(pageTokens[0])) {
          allFinalWords[allFinalWords.length - 1] = prevHyphenWord.slice(0, -1) + pageTokens.shift();
        }
      }
    }

    const startWordIdx = allFinalWords.length;
    pageBreakIndices.push({ wordIndex: startWordIdx, pageNumber: displayPageNum });
    if (printedPageNum && !printedPageToWordIdx.has(printedPageNum)) {
      printedPageToWordIdx.set(printedPageNum, startWordIdx);
    }
    if (!pdfPageToWordIdx.has(i)) {
      pdfPageToWordIdx.set(i, startWordIdx);
    }

    // Resolve exact wordIndex for any TOC headings matched on this page
    pendingHeadingMatches.forEach(({ entry, lineOffset }) => {
      if (entry.wordIndex !== null) return;
      if (lineOffset === 0) {
        entry.wordIndex = startWordIdx;
      } else {
        const prefixClean = cleanPageChunk(keptBodyLines.slice(0, lineOffset).join(' '));
        const prefixWords = prefixClean ? tokenizeText(prefixClean, 500000, bodyRepairOpts).length : 0;
        entry.wordIndex = startWordIdx + prefixWords;
      }
      if (!entry.page) entry.page = displayPageNum;
    });

    for (let pt = 0; pt < pageTokens.length; pt++) {
      allFinalWords.push(pageTokens[pt]);
    }
    if (pageTokens.length >= 25) {
      seenFirstProsePage = true;
    }

    const endWordIdx = allFinalWords.length;
    runningWordCount = endWordIdx;

    pageRecords.push({
      pdfPageNum: i,
      printedPageNum,
      displayPageNum,
      startWordIdx,
      endWordIdx,
      lines: rawHeadingLinesOnPage
    });
  }

  const finalText = allFinalWords.join(' ');

  // PASS 3: Resolve TOC Chapter Word Indices strictly from tocEntries
  const offsets = pageRecords
    .filter(r => r.printedPageNum !== null && Math.abs(r.pdfPageNum - r.printedPageNum) < 35)
    .map(r => r.pdfPageNum - r.printedPageNum);
  offsets.sort((a, b) => a - b);
  const medianPageOffset = offsets.length > 0 ? offsets[Math.floor(offsets.length / 2)] : 0;

  const resolvedChapters = [];

  if (tocEntries.length > 0 && allFinalWords.length > 0) {
    for (let eIdx = 0; eIdx < tocEntries.length; eIdx++) {
      const entry = tocEntries[eIdx];
      const cleanEntryTitle = cleanTocTitleText(entry.title, repairOpts);
      const cleanEntryGroup = entry.group ? cleanTocTitleText(entry.group, repairOpts) : '';
      if (!cleanEntryTitle) continue;

      if (entry.isGroupHeader) {
        const nextEntry = eIdx + 1 < tocEntries.length ? tocEntries[eIdx + 1] : null;
        const hasNoSubEntries = !nextEntry || nextEntry.isGroupHeader;
        const prevPage = eIdx > 0 ? (tocEntries[eIdx - 1].page || 1) : 1;
        const nextPage = nextEntry && nextEntry.page ? nextEntry.page : 9999;
        const groupBaseNorm = normalizeForMatch(cleanEntryTitle.split('·')[0]);
        const groupSubNorm = cleanEntryTitle.includes('·') ? normalizeForMatch(cleanEntryTitle.split('·')[1]) : groupBaseNorm;

        let matchedPageRec = null;
        let matchedExplicit = false;
        if (entry.wordIndex !== null) {
          matchedPageRec = { displayPageNum: entry.page || prevPage, startWordIdx: entry.wordIndex };
          matchedExplicit = true;
        } else {
          matchedPageRec = pageRecords.find(r =>
            r.displayPageNum >= prevPage &&
            r.displayPageNum <= nextPage &&
            r.lines.length > 0 &&
            (normalizeForMatch(r.lines[0]) === groupBaseNorm ||
              normalizeForMatch(r.lines.slice(0, 3).join(' ')).includes(groupSubNorm))
          );
          if (matchedPageRec) matchedExplicit = true;
        }

        // Drop unresolved back-matter group headers (e.g. INDEX) instead of falling back to wordIndex 0
        if (!matchedPageRec && eIdx > 0 && (resolvedChapters.length > 0 || prevPage > 5)) {
          continue;
        }

        if (hasNoSubEntries || (matchedPageRec && matchedPageRec.displayPageNum < nextPage)) {
          let wIdx = matchedPageRec ? matchedPageRec.startWordIdx : (entry.wordIndex || 0);
          wIdx = Math.max(0, Math.min(allFinalWords.length - 1, wIdx));
          wIdx = snapChapterWordIndexToSentence(allFinalWords, wIdx, matchedExplicit ? 3 : 30);
          const pNum = matchedPageRec ? matchedPageRec.displayPageNum : (entry.page || prevPage);
          resolvedChapters.push({
            title: cleanEntryTitle,
            group: hasNoSubEntries ? '' : cleanEntryTitle,
            page: pNum,
            wordIndex: wIdx,
            _tocOrder: eIdx
          });
        }
        continue;
      }

      let bestWordIdx = entry.wordIndex;
      let matchedHeadingExplicitly = entry.wordIndex !== null;
      const normEntryTitle = normalizeForMatch(cleanEntryTitle);
      const titleTokens = normEntryTitle.split(' ').filter(w => w.length > 1);

      // Search strictly within ±6 pages of expectedPdfPage (NEVER scan the entire book!)
      if (bestWordIdx === null && titleTokens.length > 0) {
        const expectedPdfPage = entry.pdfPage || ((entry.page || 1) + medianPageOffset);
        const candidatePages = pageRecords.filter(r =>
          (entry.pdfPage && Math.abs(r.pdfPageNum - entry.pdfPage) <= 6) ||
          (entry.page && r.printedPageNum === entry.page) ||
          Math.abs(r.pdfPageNum - expectedPdfPage) <= 6 ||
          (entry.page && Math.abs(r.displayPageNum - entry.page) <= 6)
        );

        for (let c = 0; c < candidatePages.length; c++) {
          const pr = candidatePages[c];
          const rawTopNorm = normalizeForMatch(pr.lines.slice(0, 4).join(' '));
          if (titleTokens.length === 1) {
            const topTokens = rawTopNorm.split(' ').filter(Boolean);
            if (topTokens.includes(titleTokens[0])) {
              bestWordIdx = pr.startWordIdx;
              matchedHeadingExplicitly = true;
              break;
            }
          } else if (rawTopNorm.includes(normEntryTitle)) {
            bestWordIdx = pr.startWordIdx;
            matchedHeadingExplicitly = true;
            break;
          }

          const sliceWords = allFinalWords.slice(pr.startWordIdx, Math.min(allFinalWords.length, pr.endWordIdx + 15));
          const normSlice = sliceWords.map(w => normalizeForMatch(w));

          for (let s = 0; s <= normSlice.length - titleTokens.length; s++) {
            let match = true;
            if (titleTokens.length === 1) {
              // Exact token match required for 1-word titles (e.g. INDEX, Giriş, Sonuç), only at page or sentence start
              const atBoundary = (pr.startWordIdx + s === 0) || s === 0 || isPdfSentenceEndToken(allFinalWords[pr.startWordIdx + s - 1]);
              if (!atBoundary || normSlice[s] !== titleTokens[0]) {
                match = false;
              }
            } else {
              for (let t = 0; t < titleTokens.length; t++) {
                const tok = normSlice[s + t];
                const want = titleTokens[t];
                if (tok !== want && !(want.length >= 4 && tok.startsWith(want))) {
                  match = false;
                  break;
                }
              }
            }
            if (match) {
              const afterHeadingIdx = pr.startWordIdx + s + titleTokens.length;
              bestWordIdx = afterHeadingIdx < allFinalWords.length ? afterHeadingIdx : pr.startWordIdx + s;
              matchedHeadingExplicitly = true;
              break;
            }
          }
          if (bestWordIdx !== null) break;
        }
      }

      if (bestWordIdx === null && entry.pdfPage && pdfPageToWordIdx.has(entry.pdfPage)) {
        bestWordIdx = pdfPageToWordIdx.get(entry.pdfPage);
        matchedHeadingExplicitly = false;
      }

      if (bestWordIdx === null && entry.page && printedPageToWordIdx.has(entry.page)) {
        bestWordIdx = printedPageToWordIdx.get(entry.page);
        matchedHeadingExplicitly = false;
      }

      if (bestWordIdx === null && pageRecords.length > 0) {
        const targetPage = entry.page || 1;
        const lastAvailablePage = pageRecords[pageRecords.length - 1].displayPageNum || 1;
        // Drop entries pointing past the available pages instead of clamping them onto the last page
        if (eIdx > 0 && targetPage > lastAvailablePage + 3) {
          continue;
        }
        const closest = pageRecords.find(r => r.displayPageNum >= targetPage) || pageRecords[pageRecords.length - 1];
        bestWordIdx = closest ? closest.startWordIdx : 0;
        matchedHeadingExplicitly = false;
      }

      if (bestWordIdx === null) {
        if (eIdx > 0 && resolvedChapters.length > 0) continue;
        bestWordIdx = 0;
      }

      let finalWordIdx = Math.max(0, Math.min(allFinalWords.length - 1, bestWordIdx));
      if (!matchedHeadingExplicitly) {
        finalWordIdx = snapChapterWordIndexToSentence(allFinalWords, finalWordIdx, 30);
      } else if (finalWordIdx > 0) {
        finalWordIdx = snapChapterWordIndexToSentence(allFinalWords, finalWordIdx, 3);
      }

      resolvedChapters.push({
        title: cleanEntryTitle,
        group: cleanEntryGroup,
        page: entry.page || 1,
        wordIndex: finalWordIdx,
        _tocOrder: eIdx
      });
    }
  }

  // Drop unresolved wordIndex === 0 back-matter entries (e.g. INDEX near end of TOC)
  const filteredChapters = resolvedChapters.filter((ch, idx) => {
    if (idx > 0 && ch.wordIndex === 0 && (ch.page > 5 || idx >= Math.floor(resolvedChapters.length / 2))) {
      const hasEarlierNonZero = resolvedChapters.slice(0, idx).some(prev => prev.wordIndex > 0);
      if (hasEarlierNonZero) return false;
    }
    return true;
  });

  // Sort resolvedChapters monotonically by wordIndex (preserving TOC order on ties)
  filteredChapters.sort((a, b) => (a.wordIndex - b.wordIndex) || (a._tocOrder - b._tocOrder));
  const finalChapters = filteredChapters.map(({ _tocOrder, ...rest }) => rest);

  if (finalChapters.length === 0 && autoNoTocChapters.length > 0) {
    autoNoTocChapters
      .filter(ch => ch.wordIndex !== null)
      .forEach(ch => finalChapters.push(ch));
  }

  return {
    finalText,
    words: allFinalWords,
    pageCount: totalPages,
    pageBreakIndices,
    chapters: finalChapters
  };
}

async function extractNativePdfOutline(pdf) {
  const outlineEntries = [];
  try {
    const outline = await pdf.getOutline();
    if (!outline || !Array.isArray(outline) || outline.length === 0) return [];

    async function traverseOutlineItems(items, groupName = '') {
      for (const item of items) {
        const cleanT = cleanTocTitleText(item.title || '');
        let pdfPage = null;
        try {
          let dest = item.dest;
          if (typeof dest === 'string') {
            dest = await pdf.getDestination(dest);
          }
          if (Array.isArray(dest) && dest[0]) {
            const pageIdx = await pdf.getPageIndex(dest[0]);
            pdfPage = pageIdx + 1;
          }
        } catch (e) {}

        if (cleanT.length >= 2) {
          outlineEntries.push({
            title: cleanT,
            group: groupName,
            pdfPage,
            page: pdfPage || 1
          });
          if (item.items && item.items.length > 0) {
            await traverseOutlineItems(item.items, cleanT);
          }
        }
      }
    }
    await traverseOutlineItems(outline, '');
  } catch (e) {}
  return outlineEntries;
}

async function assemblePdfDocumentOffMainThread(rawPages, outlineEntries, options) {
  const canUseModuleWorker =
    typeof Worker === 'function' &&
    typeof location !== 'undefined' &&
    (location.protocol === 'http:' || location.protocol === 'https:');

  if (!canUseModuleWorker) {
    return assemblePdfDocumentFromRawPages(rawPages, outlineEntries, options);
  }

  return new Promise((resolve) => {
    let worker = null;
    const fallbackSync = () => {
      if (worker) {
        try { worker.terminate(); } catch (e) {}
        worker = null;
      }
      resolve(assemblePdfDocumentFromRawPages(rawPages, outlineEntries, options));
    };

    try {
      worker = new Worker('./src/workers/pdf-clean-worker.js', { type: 'module' });
      worker.onmessage = (event) => {
        const data = event.data;
        if (worker) {
          try { worker.terminate(); } catch (e) {}
          worker = null;
        }
        if (data && data.ok && data.result) {
          resolve(data.result);
        } else {
          resolve(assemblePdfDocumentFromRawPages(rawPages, outlineEntries, options));
        }
      };
      worker.onerror = () => fallbackSync();
      worker.postMessage({ rawPages, outlineEntries, options });
    } catch (e) {
      fallbackSync();
    }
  });
}

export async function parsePdfArrayBuffer(arrayBuffer, options = {}, onProgress = null) {
  if (typeof pdfjsLib === 'undefined') {
    throw new Error('PDF motoru henüz hazır değil.');
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';

  let pdf;
  try {
    pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  } catch (loadErr) {
    if (loadErr && (loadErr.name === 'PasswordException' || loadErr.message?.includes('password'))) {
      throw new Error('Bu PDF parola korumalıdır. Lütfen parolasız halini yükleyin.');
    }
    throw loadErr;
  }

  const numPages = pdf.numPages;
  if (numPages === 0) throw new Error('PDF sayfası bulunamadı.');

  const nativeOutline = await extractNativePdfOutline(pdf);
  const rawPages = [];

  for (let i = 1; i <= numPages; i++) {
    if (onProgress && (i % 5 === 0 || i === numPages)) {
      onProgress(i, numPages);
    }
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();

    const structured = extractStructuredLinesFromPage(content);
    rawPages.push({
      pdfPageNum: i,
      pageHasImages: false,
      ...structured
    });
  }

  const result = await assemblePdfDocumentOffMainThread(rawPages, nativeOutline, {
    smartPdfClean: options.smartPdfClean !== false,
    totalPages: numPages
  });

  if (result.words.length < 3) {
    throw new Error('Bu PDF seçilebilir metin içermiyor (taranmış görsel olabilir).');
  }

  return result;
}

export async function parseDocxArrayBuffer(arrayBuffer) {
  if (typeof JSZip === 'undefined') throw new Error('DOCX motoru yüklenemedi.');
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) throw new Error('Geçerli bir Word (.docx) belgesi bulunamadı.');

  const xmlStr = await docXmlFile.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
  const paragraphs = Array.from(xmlDoc.getElementsByTagName('w:p'));

  const rawParagraphTexts = paragraphs
    .map(p => Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent || '').join('').trim())
    .filter(Boolean);
  const docText = rawParagraphTexts.join(' ');
  const repairOpts = { isEnglish: isEnglishDocument(docText), hasSplitWords: hasSplitWords(docText) };

  const rawLines = rawParagraphTexts
    .map(t => repairBrokenTokens(t, repairOpts))
    .filter(Boolean);

  const joinedRaw = rawLines.join('\n');
  const extracted = extractChaptersFromPlainText(joinedRaw, repairOpts);
  const finalContent = extracted.cleanedText || repairBrokenTokens(rawLines.join(' '), repairOpts);
  const words = tokenizeText(finalContent, 500000, repairOpts);
  if (words.length === 0) throw new Error('Belgede okunabilir metin bulunamadı.');

  return {
    finalText: finalContent,
    words,
    chapters: extracted.chapters || []
  };
}

export async function parseEpubArrayBuffer(arrayBuffer, fallbackFileName = 'Kitap') {
  if (typeof JSZip === 'undefined') throw new Error('EPUB motoru yüklenemedi.');
  const zip = await JSZip.loadAsync(arrayBuffer);
  const parser = new DOMParser();

  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) throw new Error('Geçersiz EPUB dosyası (container.xml bulunamadı).');
  const containerXml = parser.parseFromString(await containerFile.async('string'), 'application/xml');
  const rootfileElem = containerXml.querySelector('rootfile');
  const opfPath = rootfileElem ? rootfileElem.getAttribute('full-path') : '';
  if (!opfPath || !zip.file(opfPath)) throw new Error('EPUB paket dosyası (.opf) bulunamadı.');

  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const opfXml = parser.parseFromString(await zip.file(opfPath).async('string'), 'application/xml');

  const manifestMap = new Map();
  let ncxHref = null;
  let navHref = null;
  Array.from(opfXml.querySelectorAll('manifest > item')).forEach(item => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') || '';
    const props = item.getAttribute('properties') || '';
    if (id && href) {
      manifestMap.set(id, href);
      if (mediaType.includes('ncx') || href.endsWith('.ncx')) ncxHref = href;
      if (props.includes('nav')) navHref = href;
    }
  });

  const epubTocMap = new Map();
  if (ncxHref && zip.file(opfDir + ncxHref)) {
    const ncxXml = parser.parseFromString(await zip.file(opfDir + ncxHref).async('string'), 'application/xml');
    Array.from(ncxXml.querySelectorAll('navPoint')).forEach(np => {
      const label = cleanTocTitleText(np.querySelector('navLabel > text')?.textContent || '');
      const src = (np.querySelector('content')?.getAttribute('src') || '').split('#')[0];
      if (label && src && !epubTocMap.has(src)) {
        epubTocMap.set(src, label);
      }
    });
  } else if (navHref && zip.file(opfDir + navHref)) {
    const navDoc = parser.parseFromString(await zip.file(opfDir + navHref).async('string'), 'text/html');
    Array.from(navDoc.querySelectorAll('nav a')).forEach(a => {
      const label = cleanTocTitleText(a.textContent || '');
      const src = (a.getAttribute('href') || '').split('#')[0];
      if (label && src && !epubTocMap.has(src)) {
        epubTocMap.set(src, label);
      }
    });
  }

  const spineItemrefs = Array.from(opfXml.querySelectorAll('spine > itemref'));
  const allWords = [];
  const chapters = [];
  const pageBreakIndices = [];
  let sectionNum = 0;

  for (const itemref of spineItemrefs) {
    const idref = itemref.getAttribute('idref');
    const relHref = manifestMap.get(idref);
    if (!relHref) continue;
    const fullPath = opfDir + relHref;
    const htmlFile = zip.file(fullPath) || zip.file(decodeURIComponent(fullPath));
    if (!htmlFile) continue;

    const rawHtml = await htmlFile.async('string');
    const doc = parser.parseFromString(rawHtml, 'text/html');
    Array.from(doc.querySelectorAll('script, style, sup, figcaption')).forEach(el => el.remove());

    const rawSectionText = (doc.body ? doc.body.textContent : '') || '';
    const secRepairOpts = { isEnglish: isEnglishDocument(rawSectionText) };
    const bodyText = repairBrokenTokens(rawSectionText, secRepairOpts);
    const secWords = tokenizeText(bodyText, 500000, secRepairOpts);
    if (secWords.length < 3) continue;

    sectionNum++;
    const startWordIdx = allWords.length;
    pageBreakIndices.push({ wordIndex: startWordIdx, pageNumber: sectionNum });

    const matchedTocTitle = epubTocMap.get(relHref) || epubTocMap.get(decodeURIComponent(relHref));
    if (matchedTocTitle) {
      chapters.push({
        title: matchedTocTitle,
        group: '',
        page: sectionNum,
        wordIndex: startWordIdx
      });
    }

    allWords.push(...secWords);
  }

  if (allWords.length === 0) throw new Error('EPUB içinde okunabilir metin bulunamadı.');
  const dcTitle = opfXml.querySelector('metadata title, dc\\:title')?.textContent;

  return {
    title: dcTitle ? normalizeTurkishChars(dcTitle.trim()) : fallbackFileName.replace(/\.[^/.]+$/, ''),
    finalText: allWords.join(' '),
    words: allWords,
    pageCount: Math.max(1, sectionNum),
    pageBreakIndices,
    chapters
  };
}

export function parseTxtString(rawText) {
  if (isBinaryContent(rawText)) {
    throw new Error('Geçersiz dosya (ikili/bozuk dosya algılandı).');
  }
  const repairOpts = { isEnglish: isEnglishDocument(rawText) };
  const normalized = repairBrokenTokens(
    rawText
      .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])-\s+\d{1,4}\s+([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1$2')
      .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9.,;!?])\*{1,3}(?=\s|$)/g, '$1'),
    repairOpts
  );
  const extracted = extractChaptersFromPlainText(normalized, repairOpts);
  const finalContent = extracted.cleanedText || normalized;
  const words = tokenizeText(finalContent, 500000, repairOpts);
  return {
    finalText: finalContent,
    words,
    chapters: extracted.chapters || []
  };
}
