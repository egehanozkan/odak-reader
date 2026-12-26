/**
 * Strict, zero-hallucination Table of Contents (TOC) & Preface detector.
 * Guarantees that poems, articles, timelines/years, ellipses, and numeric tables
 * NEVER get mistaken for a Table of Contents.
 */

import {
  trLower,
  cleanTocTitleText,
  normalizeForMatch,
  repairBrokenTokens,
  isEnglishDocument
} from './turkish-text.js';

// \b only knows ASCII letters, so it finds no end after the "ş" of "Sunuş" and "Giriş"
export function isPrefaceLine(text) {
  if (!text) return false;
  const norm = trLower(String(text).trim());
  return /^(?:önsöz|ön söz|sunuş|takdim|preface|foreword)(?![\p{L}\p{N}_])/u.test(norm);
}

export function isIntroOrChapterHeadingLine(text) {
  if (!text) return false;
  const norm = trLower(String(text).trim());
  return /^(?:önsöz|ön söz|sunuş|takdim|giriş|bölüm\s*\d+|kısım\s*\d+|proje\s*\d+|chapter\s*\d+|preface|foreword|introduction)(?![\p{L}\p{N}_])/u.test(norm);
}

export function isLikelyYearNotPage(num, totalPages = 1000) {
  if (!Number.isFinite(num)) return true;
  if (num >= 1800 && num <= 2099 && totalPages < 1500 && num > totalPages + 25) {
    return true;
  }
  return false;
}

export function computeMonotonicRatio(pageNums) {
  if (!pageNums || pageNums.length <= 1) return 1;
  let nonDecreasing = 0;
  for (let i = 1; i < pageNums.length; i++) {
    if (pageNums[i] >= pageNums[i - 1]) {
      nonDecreasing++;
    }
  }
  return nonDecreasing / (pageNums.length - 1);
}

function computeStdDev(nums) {
  if (!nums || nums.length <= 1) return 0;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / nums.length;
  return Math.sqrt(variance);
}

export function parseTocLineEntry(lineObj, totalPages = 1000, allowTrailingWithoutLeader = true) {
  if (!lineObj || !lineObj.text) return null;
  let trimmed = String(lineObj.text).trim();
  trimmed = trimmed.replace(/(\d)\s+(\d)\s+(\d)\s*$/, '$1$2$3').replace(/(\d)\s+(\d)\s*$/, '$1$2');
  const maxAllowedPage = Math.max((totalPages || 100) + 35, 60);

  // 1. Dotted/leader line ending with a mandatory integer page number
  const dotMatch = trimmed.match(/^(.+?)\s*(?:[.\u2026\u00b7•_-]\s*){2,}([1-9]\d{0,3})\s*$/);
  if (dotMatch) {
    const title = cleanTocTitleText(dotMatch[1]);
    const page = parseInt(dotMatch[2], 10);
    if (title.length >= 2 && page > 0 && page <= maxAllowedPage && !isLikelyYearNotPage(page, totalPages)) {
      return { title, page, kind: 'dotted' };
    }
  }

  // 1b. Slash or pipe separated TOC line (e.g. "Önsöz / 9", "Kuzey’in Ormanlarında / 13")
  const slashMatch = trimmed.match(/^(.{2,}?)\s*[\/|]\s*([1-9]\d{0,3})\s*$/);
  if (slashMatch) {
    const rawLeft = slashMatch[1].trim();
    const title = cleanTocTitleText(rawLeft);
    const page = parseInt(slashMatch[2], 10);
    if (
      !/^\d+$/.test(rawLeft) &&
      title.length >= 2 &&
      page > 0 &&
      page <= maxAllowedPage &&
      !isLikelyYearNotPage(page, totalPages)
    ) {
      return { title, page, kind: 'slash' };
    }
  }

  // 2. Geometric right-aligned integer page number captured from PDF X-coordinates
  if (lineObj.rightNumber && lineObj.leftTitle) {
    const cleanedTitle = cleanTocTitleText(lineObj.leftTitle);
    const page = lineObj.rightNumber;
    if (cleanedTitle.length >= 2 && page > 0 && page <= maxAllowedPage && !isLikelyYearNotPage(page, totalPages)) {
      return { title: cleanedTitle, page, kind: 'geometric', rightX: lineObj.rightNumberX };
    }
  }

  // 3. On a confirmed TOC page: trailing whitespace + integer page number
  if (allowTrailingWithoutLeader) {
    const trailingMatch = trimmed.match(/^(.{3,}?)\s+(?:sayfa\s*|s\.\s*)?([1-9]\d{0,3})$/i);
    if (trailingMatch) {
      const rawCandidate = trailingMatch[1].trim();
      const compactCandidate = trLower(rawCandidate).replace(/\s+/g, '');
      const candidatePage = parseInt(trailingMatch[2], 10);
      const isSectionLabel = /^(?:başlık|proje|bölüm|kısım|cilt|kitap|madde|yıl|tarih|ek|ünite|part|chapter|section|unit|book|volume)$/.test(compactCandidate);
      if (
        !isSectionLabel &&
        candidatePage > 0 &&
        candidatePage <= maxAllowedPage &&
        !isLikelyYearNotPage(candidatePage, totalPages)
      ) {
        const candidateTitle = cleanTocTitleText(rawCandidate);
        if (candidateTitle.length >= 2) {
          return { title: candidateTitle, page: candidatePage, kind: 'trailing' };
        }
      }
    }
  }

  return null;
}

