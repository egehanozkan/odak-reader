/**
 * Storage & Persistence Layer
 * - IndexedDB primary storage for books & bookmarks (no 5 MB localStorage ceiling)
 * - Automatic migration from legacy v0.9 localStorage keys
 * - Debounced/throttled progress & daily-stats writes (eliminates per-word jitter)
 * - Ephemeral books (isEphemeral === true) are strictly kept in RAM only
 */

import {
  normalizeTurkishChars,
  repairBrokenTokens,
  tokenizeText,
  cleanTocTitleText
} from '../core/turkish-text.js';
import { splitPreTokenizedWords } from '../core/rsvp-engine.js';

export const INITIAL_SAMPLE_TEXTS = [
  {
    id: 'sample-modern-bilim',
    title: 'Bilim ve Modern Düşünce Rehberi',
    content: 'Yirminci yüzyılın başında bilim dünyası hızla değişiyordu. Araştırmacılar 1911-1922 yılları arasında aralıksız çalışarak modern fiziğin temellerini attılar. “Gerçek ilerleme, yalnızca bilineni tekrar etmekle değil, bilinmeyene doğru cesur sorular sormakla başlar.” Doğru yöntem ve uzun vadeli strateji birleştiğinde toplumsal dönüşüm kaçınılmaz hale gelir. Eğitim kurumlarının yenilenmesi, kütüphanelerin yaygınlaşması ve bilimsel düşüncenin günlük hayata uygulanması bu sürecin en önemli yapı taşlarıdır. Çağdaşlaşma hamlesi, geçmişin birikimini koruyarak geleceğe sağlam adımlarla yürümektir.',
    progressIndex: 0,
    totalWords: 68,
    pageCount: 45,
    pageBreakIndices: [
      { wordIndex: 0, pageNumber: 5 },
      { wordIndex: 17, pageNumber: 12 },
      { wordIndex: 42, pageNumber: 24 }
    ],
    chapters: [
      { title: 'Önsöz', group: '', wordIndex: 0, page: 5 },
      { title: 'Bilimsel Yöntem ve Sorgulama', group: 'GİRİŞ', wordIndex: 17, page: 12 },
      { title: 'Geleceğe Doğru Adımlar', group: 'BÖLÜM 1', wordIndex: 42, page: 24 }
    ]
  },
  {
    id: 'sample-siir-ritim',
    title: 'Şiir ve Ritim Örneği (Dize Akışı)',
    content: 'Sessiz bir akşamüstü başlar yolculuk, Ufukta kızıl bir çizgi belirdiğinde. Her dize kendi ritmiyle akar zihne, Kelimeler gözün merkezinde birleşir. İkinci kıtada rüzgar hafifçe eser, Deniz kıyısında dalgalar kıyıya vurur. Zaman hızla akarken düşünceler berraklaşır.',
    progressIndex: 0,
    totalWords: 35,
    pageCount: 1,
    pageBreakIndices: [{ wordIndex: 0, pageNumber: 1 }],
    chapters: []
  }
];

export function sanitizeSavedBook(book) {
  if (!book) return book;
  if (book.title) {
    book.title = normalizeTurkishChars(book.title);
  }
  const sampleTemplate = INITIAL_SAMPLE_TEXTS.find(s => s.id === book.id);
  if (sampleTemplate) {
    if (!book.title) {
      book.title = normalizeTurkishChars(sampleTemplate.title);
    }
    book.content = sampleTemplate.content;
    book.totalWords = sampleTemplate.totalWords;
    book.pageCount = sampleTemplate.pageCount;
    book.pageBreakIndices = sampleTemplate.pageBreakIndices.map(p => ({ ...p }));
    book.chapters = sampleTemplate.chapters.map(ch => ({ ...ch }));
    const rawProgress = Number.isFinite(book.progressIndex) ? Math.floor(book.progressIndex) : 0;
    const maxProgress = Math.max(0, sampleTemplate.totalWords - 1);
    book.progressIndex = Math.max(0, Math.min(maxProgress, rawProgress));
    return book;
  }
  if (book.content) {
    if (book.preTokenized && (book.parserVersion || 1) >= 2) {
      book.totalWords = splitPreTokenizedWords(book.content).length;
    } else {
      book.content = repairBrokenTokens(book.content);
      book.totalWords = tokenizeText(book.content).length;
    }
  }
  if (Array.isArray(book.chapters) && book.chapters.length > 0) {
    if (book.id === 'sample-siir-ritim' || book.chapters.every(c => c.group === 'ŞİİR / DİZELER')) {
      book.chapters = [];
    } else {
      const cleanedChaps = [];
      book.chapters.forEach(ch => {
        const cleanT = cleanTocTitleText(ch.title || '');
        const cleanG = ch.group ? cleanTocTitleText(ch.group) : '';
        if (cleanT.length >= 2) {
          cleanedChaps.push({
            ...ch,
            title: cleanT,
            group: cleanG
          });
        }
      });
      book.chapters = cleanedChaps;
    }
  } else {
    book.chapters = [];
  }
  return book;
}

