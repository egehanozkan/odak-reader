/**
 * Storage & Persistence Layer
 * - IndexedDB primary storage for books & bookmarks (no 5 MB localStorage ceiling)
 * - Automatic migration from legacy v0.9 localStorage keys
 * - Debounced/throttled progress & daily-stats writes (eliminates per-word jitter)
 * - Ephemeral books (isEphemeral === true) are strictly kept in RAM only
 * - Saves are merged into what is stored, so open tabs do not overwrite each other
 * - Changes IndexedDB refuses wait in localStorage until a later save or start succeeds
 */

import {
  trLower,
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

// Books saved by older versions have no lastReadAt. Among those the first one, the newest, is taken.
export function findLastReadBook(books) {
  return books.reduce((last, book) => ((book.lastReadAt || 0) > (last.lastReadAt || 0) ? book : last), books[0]);
}

export function pickUntitledName(usedTitles) {
  const used = new Set(usedTitles.map(title => trLower(String(title || '').trim())));
  let name = 'Adsız metin';
  for (let n = 2; used.has(trLower(name)); n++) name = `Adsız metin ${n}`;
  return name;
}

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

// localStorage keys of version 0.9, read once at the first start
const LEGACY_BOOK_KEYS = ['odak_books_v11', 'odak_books_v10', 'odak_books_v9', 'odak_books_v8'];
const LEGACY_BOOKMARK_KEYS = ['odak_bookmarks_v9', 'odak_bookmarks_v8'];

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

/**
 * Runs transactions over one connection. It stays open between calls, because a save
 * that starts while the page is closing has no time to open a connection first.
 */
function createTransactionRunner() {
  let db = null;

  return async function runInTransaction(mode, work) {
    if (!db) {
      db = await openOdakDatabase();
      db.onversionchange = event => event.target.close(); // do not block an upgrade in another tab
    }
    try {
      // Waits for the whole transaction. A single successful request is not enough: the browser
      // can still roll the transaction back afterwards, for example when the disk is full.
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_KV, mode);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
        work(tx.objectStore(STORE_KV));
      });
    } catch (e) {
      if (db) db.close(); // the connection itself may be broken, so the next call opens a new one
      db = null;
      throw e;
    }
  };
}

function collectChanges(before, items) {
  const added = [];
  const changed = {};
  const ids = new Set();
  items.forEach(item => {
    ids.add(item.id);
    const old = before.get(item.id);
    if (!old) {
      added.push(item);
      return;
    }
    const fields = Object.keys(item).filter(field => item[field] !== old[field]);
    if (fields.length > 0) {
      changed[item.id] = Object.fromEntries(fields.map(field => [field, item[field]]));
    }
  });
  const removed = [...before.keys()].filter(id => !ids.has(id));
  return { added, changed, removed };
}

// Changes to an item that is no longer in the list are ignored: another tab has deleted it.
function applyChanges(items, { added, changed, removed }) {
  const replaced = new Set([...removed, ...added.map(item => item.id)]);
  const kept = items
    .filter(item => !replaced.has(item.id))
    .map(item => (changed[item.id] ? { ...item, ...changed[item.id] } : item));
  return [...added, ...kept];
}

/**
 * One stored list (books or bookmarks) that several open tabs may change.
 * A save sends only what this tab changed since its last read or save, so it
 * neither removes nor reverts what another tab has stored in the meantime.
 */
