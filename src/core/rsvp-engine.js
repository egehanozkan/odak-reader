/**
 * Pure RSVP Playback Timing, ORP Calculation, Navigation,
 * Active Reading Timer, and Share Text Engine.
 */

import { trLower, isDecimalOrAbbreviation } from './turkish-text.js';

/**
 * Splits a pre-tokenized content string back into its exact word array
 * without running repairBrokenTokens again (O(n), zero drift).
 */
export function splitPreTokenizedWords(content) {
  if (!content) return [];
  return String(content).trim().split(/\s+/).filter(Boolean);
}

/**
 * Optimal Recognition Point (ORP) calculated strictly over the alphabetic/numeric
 * core of the word so leading/trailing punctuation never skews center focus.
 */
export function calculateOrp(word) {
  if (!word) return { left: '', center: '', right: '' };
  const s = String(word);
  const match = s.match(/^([^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]*)([a-zA-Z0-9ğüşıöçĞÜŞİÖÇ].*?[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]|[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ])([^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]*)$/);

  if (!match) {
    const mid = s.length <= 1 ? 0 : Math.floor((s.length - 1) / 2);
    return {
      left: s.substring(0, mid),
      center: s.charAt(mid),
      right: s.substring(mid + 1)
    };
  }

  const leadingPunct = match[1];
  const core = match[2];
  const coreMid = core.length <= 1 ? 0 : Math.floor((core.length - 1) / 2);
  let orpIndex = leadingPunct.length + coreMid;
  const isAlnum = ch => /[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]/.test(ch);

  if (!isAlnum(s.charAt(orpIndex))) {
    const coreStart = leadingPunct.length;
    const coreEnd = leadingPunct.length + core.length - 1;
    const maxOffset = Math.max(orpIndex - coreStart, coreEnd - orpIndex);
    for (let offset = 1; offset <= maxOffset; offset++) {
      const leftIdx = orpIndex - offset;
      if (leftIdx >= coreStart && isAlnum(s.charAt(leftIdx))) {
        orpIndex = leftIdx;
        break;
      }
      const rightIdx = orpIndex + offset;
      if (rightIdx <= coreEnd && isAlnum(s.charAt(rightIdx))) {
        orpIndex = rightIdx;
        break;
      }
    }
  }

  return {
    left: s.substring(0, orpIndex),
    center: s.charAt(orpIndex),
    right: s.substring(orpIndex + 1)
  };
}