const IDB_NAME = 'OdakReaderDB';
const IDB_VERSION = 1;
const STORE_KV = 'kv_store';

function openOdakDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

async function idbGetValue(key) {
  const db = await openOdakDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const store = tx.objectStore(STORE_KV);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSetValue(key, value) {
  const db = await openOdakDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    const store = tx.objectStore(STORE_KV);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function createBookStore() {
  let progressSaveTimer = null;
  let pendingBooksSnapshot = null;
  let wordsSinceLastSave = 0;

  let statsSaveTimer = null;
  let pendingStatsEntry = null;

  async function persistBooksNow(books) {
    const persistable = (books || []).filter(b => !b.isEphemeral);
    try {
      await idbSetValue('books_v1', persistable);
    } catch (err) {
      try {
        localStorage.setItem('odak_books_v11', JSON.stringify(persistable));
      } catch (lsErr) {
        if (lsErr && (lsErr.name === 'QuotaExceededError' || lsErr.code === 22)) {
          return { quotaExceeded: true };
        }
      }
    }
    return { quotaExceeded: false };
  }

  async function persistBookmarksNow(bookmarks) {
    try {
      await idbSetValue('bookmarks_v1', bookmarks || []);
    } catch (err) {
      try {
        localStorage.setItem('odak_bookmarks_v9', JSON.stringify(bookmarks || []));
      } catch (e) {}
    }
  }

  function scheduleBookProgressSave(books) {
    pendingBooksSnapshot = books;
    wordsSinceLastSave++;

    if (wordsSinceLastSave >= 30) {
      wordsSinceLastSave = 0;
      if (progressSaveTimer) {
        clearTimeout(progressSaveTimer);
        progressSaveTimer = null;
      }
      void persistBooksNow(pendingBooksSnapshot);
      return;
    }

    if (progressSaveTimer) clearTimeout(progressSaveTimer);
    progressSaveTimer = setTimeout(() => {
      progressSaveTimer = null;
      wordsSinceLastSave = 0;
      if (pendingBooksSnapshot) {
        void persistBooksNow(pendingBooksSnapshot);
      }
    }, 2500);
  }

  function scheduleStatsSave(dateStr, wordsRead) {
    pendingStatsEntry = { dateStr, wordsRead };
    if (statsSaveTimer) return;
    statsSaveTimer = setTimeout(() => {
      statsSaveTimer = null;
      if (pendingStatsEntry) {
        try {
          localStorage.setItem('odak_stat_' + pendingStatsEntry.dateStr, String(pendingStatsEntry.wordsRead));
        } catch (e) {}
      }
    }, 2000);
  }

  async function flushAllPending() {
    if (progressSaveTimer) {
      clearTimeout(progressSaveTimer);
      progressSaveTimer = null;
    }
    wordsSinceLastSave = 0;
    if (pendingBooksSnapshot) {
      await persistBooksNow(pendingBooksSnapshot);
      pendingBooksSnapshot = null;
    }
    if (statsSaveTimer) {
      clearTimeout(statsSaveTimer);
      statsSaveTimer = null;
    }
    if (pendingStatsEntry) {
      try {
        localStorage.setItem('odak_stat_' + pendingStatsEntry.dateStr, String(pendingStatsEntry.wordsRead));
      } catch (e) {}
      pendingStatsEntry = null;
    }
  }

  async function loadInitialLibraryAndBookmarks() {
    let books = null;
    let bookmarks = null;
    let booksMigrated = false;

    try {
      const idbBooks = await idbGetValue('books_v1');
      if (Array.isArray(idbBooks)) {
        const beforeSnapshot = JSON.stringify(idbBooks);
        books = idbBooks.map(b => sanitizeSavedBook(b));
        booksMigrated = JSON.stringify(books) !== beforeSnapshot;
      }
      const idbBookmarks = await idbGetValue('bookmarks_v1');
      if (Array.isArray(idbBookmarks)) {
        bookmarks = idbBookmarks;
      }
    } catch (e) {}

    if (books !== null && booksMigrated) {
      await persistBooksNow(books);
    }

    // Legacy localStorage migration fallback
    if (books === null) {
      try {
        const legacyBooks =
          localStorage.getItem('odak_books_v11') ||
          localStorage.getItem('odak_books_v10') ||
          localStorage.getItem('odak_books_v9') ||
          localStorage.getItem('odak_books_v8');
        if (legacyBooks) {
          books = JSON.parse(legacyBooks).map(b => sanitizeSavedBook(b));
          await persistBooksNow(books);
        } else {
          books = INITIAL_SAMPLE_TEXTS.map(b => sanitizeSavedBook(JSON.parse(JSON.stringify(b))));
          await persistBooksNow(books);
        }
      } catch (e) {
        books = INITIAL_SAMPLE_TEXTS.map(b => JSON.parse(JSON.stringify(b)));
      }
    }

    if (bookmarks === null) {
      try {
        const legacyBm = localStorage.getItem('odak_bookmarks_v9') || localStorage.getItem('odak_bookmarks_v8');
        if (legacyBm) {
          bookmarks = JSON.parse(legacyBm).map(bm => ({
            ...bm,
            chapterTitle: cleanTocTitleText(bm.chapterTitle || ''),
            sentence: repairBrokenTokens(bm.sentence || '')
          }));
          await persistBookmarksNow(bookmarks);
        } else {
          bookmarks = [];
        }
      } catch (e) {
        bookmarks = [];
      }
    }

    return { books, bookmarks };
  }

  function loadPreferences(todayDateStr) {
    const prefs = {};
    try {
      const storedWpm = localStorage.getItem('odak_wpm');
      if (storedWpm) prefs.wpm = parseInt(storedWpm, 10);

      const storedTheme = localStorage.getItem('odak_theme');
      if (storedTheme) prefs.theme = storedTheme;

      const storedFont = localStorage.getItem('odak_font');
      if (storedFont) prefs.font = storedFont;

      const storedSize = localStorage.getItem('odak_fontsize');
      if (storedSize) prefs.fontSize = storedSize;

      const storedColor = localStorage.getItem('odak_orp_color');
      if (storedColor) prefs.orpColor = storedColor;

      const storedSmartPdf = localStorage.getItem('odak_smart_pdf');
      if (storedSmartPdf !== null) prefs.smartPdfClean = storedSmartPdf === 'true';

      const storedDynamic = localStorage.getItem('odak_dynamic_len');
      if (storedDynamic !== null) prefs.dynamicLength = storedDynamic === 'true';

      const storedPunctuation = localStorage.getItem('odak_punctuation');
      if (storedPunctuation !== null) prefs.punctuationPause = storedPunctuation === 'true';

      const storedWarmTint = localStorage.getItem('odak_warm_tint');
      if (storedWarmTint !== null) prefs.warmTint = storedWarmTint === 'true';

      const storedRampUp = localStorage.getItem('odak_ramp_up');
      if (storedRampUp !== null) prefs.rampUp = storedRampUp === 'true';

      const storedPausedContext = localStorage.getItem('odak_paused_context');
      if (storedPausedContext !== null) prefs.pausedContext = storedPausedContext === 'true';

      const storedEyeBreak = localStorage.getItem('odak_eye_break');
      if (storedEyeBreak !== null) prefs.eyeBreak = storedEyeBreak === 'true';

      const storedDaily = localStorage.getItem('odak_stat_' + todayDateStr);
      if (storedDaily) prefs.todayWordsRead = parseInt(storedDaily, 10);
    } catch (e) {}
    return prefs;
  }

  function savePreferencesSnapshot(state) {
    try {
      localStorage.setItem('odak_wpm', String(state.wpm));
      localStorage.setItem('odak_theme', state.theme);
      localStorage.setItem('odak_font', state.font);
      localStorage.setItem('odak_fontsize', state.fontSize);
      localStorage.setItem('odak_orp_color', state.orpColor);
      localStorage.setItem('odak_smart_pdf', String(state.smartPdfClean));
      localStorage.setItem('odak_dynamic_len', String(state.dynamicLength));
      localStorage.setItem('odak_punctuation', String(state.punctuationPause));
      localStorage.setItem('odak_warm_tint', String(state.warmTint));
      localStorage.setItem('odak_ramp_up', String(state.rampUp));
      localStorage.setItem('odak_paused_context', String(state.pausedContext));
      localStorage.setItem('odak_eye_break', String(state.eyeBreak));
    } catch (e) {}
  }

  return {
    persistBooksNow,
    persistBookmarksNow,
    scheduleBookProgressSave,
    scheduleStatsSave,
    flushAllPending,
    loadInitialLibraryAndBookmarks,
    loadPreferences,
    savePreferencesSnapshot
  };
}