function createSyncedList(runInTransaction, key, unsavedKey) {
  const revisionKey = `${key}_rev`;
  let lastSynced = new Map(); // id -> copy of the item as this tab last read or saved it
  let lastRevision = null; // null: the stored list may hold changes this tab does not have
  let unsavedText = null; // what this tab wrote to or merged from unsavedKey
  let saveQueue = Promise.resolve();

  function markSynced(items, revision) {
    lastSynced = new Map(items.map(item => [item.id, { ...item }]));
    lastRevision = revision;
  }

  async function readStored() {
    let itemsReq;
    let revisionReq;
    await runInTransaction('readonly', store => {
      itemsReq = store.get(key);
      revisionReq = store.get(revisionKey);
    });
    return { items: itemsReq.result, revision: revisionReq.result || 0 };
  }

  // IndexedDB runs write transactions one at a time, across tabs too, so the list
  // cannot change between the reads and the write below. The revision number spares
  // reading the whole library back when no other tab has written.
  async function writeStored(items, changes, replaceAll) {
    let ownRevision = null;
    await runInTransaction('readwrite', store => {
      const revisionReq = store.get(revisionKey);
      revisionReq.onsuccess = () => {
        const revision = revisionReq.result || 0;
        const put = list => {
          store.put(list, key);
          store.put(revision + 1, revisionKey);
        };
        const putOwn = () => {
          ownRevision = revision + 1;
          put(items);
        };
        if (replaceAll || revision === lastRevision) {
          putOwn();
          return;
        }
        const itemsReq = store.get(key);
        itemsReq.onsuccess = () => {
          if (Array.isArray(itemsReq.result)) put(applyChanges(itemsReq.result, changes));
          else putOwn();
        };
      };
    });
    return ownRevision;
  }

  function readUnsaved() {
    try {
      unsavedText = localStorage.getItem(unsavedKey);
      return unsavedText ? JSON.parse(unsavedText) : null;
    } catch (e) {
      return null;
    }
  }

  function keepUnsaved(changes) {
    try {
      const text = JSON.stringify(changes);
      localStorage.setItem(unsavedKey, text);
      unsavedText = text;
      return { saved: true, quotaExceeded: false };
    } catch (e) {
      return { saved: false, quotaExceeded: Boolean(e && (e.name === 'QuotaExceededError' || e.code === 22)) };
    }
  }

  // Another tab may keep its own unsaved changes under the same key, so those stay.
  function dropUnsaved(replaceAll) {
    try {
      if (replaceAll || (unsavedText && localStorage.getItem(unsavedKey) === unsavedText)) {
        localStorage.removeItem(unsavedKey);
      }
    } catch (e) {}
    unsavedText = null;
  }

  async function saveNow(items, replaceAll) {
    const copy = items.map(item => ({ ...item }));
    const changes = collectChanges(lastSynced, copy);
    try {
      markSynced(copy, await writeStored(copy, changes, replaceAll));
    } catch (err) {
      return keepUnsaved(changes);
    }
    dropUnsaved(replaceAll);
    return { saved: true, quotaExceeded: false };
  }

  function save(items, { replaceAll = false } = {}) {
    const run = () => saveNow(items, replaceAll);
    saveQueue = saveQueue.then(run, run);
    return saveQueue;
  }

  // An empty database means a first start, so readInitial() supplies the list and it is stored.
  // A failed read says nothing about what is stored, so then the list is shown but not stored.
  async function load(cleanItem, readInitial) {
    let stored = null;
    try {
      stored = await readStored();
    } catch (e) {}

    let items;
    let needsSave = stored !== null;
    if (stored && Array.isArray(stored.items)) {
      const before = JSON.stringify(stored.items);
      items = stored.items.filter(Boolean).map(cleanItem);
      needsSave = JSON.stringify(items) !== before;
    } else {
      items = readInitial();
    }
    markSynced(items, stored ? stored.revision : null);

    const unsaved = readUnsaved();
    if (unsaved) {
      items = applyChanges(items, unsaved);
      needsSave = stored !== null;
    }
    if (needsSave) await save(items);
    return { items, failed: stored === null };
  }

  return { load, save };
}

function cleanStoredBook(book) {
  try {
    return sanitizeSavedBook(book);
  } catch (e) {
    return { ...book, chapters: [] }; // one damaged record must not take the library down
  }
}

function readLegacyList(keys, cleanItem) {
  try {
    const text = keys.map(key => localStorage.getItem(key)).find(Boolean);
    return text ? JSON.parse(text).map(cleanItem) : null;
  } catch (e) {
    return null;
  }
}

function removeLegacyLists() {
  try {
    [...LEGACY_BOOK_KEYS, ...LEGACY_BOOKMARK_KEYS].forEach(key => localStorage.removeItem(key));
  } catch (e) {}
}

export function createBookStore() {
  let progressSaveTimer = null;
  let pendingBooksSnapshot = null;
  let wordsSinceLastSave = 0;

  let statsSaveTimer = null;
  let pendingStatsEntry = null;

  const runInTransaction = createTransactionRunner();
  const bookList = createSyncedList(runInTransaction, 'books_v1', 'odak_books_unsaved_v1');
  const bookmarkList = createSyncedList(runInTransaction, 'bookmarks_v1', 'odak_bookmarks_unsaved_v1');

  function persistBooksNow(books) {
    return bookList.save((books || []).filter(b => !b.isEphemeral));
  }

  function persistBookmarksNow(bookmarks) {
    return bookmarkList.save(bookmarks || []);
  }

  // Unlike saving an empty list, this also removes what other tabs have added
  // and the copy that version 0.9 left behind.
  function clearBooksAndBookmarks() {
    removeLegacyLists();
    return Promise.all([
      bookList.save([], { replaceAll: true }),
      bookmarkList.save([], { replaceAll: true })
    ]);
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
    const books = await bookList.load(
      cleanStoredBook,
      () =>
        readLegacyList(LEGACY_BOOK_KEYS, cleanStoredBook) ||
        INITIAL_SAMPLE_TEXTS.map(b => cleanStoredBook(JSON.parse(JSON.stringify(b))))
    );
    const bookmarks = await bookmarkList.load(
      bm => bm,
      () =>
        readLegacyList(LEGACY_BOOKMARK_KEYS, bm => ({
          ...bm,
          chapterTitle: cleanTocTitleText(bm.chapterTitle || ''),
          sentence: repairBrokenTokens(bm.sentence || '', { hasSplitWords: false })
        })) || []
    );
    return {
      books: books.items,
      bookmarks: bookmarks.items,
      loadFailed: books.failed || bookmarks.failed
    };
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
    clearBooksAndBookmarks,
    scheduleBookProgressSave,
    scheduleStatsSave,
    flushAllPending,
    loadInitialLibraryAndBookmarks,
    loadPreferences,
    savePreferencesSnapshot
  };
}