export function isTocPage(lines, pageNum, totalPages = 1000, tocBlockEnded = false) {
  const maxTocSearchPage = Math.min(35, Math.max(15, Math.ceil((totalPages || 100) * 0.30)));
  if (tocBlockEnded || pageNum > maxTocSearchPage || !lines || lines.length === 0) return false;

  const meaningfulLines = lines.filter(l => l && l.text && !/^\d{1,4}$/.test(l.text.trim()));
  if (meaningfulLines.length === 0) return false;

  let hasExplicitTocTitle = false;
  let dottedCount = 0;
  let geometricRightCount = 0;
  const parsedEntries = [];
  const rightXs = [];
  const lineLengths = [];

  meaningfulLines.forEach(l => {
    const raw = l.text.trim();
    const norm = trLower(raw);
    if (/^(?:içindekiler|fihrist|contents|table of contents)$/.test(norm)) {
      hasExplicitTocTitle = true;
      return;
    }
    // Dot leaders fill the line up to the page number, only the words tell prose from an entry
    lineLengths.push(raw.replace(/(?:[.\u2026\u00b7•_-]\s*){3,}/g, ' ').length);
    const parsed = parseTocLineEntry(l, totalPages, false);
    if (parsed) {
      parsedEntries.push(parsed);
      if (parsed.kind === 'dotted' || parsed.kind === 'slash') dottedCount++;
      if (parsed.kind === 'geometric') {
        geometricRightCount++;
        if (typeof parsed.rightX === 'number') rightXs.push(parsed.rightX);
      }
    }
  });

  if (parsedEntries.length === 0) return false;

  // Reject prose paragraphs disguised with trailing numbers or ellipses
  lineLengths.sort((a, b) => a - b);
  const medianLineLen = lineLengths.length > 0 ? lineLengths[Math.floor(lineLengths.length / 2)] : 0;
  if (medianLineLen > 105) return false;

  const pageNums = parsedEntries.map(e => e.page);
  const monotonicRatio = computeMonotonicRatio(pageNums);
  const entryRatio = parsedEntries.length / Math.max(1, meaningfulLines.length);
  const rightXStdDev = rightXs.length >= 2 ? computeStdDev(rightXs) : 0;

  // Strict acceptance rules
  if (hasExplicitTocTitle) {
    const minNeeded = meaningfulLines.length <= 4 ? 1 : 2;
    return parsedEntries.length >= minNeeded && monotonicRatio >= 0.65;
  }

  if (
    parsedEntries.length >= 4 &&
    entryRatio >= 0.35 &&
    monotonicRatio >= 0.75 &&
    medianLineLen <= 95 &&
    (dottedCount >= 3 || (geometricRightCount >= 4 && rightXStdDev <= 20))
  ) {
    return true;
  }

  return false;
}

