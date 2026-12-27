/**
 * Verifies the live JS core engine against tests/core-test-vectors.json
 * so the exported golden vectors for Swift / Kotlin ports never drift.
 */

import { trLower, trUpper, repairBrokenTokens } from '../src/core/turkish-text.js';
import {
  calculateOrp,
  computeWordDelayMs,
  computePacerNextWpm,
  findSentenceStartIndex
} from '../src/core/rsvp-engine.js';
import { computeReadingStreak, getDisplayReadingStreak } from '../src/storage/book-store.js';

const CATEGORY = '12. Cross-Platform JSON Test Vectors';

export async function runVectorTests() {
  const results = {
    total: 0,
    passed: 0,
    failed: 0,
    categories: { [CATEGORY]: { total: 0, passed: 0, failed: 0 } },
    failures: []
  };

  function check(name, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    const cat = results.categories[CATEGORY];
    results.total++;
    cat.total++;
    if (ok) {
      results.passed++;
      cat.passed++;
    } else {
      results.failed++;
      cat.failed++;
      results.failures.push({ category: CATEGORY, name, expected, actual });
    }
  }

  const resp = await fetch('./core-test-vectors.json');
  const vectors = await resp.json();

  (vectors.orp || []).forEach(v => {
    check(`orp:${v.word}`, calculateOrp(v.word), v.expected);
  });

  (vectors.wordDelayMs || []).forEach(v => {
    check(`delay:${v.name}`, computeWordDelayMs(v.input), v.expectedMs);
  });

  (vectors.pacer || []).forEach(v => {
    check(`pacer:${v.name}`, computePacerNextWpm(v.input), v.expected);
  });

  (vectors.sentenceStart || []).forEach(v => {
    check(`sentence:${v.name}`, findSentenceStartIndex(v.words, v.currentIndex, v.chapters), v.expectedIndex);
  });

  const textFns = { trLower, trUpper, repairBrokenTokens };
  (vectors.turkishText || []).forEach((v, idx) => {
    const fn = textFns[v.fn];
    check(`text:${v.fn}:${idx}`, fn ? fn(v.input) : null, v.expected);
  });

  (vectors.readingStreak || []).forEach(v => {
    check(`streak:${v.name}`, computeReadingStreak(v.prevStreak, v.prevLastReadDate, v.todayDateStr), v.expected);
  });

  check('streak-display-today', getDisplayReadingStreak(4, '2026-12-27', '2026-12-27'), 4);
  check('streak-display-yesterday', getDisplayReadingStreak(4, '2026-12-26', '2026-12-27'), 4);
  check('streak-display-stale', getDisplayReadingStreak(4, '2026-12-24', '2026-12-27'), 0);

  return results;
}
