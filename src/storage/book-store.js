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

export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_REMIND_AFTER_DAYS = 30;
export const BACKUP_REMIND_REPEAT_DAYS = 7;
export const ALLOWED_THEMES = ['slate', 'navy', 'sage', 'espresso', 'oled', 'sepia', 'light'];
export const ALLOWED_FONTS = ['sans', 'lexend', 'serif', 'mono'];
export const ALLOWED_FONT_SIZES = ['34px', '46px', '56px', '68px'];

const BACKUP_DAY_MS = 24 * 60 * 60 * 1000;
let uniqueIdCounter = 0;

/**
 * Collision-free id for books and bookmarks (two items added in the same
 * millisecond used to get the same Date.now() based id).
 */
export function createUniqueId(prefix = 'id') {
  let random = '';
  try {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      random = globalThis.crypto.randomUUID();
    }
  } catch (e) {}
  if (!random) {
    uniqueIdCounter++;
    random = `${Date.now().toString(36)}-${uniqueIdCounter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return `${prefix}-${random}`;
}

/**
 * Ids from a backup file are untrusted: only a safe character set is kept so they can never
 * carry markup. The mapping is deterministic, so a bookmark still finds its book.
 */
export function sanitizeImportedId(rawId, fallback = '') {
  const text = typeof rawId === 'string' ? rawId.trim() : '';
  const cleaned = text.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 80);
  return cleaned || fallback;
}

/**
 * Gentle backup reminder: only for people who added their own texts, at most once a week,
 * and only when the last backup (or the first start, if never backed up) is 30+ days old.
 */
export function computeReadingStreak(prevStreak, prevLastReadDate, todayDateStr) {
  const safePrev = Math.max(0, Math.floor(Number(prevStreak) || 0));
  const parseYmdUtc = (str) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const todayUtc = parseYmdUtc(todayDateStr);
  if (todayUtc === null) return Math.max(1, safePrev);
  const prevUtc = parseYmdUtc(prevLastReadDate);
  if (prevUtc === null) return 1;
  const diffDays = Math.round((todayUtc - prevUtc) / BACKUP_DAY_MS);
  if (diffDays === 0) return Math.max(1, safePrev);
  if (diffDays === 1) return Math.max(1, safePrev) + 1;
  return 1;
}

export function getDisplayReadingStreak(streakCount, lastReadDate, todayDateStr) {
  const safeCount = Math.max(0, Math.floor(Number(streakCount) || 0));
  if (safeCount === 0) return 0;
  const parseYmdUtc = (str) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const todayUtc = parseYmdUtc(todayDateStr);
  const lastUtc = parseYmdUtc(lastReadDate);
  if (todayUtc === null || lastUtc === null) return 0;
  const diffDays = Math.round((todayUtc - lastUtc) / BACKUP_DAY_MS);
  return (diffDays === 0 || diffDays === 1) ? safeCount : 0;
}

export function shouldRemindBackup({ now = Date.now(), lastBackupAt = 0, installedAt = 0, lastReminderAt = 0, userBookCount = 0 } = {}) {
  if (!(userBookCount > 0)) return false;
  if (lastReminderAt && now - lastReminderAt < BACKUP_REMIND_REPEAT_DAYS * BACKUP_DAY_MS) return false;
  const baseline = lastBackupAt || installedAt;
  if (!baseline) return false;
  return now - baseline >= BACKUP_REMIND_AFTER_DAYS * BACKUP_DAY_MS;
}

export function getBookReadingStatus(book) {
  if (book && book.totalWords > 0 && (book.progressIndex || 0) >= book.totalWords - 1) {
    return 'completed';
  }
  return 'reading';
}

export function filterLibraryBooks(books, { query = '', status = 'all' } = {}) {
  const list = Array.isArray(books) ? books : [];
  const normQuery = trLower(String(query || '').trim());
  const safeStatus = status === 'reading' || status === 'completed' ? status : 'all';

  return list.filter(book => {
    if (!book) return false;
    if (safeStatus !== 'all' && getBookReadingStatus(book) !== safeStatus) {
      return false;
    }
    if (normQuery) {
      const normTitle = trLower(String(book.title || 'Adsız metin'));
      if (!normTitle.includes(normQuery)) {
        return false;
      }
    }
    return true;
  });
}

export function computeDailyGoalProgress(wordsRead, goalWords) {
  const safeGoal = Math.max(100, Math.round(Number(goalWords) || 1000));
  const safeRead = Math.max(0, Math.floor(Number(wordsRead) || 0));
  const percent = Math.min(100, Math.round((safeRead / safeGoal) * 100));
  return {
    wordsRead: safeRead,
    goalWords: safeGoal,
    percent,
    remaining: Math.max(0, safeGoal - safeRead),
    reached: safeRead >= safeGoal
  };
}

export function serializeLibraryBackup(books, bookmarks, prefs = {}) {
  const sourceBooks = Array.isArray(books) ? books : [];
  const ephemeralIds = new Set(sourceBooks.filter(b => b && b.isEphemeral).map(b => b.id));
  const safeBooks = sourceBooks
    .filter(b => b && !b.isEphemeral)
    .map(b => ({ ...b, isEphemeral: false }));
  const nonEphemeralIds = new Set(safeBooks.map(b => b.id));

  const sourceBookmarks = Array.isArray(bookmarks) ? bookmarks : [];
  const safeBookmarks = sourceBookmarks
    .filter(bm => bm && !(ephemeralIds.has(bm.bookId) && !nonEphemeralIds.has(bm.bookId)))
    .map(bm => ({
      ...bm,
      note: typeof bm.note === 'string' ? bm.note : ''
    }));

  return {
    app: 'Odak',
    version: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    books: safeBooks,
    bookmarks: safeBookmarks,
    preferences: {
      wpm: prefs.pacerBaseWpm || prefs.wpm,
      theme: prefs.theme,
      font: prefs.font,
      fontSize: prefs.fontSize,
      orpColor: prefs.orpColor,
      dailyWordGoal: prefs.dailyWordGoal,
      pacerMode: prefs.pacerMode,
      edgeTapZones: Boolean(prefs.edgeTapZones),
      rampUp: prefs.rampUp,
      pausedContext: prefs.pausedContext,
      eyeBreak: prefs.eyeBreak,
      smartPdfClean: prefs.smartPdfClean,
      dynamicLength: prefs.dynamicLength,
      punctuationPause: prefs.punctuationPause,
      warmTint: prefs.warmTint
    }
  };
}

export function parseLibraryBackup(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText || ''));
  } catch (e) {
    return { ok: false, error: 'Geçersiz JSON yedek dosyası.' };
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.books)) {
    return { ok: false, error: 'Yedek dosyası formatı tanınamadı.' };
  }

  const books = [];
  parsed.books.forEach((rawBook, idx) => {
    if (!rawBook || typeof rawBook !== 'object') return;
    if (typeof rawBook.content !== 'string' || !rawBook.content.trim()) return;
    const rawId = sanitizeImportedId(rawBook.id, createUniqueId('imported'));
    const candidate = {
      ...rawBook,
      id: rawId,
      isEphemeral: false,
      title: typeof rawBook.title === 'string' && rawBook.title.trim()
        ? rawBook.title.trim().slice(0, 200)
        : 'Adsız metin'
    };
    const cleaned = sanitizeSavedBook(candidate);
    if (cleaned && cleaned.totalWords > 0) {
      books.push(cleaned);
    }
  });

  const bookmarks = [];
  if (Array.isArray(parsed.bookmarks)) {
    parsed.bookmarks.forEach((rawBm, idx) => {
      if (!rawBm || typeof rawBm !== 'object') return;
      if (typeof rawBm.sentence !== 'string' || !rawBm.sentence.trim()) return;
      bookmarks.push({
        id: sanitizeImportedId(rawBm.id, createUniqueId('bm')),
        bookId: sanitizeImportedId(rawBm.bookId, ''),
        bookTitle: typeof rawBm.bookTitle === 'string' ? normalizeTurkishChars(rawBm.bookTitle).slice(0, 200) : 'Metin',
        chapterTitle: typeof rawBm.chapterTitle === 'string' ? cleanTocTitleText(rawBm.chapterTitle) : '',
        page: Number.isFinite(rawBm.page) ? Math.max(1, Math.floor(rawBm.page)) : 1,
        wordIndex: Number.isFinite(rawBm.wordIndex) ? Math.max(0, Math.floor(rawBm.wordIndex)) : 0,
        sentence: rawBm.sentence.trim().slice(0, 3000),
        note: typeof rawBm.note === 'string' ? rawBm.note.trim().slice(0, 400) : ''
      });
    });
  }

  const preferences = {};
  if (parsed.preferences && typeof parsed.preferences === 'object') {
    const p = parsed.preferences;
    if (Number.isFinite(p.wpm)) preferences.wpm = Math.max(100, Math.min(1000, Math.round(p.wpm)));
    if (ALLOWED_THEMES.includes(p.theme)) preferences.theme = p.theme;
    if (ALLOWED_FONTS.includes(p.font)) preferences.font = p.font;
    if (ALLOWED_FONT_SIZES.includes(p.fontSize)) preferences.fontSize = p.fontSize;
    if (typeof p.orpColor === 'string' && (p.orpColor === 'monochrome' || /^#[0-9a-fA-F]{6}$/.test(p.orpColor))) {
      preferences.orpColor = p.orpColor;
    }
    if (Number.isFinite(p.dailyWordGoal)) {
      preferences.dailyWordGoal = Math.max(100, Math.min(50000, Math.round(p.dailyWordGoal)));
    }
    if (typeof p.pacerMode === 'boolean') preferences.pacerMode = p.pacerMode;
    if (typeof p.edgeTapZones === 'boolean') preferences.edgeTapZones = p.edgeTapZones;
    if (typeof p.rampUp === 'boolean') preferences.rampUp = p.rampUp;
    if (typeof p.pausedContext === 'boolean') preferences.pausedContext = p.pausedContext;
    if (typeof p.eyeBreak === 'boolean') preferences.eyeBreak = p.eyeBreak;
    if (typeof p.smartPdfClean === 'boolean') preferences.smartPdfClean = p.smartPdfClean;
    if (typeof p.dynamicLength === 'boolean') preferences.dynamicLength = p.dynamicLength;
    if (typeof p.punctuationPause === 'boolean') preferences.punctuationPause = p.punctuationPause;
    if (typeof p.warmTint === 'boolean') preferences.warmTint = p.warmTint;
  }

  return { ok: true, books, bookmarks, preferences };
}

export function mergeLibraryBackup(currentBooks, currentBookmarks, imported) {
  const mergedBooks = (Array.isArray(currentBooks) ? currentBooks : []).map(b => ({ ...b }));
  const mergedBookmarks = (Array.isArray(currentBookmarks) ? currentBookmarks : []).map(bm => ({ ...bm }));
  const impBooks = imported && Array.isArray(imported.books) ? imported.books : [];
  const impBookmarks = imported && Array.isArray(imported.bookmarks) ? imported.bookmarks : [];

  const byId = new Map(mergedBooks.map(b => [b.id, b]));
  const usedTitles = new Set(mergedBooks.map(b => trLower(String(b.title || '').trim())));
  const idRemap = new Map();

  let addedBooks = 0;
  let updatedBooks = 0;
  let addedBookmarks = 0;

  impBooks.forEach(imp => {
    if (!imp || !imp.id) return;
    const existingById = byId.get(imp.id);
    if (existingById) {
      const nextProgress = Math.max(existingById.progressIndex || 0, imp.progressIndex || 0);
      const nextLastRead = Math.max(existingById.lastReadAt || 0, imp.lastReadAt || 0);
      if (nextProgress !== (existingById.progressIndex || 0) || nextLastRead !== (existingById.lastReadAt || 0)) {
        existingById.progressIndex = nextProgress;
        existingById.lastReadAt = nextLastRead;
        updatedBooks++;
      }
      return;
    }

    const normTitle = trLower(String(imp.title || '').trim());
    const sameContentMatch = mergedBooks.find(
      b => trLower(String(b.title || '').trim()) === normTitle && (b.totalWords || 0) === (imp.totalWords || 0)
    );
    if (sameContentMatch) {
      idRemap.set(imp.id, sameContentMatch.id);
      const nextProgress = Math.max(sameContentMatch.progressIndex || 0, imp.progressIndex || 0);
      const nextLastRead = Math.max(sameContentMatch.lastReadAt || 0, imp.lastReadAt || 0);
      if (nextProgress !== (sameContentMatch.progressIndex || 0) || nextLastRead !== (sameContentMatch.lastReadAt || 0)) {
        sameContentMatch.progressIndex = nextProgress;
        sameContentMatch.lastReadAt = nextLastRead;
        updatedBooks++;
      }
      return;
    }

    let finalTitle = String(imp.title || 'Adsız metin').trim() || 'Adsız metin';
    if (usedTitles.has(trLower(finalTitle))) {
      let suffix = 1;
      let candidate = `${finalTitle} (Yedek)`;
      while (usedTitles.has(trLower(candidate))) {
        suffix++;
        candidate = `${finalTitle} (Yedek ${suffix})`;
      }
      finalTitle = candidate;
    }
    usedTitles.add(trLower(finalTitle));

    const newBook = { ...imp, title: finalTitle, isEphemeral: false };
    mergedBooks.push(newBook);
    byId.set(newBook.id, newBook);
    addedBooks++;
  });

  impBookmarks.forEach(rawBm => {
    if (!rawBm || !rawBm.sentence) return;
    const mappedBookId = idRemap.get(rawBm.bookId) || rawBm.bookId;
    const impNote = typeof rawBm.note === 'string' ? rawBm.note.trim() : '';

    const duplicate = mergedBookmarks.find(
      bm => bm.id === rawBm.id || (bm.bookId === mappedBookId && bm.wordIndex === rawBm.wordIndex && bm.sentence === rawBm.sentence)
    );
    if (duplicate) {
      if (!duplicate.note && impNote) {
        duplicate.note = impNote;
      }
      return;
    }

    mergedBookmarks.push({
      ...rawBm,
      bookId: mappedBookId,
      note: impNote
    });
    addedBookmarks++;
  });

  return {
    books: mergedBooks,
    bookmarks: mergedBookmarks,
    addedBooks,
    updatedBooks,
    addedBookmarks
  };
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

      const storedPacerMode = localStorage.getItem('odak_pacer_mode');
      if (storedPacerMode !== null) prefs.pacerMode = storedPacerMode === 'true';

      const storedEdgeTap = localStorage.getItem('odak_edge_tap');
      if (storedEdgeTap !== null) prefs.edgeTapZones = storedEdgeTap === 'true';

      const storedDailyGoal = localStorage.getItem('odak_daily_goal');
      if (storedDailyGoal) {
        const parsedGoal = parseInt(storedDailyGoal, 10);
        if (Number.isFinite(parsedGoal) && parsedGoal >= 100) {
          prefs.dailyWordGoal = parsedGoal;
        }
      }

      const storedDaily = localStorage.getItem('odak_stat_' + todayDateStr);
      if (storedDaily) prefs.todayWordsRead = parseInt(storedDaily, 10);
    } catch (e) {}
    return prefs;
  }

  function savePreferencesSnapshot(state) {
    try {
      // A speed that only the Pacer raised during a session is not the reader's chosen speed
      localStorage.setItem('odak_wpm', String(state.pacerBaseWpm || state.wpm));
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
      localStorage.setItem('odak_pacer_mode', String(Boolean(state.pacerMode)));
      localStorage.setItem('odak_edge_tap', String(Boolean(state.edgeTapZones)));
      localStorage.setItem('odak_daily_goal', String(Math.max(100, Math.round(Number(state.dailyWordGoal) || 1000))));
    } catch (e) {}
  }

  function readNumberKey(key) {
    try {
      const value = parseInt(localStorage.getItem(key) || '', 10);
      return Number.isFinite(value) ? value : 0;
    } catch (e) {
      return 0;
    }
  }

  function writeNumberKey(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch (e) {}
  }

  // installedAt is the first start; it is the baseline for the backup reminder of people who never backed up
  function getBackupMeta(now = Date.now()) {
    let installedAt = readNumberKey('odak_installed_at');
    if (!installedAt) {
      installedAt = now;
      writeNumberKey('odak_installed_at', installedAt);
    }
    return {
      installedAt,
      lastBackupAt: readNumberKey('odak_last_backup'),
      lastReminderAt: readNumberKey('odak_last_backup_reminder')
    };
  }

  const markBackupDone = (now = Date.now()) => writeNumberKey('odak_last_backup', now);
  const markBackupReminded = (now = Date.now()) => writeNumberKey('odak_last_backup_reminder', now);

  function getStreakMeta() {
    try {
      return {
        count: readNumberKey('odak_streak_count'),
        lastReadDate: localStorage.getItem('odak_streak_last_date') || ''
      };
    } catch (e) {
      return { count: 0, lastReadDate: '' };
    }
  }

  function saveStreakMeta(count, lastReadDate) {
    try {
      localStorage.setItem('odak_streak_count', String(Math.max(0, Math.floor(Number(count) || 0))));
      localStorage.setItem('odak_streak_last_date', String(lastReadDate || ''));
    } catch (e) {}
  }

  return {
    getBackupMeta,
    markBackupDone,
    markBackupReminded,
    getStreakMeta,
    saveStreakMeta,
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