export function filterNativePdfOutline(outlineEntries, totalPages = 1000) {
  if (!Array.isArray(outlineEntries) || outlineEntries.length === 0) return [];
  const junkRx = /^(?:page|sayfa|slide|slayt|untitled|document|belge|section|sheet|img|image|frame)\s*\d*$/i;

  const valid = outlineEntries.filter(entry => {
    const t = cleanTocTitleText(entry.title || '');
    if (t.length < 2 || /^\d+$/.test(t) || junkRx.test(t)) return false;
    return true;
  });

  if (valid.length === 0) return [];
  if (valid.length / outlineEntries.length < 0.5) return [];

  // Reject outlines where >= 60% of entries point to the exact same page (broken exporter metadata)
  if (valid.length > 3) {
    const pageCounts = new Map();
    valid.forEach(e => {
      const p = e.pdfPage || e.page || 1;
      pageCounts.set(p, (pageCounts.get(p) || 0) + 1);
    });
    const maxSamePage = Math.max(...pageCounts.values());
    if (maxSamePage / valid.length >= 0.6) return [];
  }

  // Ensure pages aren't absurdly out of bounds
  return valid.map(e => ({
    ...e,
    page: Math.min(Math.max(1, e.page || 1), Math.max(1, totalPages || e.page || 1))
  }));
}

export function extractChaptersFromPlainText(rawText, opts = {}) {
  if (!rawText) return { cleanedText: '', chapters: [] };
  const repairOpts = (opts && typeof opts.isEnglish === 'boolean')
    ? opts
    : { isEnglish: isEnglishDocument(rawText) };
  const repaired = repairBrokenTokens(rawText, repairOpts);
  const rawLines = repaired.split(/\r?\n/);

  // Only search the opening lines for an explicit TOC header; never invent headings without one
  let tocHeaderIdx = -1;
  let nonEmptySeen = 0;
  for (let i = 0; i < rawLines.length && nonEmptySeen < 80; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;
    nonEmptySeen++;
    if (/^(?:içindekiler|fihrist|contents|table of contents)$/i.test(trLower(trimmed))) {
      tocHeaderIdx = i;
      break;
    }
  }

  if (tocHeaderIdx === -1) {
    const cleanBody = rawLines.map(l => l.trim()).filter(Boolean).join(' ');
    return { cleanedText: repairBrokenTokens(cleanBody, repairOpts), chapters: [] };
  }

  const tocTitles = [];
  let bodyStartLine = tocHeaderIdx + 1;
  for (let i = tocHeaderIdx + 1; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) {
      if (tocTitles.length > 0) {
        bodyStartLine = i + 1;
        break;
      }
      continue;
    }
    const dotMatch = line.match(/^(.+?)\s*(?:[.\u2026\u00b7•_-]\s*){2,}([1-9]\d{0,3})\s*$/);
    if (dotMatch) {
      const pNum = parseInt(dotMatch[2], 10);
      if (!isLikelyYearNotPage(pNum, 1000)) {
        tocTitles.push({ title: cleanTocTitleText(dotMatch[1], repairOpts), page: pNum });
      }
      bodyStartLine = i + 1;
    } else if (tocTitles.length > 0 && line.length > 75) {
      bodyStartLine = i;
      break;
    }
  }

  if (tocTitles.length === 0) {
    const cleanBody = rawLines.map(l => l.trim()).filter(Boolean).join(' ');
    return { cleanedText: repairBrokenTokens(cleanBody, repairOpts), chapters: [] };
  }

  const tocMap = new Map();
  tocTitles.forEach(tt => {
    const n = normalizeForMatch(tt.title);
    if (n) tocMap.set(n, tt);
  });

  const outputWords = [];
  const chapters = [];
  for (let i = bodyStartLine; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    const norm = normalizeForMatch(line);
    if (norm && tocMap.has(norm)) {
      const matched = tocMap.get(norm);
      chapters.push({
        title: matched.title,
        group: '',
        page: matched.page,
        wordIndex: outputWords.length
      });
      tocMap.delete(norm);
      continue;
    }
    outputWords.push(...line.split(/\s+/).filter(Boolean));
  }

  return { cleanedText: repairBrokenTokens(outputWords.join(' '), repairOpts), chapters };
}