export function findSentenceStartIndex(words, currentIndex, chapters = []) {
  if (!words || words.length === 0 || currentIndex <= 0) return 0;
  const chapBoundaries = new Set((chapters || []).map(c => c.wordIndex));
  let idx = currentIndex - 1;
  const minLookback = Math.max(0, currentIndex - 65);
  while (idx >= minLookback) {
    if (chapBoundaries.has(idx + 1)) {
      return idx + 1;
    }
    const w = words[idx];
    if (/[.!?…][”"’')]*$/.test(w) && !isDecimalOrAbbreviation(w)) {
      return idx + 1;
    }
    if (idx === 0) return 0;
    idx--;
  }
  return minLookback;
}

/**
 * Computes perceptual dwell time in ms for a given word, enforcing:
 * - Warm-up ramp (70% -> 100% over 20 words)
 * - Dynamic word length & quote pacing
 * - Guaranteed minimum pause on sentence endings
 * - Smooth 3-word deceleration curve before chapter transitions or book completion
 */
export function computeWordDelayMs({
  word,
  index,
  totalWords,
  wpm,
  playBurstWordCount = 0,
  chapters = [],
  isQuote = false,
  settings = {}
}) {
  const targetWpm = Math.max(100, wpm || 450);
  const rampUp = settings.rampUp !== false;
  const dynamicLength = settings.dynamicLength !== false;
  const punctuationPause = settings.punctuationPause !== false;

  let effectiveWpm = targetWpm;
  if (rampUp && playBurstWordCount < 20) {
    const rampRatio = 0.70 + 0.30 * (playBurstWordCount / 20);
    effectiveWpm = Math.max(100, Math.round(targetWpm * rampRatio));
  }

  let delay = (60 / effectiveWpm) * 1000;
  const currentWord = word || '';
  const coreLen = currentWord.replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]/g, '').length;

  if (dynamicLength && currentWord) {
    if (coreLen > 10) {
      delay *= 1.25;
    } else if (coreLen > 0 && coreLen <= 3) {
      delay *= 0.90;
    }
    if (isQuote) {
      delay *= 1.12;
    }
  }

  if (currentWord && !isDecimalOrAbbreviation(currentWord)) {
    const cleanTail = currentWord.replace(/[”"’')]+$/, '');
    const lastChar = cleanTail.slice(-1);
    if (['.', '!', '?', ':', '…'].includes(lastChar)) {
      delay = punctuationPause ? Math.max(delay * 2.1, 380) : Math.max(delay * 1.45, 260);
    } else if (punctuationPause && [',', ';', '—', '-'].includes(lastChar)) {
      delay = Math.max(delay * 1.4, 210);
    }
  }

  // Find nearest upcoming chapter boundary strictly after `index` and within book bounds
  const safeTotalWords = Math.max(1, totalWords || 1);
  let nextChapterIdx = undefined;
  for (let i = 0; i < (chapters || []).length; i++) {
    const chapWordIdx = chapters[i] && chapters[i].wordIndex;
    if (typeof chapWordIdx === 'number' && chapWordIdx > index && chapWordIdx < safeTotalWords) {
      if (nextChapterIdx === undefined || chapWordIdx < nextChapterIdx) {
        nextChapterIdx = chapWordIdx;
      }
    }
  }

  const boundaryEndIdx = nextChapterIdx !== undefined ? nextChapterIdx - 1 : safeTotalWords - 1;
  const distToEnd = boundaryEndIdx - index;

  if (distToEnd === 0) {
    delay = Math.max(delay * 3.0, 820);
  } else if (distToEnd === 1) {
    delay = Math.max(delay * 1.55, 300);
  } else if (distToEnd === 2) {
    delay = Math.max(delay * 1.25, 220);
  }

  return Math.round(delay);
}

export function getCurrentPageNumber(wordIndex, book, wordsPerPage = 250) {
  if (!book) return { current: 1, total: 1 };

  if (book.pageBreakIndices && book.pageBreakIndices.length > 0) {
    const firstEntry = book.pageBreakIndices[0];
    if (typeof firstEntry === 'object' && firstEntry !== null) {
      let currentPage = firstEntry.pageNumber || 1;
      for (let i = 0; i < book.pageBreakIndices.length; i++) {
        if (wordIndex >= book.pageBreakIndices[i].wordIndex) {
          currentPage = book.pageBreakIndices[i].pageNumber;
        } else {
          break;
        }
      }
      return { current: currentPage, total: book.pageCount || currentPage };
    } else {
      let currentPage = 1;
      for (let i = 0; i < book.pageBreakIndices.length; i++) {
        if (wordIndex >= book.pageBreakIndices[i]) {
          currentPage = i + 1;
        } else {
          break;
        }
      }
      return { current: currentPage, total: book.pageCount || book.pageBreakIndices.length };
    }
  }

  const totalWords = book.totalWords || 1;
  const totalPages = Math.max(1, Math.ceil(totalWords / wordsPerPage));
  const currentPage = Math.min(totalPages, Math.floor(wordIndex / wordsPerPage) + 1);
  return { current: currentPage, total: totalPages };
}

export function getPrevCurrentNextChapter(wordIndex, book, activeHeadingObj = null) {
  if (!book || !book.chapters || book.chapters.length === 0) {
    return { prev: null, current: null, next: null };
  }
  const chaps = book.chapters
    .map((chap, origIdx) => ({ chap, origIdx }))
    .sort((a, b) => {
      const wa = typeof a.chap.wordIndex === 'number' ? a.chap.wordIndex : 0;
      const wb = typeof b.chap.wordIndex === 'number' ? b.chap.wordIndex : 0;
      if (wa !== wb) return wa - wb;
      return a.origIdx - b.origIdx;
    })
    .map(item => item.chap);

  if (wordIndex < chaps[0].wordIndex) {
    return { prev: null, current: null, next: chaps[0] };
  }

  let currentIdx = 0;

  for (let i = 0; i < chaps.length; i++) {
    if (wordIndex > chaps[i].wordIndex) {
      currentIdx = i;
    } else if (wordIndex === chaps[i].wordIndex) {
      if (activeHeadingObj && activeHeadingObj.title === chaps[i].title) {
        currentIdx = i;
        break;
      }
      if (i === 0 || chaps[i - 1].wordIndex < wordIndex) {
        currentIdx = i;
      }
    } else {
      break;
    }
  }

  const current = chaps[currentIdx] || null;

  let prev = null;
  if (current && wordIndex > current.wordIndex + 10) {
    prev = current;
  } else {
    for (let p = currentIdx - 1; p >= 0; p--) {
      if (!current || chaps[p].wordIndex < current.wordIndex || p === 0) {
        prev = chaps[p];
        break;
      }
    }
  }

  const curLabelLower = trLower((current ? current.title : '') + ' ' + (current && current.group ? current.group : ''));
  const isInOnsoz = curLabelLower.includes('önsöz') || curLabelLower.includes('ön söz') || curLabelLower.includes('preface');

  let next = null;
  for (let n = currentIdx + 1; n < chaps.length; n++) {
    const cand = chaps[n];
    if (cand.wordIndex <= (current ? current.wordIndex : wordIndex)) continue;
    if (isInOnsoz) {
      const candLower = trLower((cand.title || '') + ' ' + (cand.group || ''));
      if (candLower.includes('önsöz') || candLower.includes('ön söz') || candLower.includes('preface')) continue;
    }
    next = cand;
    break;
  }
  if (!next && currentIdx + 1 < chaps.length) {
    next = chaps.slice(currentIdx + 1).find(c => c.wordIndex > wordIndex) || chaps[currentIdx + 1];
  }

  return { prev, current, next };
}

/**
 * Tracks strictly active reading time (only while playback is running).
 */
export function createActiveReadingTimer(nowFn = () => Date.now()) {
  let accumulatedMs = 0;
  let runningSince = null;

  return {
    start() {
      if (runningSince === null) {
        runningSince = nowFn();
      }
    },
    pause() {
      if (runningSince !== null) {
        accumulatedMs += Math.max(0, nowFn() - runningSince);
        runningSince = null;
      }
    },
    reset() {
      accumulatedMs = 0;
      runningSince = null;
    },
    isRunning() {
      return runningSince !== null;
    },
    getElapsedMs() {
      if (runningSince !== null) {
        return accumulatedMs + Math.max(0, nowFn() - runningSince);
      }
      return accumulatedMs;
    }
  };
}

/**
 * Figures for the completion screen. The clock covers the current session only, so when the
 * book was read in several sessions, or only its last words were played again, the time for
 * the whole book is estimated from the reading speed.
 */
export function computeCompletionStats({ totalWords, sessionWords, activeMs, wpm }) {
  const sessionSec = activeMs / 1000;
  const averageWpm = sessionWords >= 10 && sessionSec > 0
    ? Math.max(100, Math.min(1200, Math.round((sessionWords / sessionSec) * 60)))
    : wpm;
  const isReadInThisSession = sessionWords >= totalWords * 0.9;
  const elapsedSec = Math.max(1, Math.round(isReadInThisSession ? sessionSec : (totalWords / averageWpm) * 60));
  const savedSec = Math.max(0, (totalWords / 200) * 60 - elapsedSec);
  return { averageWpm, elapsedSec, savedSec };
}

/**
 * Combinations such as Ctrl+F belong to the browser. While a dialog covers the reader
 * (openDialog: 'toc', 'fulltext', ...) only the keys that close it work.
 */
export function isReaderShortcutAllowed({ code, ctrlKey, metaKey, altKey }, openDialog = '') {
  if (ctrlKey || metaKey || altKey) return false;
  if (!openDialog || code === 'Escape') return true;
  return (openDialog === 'toc' && code === 'KeyT') || (openDialog === 'fulltext' && code === 'KeyF');
}

export function buildShareText(bookTitle, wpm, elapsedSec, inviteUrl = 'https://odak.app/davet') {
  const safeTitle = bookTitle || 'bu metni';
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const durationLabel = mins > 0 ? `${mins} dakikada` : `${secs} saniyede`;
  return `Odak uygulamasıyla "${safeTitle}" metnini ${wpm} WPM hızla ${durationLabel} bitirdim! Hızlı okumayı sen de dene: ${inviteUrl}`;
}

/**
 * Gradual Pacer speed-training helper.
 * Increases reading speed gently by `stepDelta` WPM after each full `stepIntervalMs`
 * of active playback, capped at `maxWpm`.
 */
export function computePacerNextWpm({
  currentWpm,
  activeElapsedMs,
  lastStepIndex = 0,
  stepIntervalMs = 60000,
  stepDelta = 15,
  maxWpm = 1000
}) {
  const safeWpm = Math.max(100, Math.round(Number(currentWpm) || 450));
  const safeElapsed = Math.max(0, Number(activeElapsedMs) || 0);
  const safeLastStep = Math.max(0, Math.floor(Number(lastStepIndex) || 0));
  const safeInterval = Math.max(1000, Number(stepIntervalMs) || 60000);
  const safeDelta = Math.max(1, Math.round(Number(stepDelta) || 15));
  const safeMax = Math.max(100, Math.round(Number(maxWpm) || 1000));

  const targetStepIndex = Math.floor(safeElapsed / safeInterval);
  if (targetStepIndex <= safeLastStep) {
    return {
      shouldBump: false,
      nextWpm: safeWpm,
      nextStepIndex: safeLastStep
    };
  }

  const stepsGained = targetStepIndex - safeLastStep;
  const nextWpm = Math.min(safeMax, safeWpm + stepsGained * safeDelta);
  return {
    shouldBump: nextWpm > safeWpm,
    nextWpm,
    nextStepIndex: targetStepIndex
  };
}
