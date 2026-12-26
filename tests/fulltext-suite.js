/**
 * Full text window: the text being read stays in place when an earlier part is loaded.
 * The test needs a real layout, so it runs in the browser only.
 */

import { createVirtualFullTextRenderer, FULLTEXT_CHUNK_SIZE } from '../src/ui/fulltext-virtual.js';

const CATEGORY = '10. Full Text Window';

export async function runFullTextTests() {
  const failures = [];
  let total = 0;

  function check(name, actual, expected) {
    total++;
    if (actual !== expected) failures.push({ category: CATEGORY, name, expected, actual });
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const scrollRoot = document.createElement('div');
  scrollRoot.style.cssText = 'position:fixed; inset:0 auto auto 0; width:400px; height:300px; overflow-y:auto; opacity:0; pointer-events:none;';
  const content = scrollRoot.appendChild(document.createElement('div'));
  document.body.appendChild(scrollRoot);

  try {
    const words = Array.from({ length: FULLTEXT_CHUNK_SIZE * 8 }, (_, k) => `kelime${k}`);
    const renderer = createVirtualFullTextRenderer({ containerEl: content, scrollRootEl: scrollRoot });
    renderer.renderWindow(words, FULLTEXT_CHUNK_SIZE * 5);
    await wait(100); // the window scrolls to the current word after 80 ms
    scrollRoot.scrollTo({ top: 500, behavior: 'instant' });
    await wait(100);

    const chunks = content.querySelector('#fulltext-chunks-host');
    const word = chunks.querySelector('[data-word-idx]');
    const topBefore = word.getBoundingClientRect().top;
    const chunkCount = chunks.children.length;
    content.querySelector('#fulltext-top-sentinel').click();
    await wait(100);
    check('earlier-part-is-loaded', chunks.children.length, chunkCount + 1);
    check('text-stays-in-place', Math.round(word.getBoundingClientRect().top - topBefore), 0);
    renderer.disconnectObserver();
  } catch (err) {
    check('ran-without-exception', String(err), '');
  } finally {
    scrollRoot.remove();
  }

  const failed = failures.length;
  const counts = { total, passed: total - failed, failed };
  return { ...counts, categories: { [CATEGORY]: counts }, failures };
}
