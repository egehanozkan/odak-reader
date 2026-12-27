/**
 * Off-main-thread worker for heavy Turkish PDF text assembly,
 * syllable repair, header/footer/footnote stripping, and TOC detection.
 */

import { assemblePdfDocumentFromRawPages } from '../core/pdf-extractor.js';

self.onmessage = (event) => {
  const { rawPages, outlineEntries, options } = event.data || {};
  try {
    const result = assemblePdfDocumentFromRawPages(rawPages || [], outlineEntries || [], options || {});
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({
      ok: false,
      error: (err && err.message) ? err.message : 'PDF metni işlenemedi.'
    });
  }
};
