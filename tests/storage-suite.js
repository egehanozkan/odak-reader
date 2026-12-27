/**
 * Storage tests: failed reads and writes, several open tabs, clearing all data.
 * They run on the browser's real IndexedDB under a separate database name and on
 * an in-memory localStorage, so the library saved at this address is not touched.
 */

import { createBookStore } from '../src/storage/book-store.js';

const CATEGORY = '8. Library Storage & Open Tabs';
const TEST_DB = 'OdakReaderDB_test';
const TEST_STORE = 'kv_store';

export async function runStorageTests() {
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

  /* ---------- Test environment ---------- */

  const realIndexedDB = globalThis.indexedDB;
  const realPut = IDBObjectStore.prototype.put;
  let failingOpens = 0; // how many of the next database opens fail
  let failingWrites = ''; // '' | 'refuse' (write request fails) | 'rollback' (request succeeds, commit fails)
  let storage = null;

  function makeMemoryStorage() {
    const values = new Map();
    return {
      full: false,
      getItem: key => (values.has(key) ? values.get(key) : null),
      setItem(key, value) {
        if (this.full) throw new DOMException('Storage is full', 'QuotaExceededError');
        values.set(key, String(value));
      },
      removeItem: key => void values.delete(key),
      dump: () => JSON.stringify([...values])
    };
  }

  function replaceGlobal(name, get) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { get, configurable: true });
    return () => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    };
  }

  const testIndexedDB = {
    open(name, version) {
      if (failingOpens > 0) {
        failingOpens--;
        const req = {};
        setTimeout(() => req.onerror && req.onerror(), 0);
        return req;
      }
      return realIndexedDB.open(TEST_DB, version);
    }
  };

  function putThatMayFail(...args) {
    const req = realPut.apply(this, args);
    const abort = () => {
      try {
        this.transaction.abort();
      } catch (e) {} // already aborted by an earlier write in the same transaction
    };
    if (failingWrites === 'refuse') queueMicrotask(abort);
    if (failingWrites === 'rollback') req.addEventListener('success', abort);
    return req;
  }

  // Direct database access for preparing and inspecting data, independent of the code under test
  function useTestDb(work) {
    return new Promise((resolve, reject) => {
      const openReq = realIndexedDB.open(TEST_DB, 1);
      openReq.onupgradeneeded = () => openReq.result.createObjectStore(TEST_STORE);
      openReq.onerror = () => reject(openReq.error);
      openReq.onsuccess = () => {
        const db = openReq.result;
        const tx = db.transaction(TEST_STORE, 'readwrite');
        const req = work(tx.objectStore(TEST_STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onabort = () => reject(tx.error);
      };
    });
  }

  const seedBooks = books => useTestDb(store => realPut.call(store, books, 'books_v1'));
  const savedBooks = async () => (await useTestDb(store => store.get('books_v1'))) || [];
  const savedTitles = async () => (await savedBooks()).map(b => b.title);
  const savedProgress = async () => Object.fromEntries((await savedBooks()).map(b => [b.id, b.progressIndex]));
  const savedBookmarkIds = async () => ((await useTestDb(store => store.get('bookmarks_v1'))) || []).map(b => b.id).sort();

  const makeBook = (id, extra = {}) => ({
    id,
    title: id,
    content: Array.from({ length: 100 }, () => 'kelime').join(' '),
    progressIndex: 0,
    totalWords: 100,
    pageCount: 1,
    pageBreakIndices: [],
    chapters: [],
    preTokenized: true,
    parserVersion: 2,
    ...extra
  });
  const makeBookmark = id => ({ id, bookId: 'A', bookTitle: 'A', chapterTitle: '', page: 1, wordIndex: 0, sentence: 'Kelime.' });

  // Every createBookStore() call stands for one browser tab
  async function openTab() {
    const store = createBookStore();
    const loaded = await store.loadInitialLibraryAndBookmarks();
    return { store, ...loaded };
  }

  async function test(name, run) {
    failingOpens = 0;
    failingWrites = '';
    storage = makeMemoryStorage();
    try {
      await useTestDb(store => store.clear());
      await run();
    } catch (err) {
      check(`${name}-ran-without-exception`, String(err), '');
    }
  }

  const restoreIndexedDB = replaceGlobal('indexedDB', () => testIndexedDB);
  const restoreLocalStorage = replaceGlobal('localStorage', () => storage);
  IDBObjectStore.prototype.put = putThatMayFail;

  try {
    /* ---------- Starting up ---------- */

    await test('first-start', async () => {
      const tab = await openTab();
      check('first-start-shows-samples', tab.books.length, 2);
      check('first-start-saves-samples', (await savedBooks()).length, 2);
    });

    await test('legacy-first-start', async () => {
      storage.setItem('odak_books_v11', JSON.stringify([makeBook('Old')]));
      await openTab();
      check('legacy-library-is-migrated', await savedTitles(), ['Old']);
    });

    await test('legacy-later-start', async () => {
      storage.setItem('odak_books_v11', JSON.stringify([makeBook('Old')]));
      await seedBooks([makeBook('A')]);
      await openTab();
      check('legacy-library-is-not-migrated-twice', await savedTitles(), ['A']);
    });

    await test('failed-read', async () => {
      await seedBooks([makeBook('A', { progressIndex: 50 }), makeBook('B')]);
      failingOpens = 1;
      const tab = await openTab();
      check('failed-read-is-reported', tab.loadFailed, true);
      check('failed-read-keeps-library', await savedTitles(), ['A', 'B']);
      const next = await openTab();
      check('failed-read-next-start-has-library', next.books.map(b => [b.id, b.progressIndex]), [['A', 50], ['B', 0]]);
      check('successful-read-is-not-reported', next.loadFailed, false);
    });

    await test('failed-read-then-add', async () => {
      await seedBooks([makeBook('A', { progressIndex: 50 }), makeBook('B')]);
      failingOpens = 1;
      const tab = await openTab();
      tab.books.unshift(makeBook('New'));
      await tab.store.persistBooksNow(tab.books);
      check('failed-read-then-add-keeps-library', await savedProgress(), { New: 0, A: 50, B: 0 });
    });

    await test('failed-read-with-legacy', async () => {
      storage.setItem('odak_books_v11', JSON.stringify([makeBook('Old')]));
      await seedBooks([makeBook('A')]);
      failingOpens = 1;
      const tab = await openTab();
      tab.books[0].progressIndex = 5;
      tab.books.unshift(makeBook('New'));
      await tab.store.persistBooksNow(tab.books);
      check('failed-read-does-not-bring-legacy-books-back', await savedTitles(), ['New', 'A']);
    });

    await test('failed-first-start', async () => {
      storage.setItem('odak_books_v11', JSON.stringify([makeBook('Old')]));
      failingOpens = 1;
      const tab = await openTab();
      tab.books.unshift(makeBook('New'));
      await tab.store.persistBooksNow(tab.books);
      check('failed-first-start-still-migrates-legacy', await savedTitles(), ['New', 'Old']);
    });

    await test('damaged-record', async () => {
      await seedBooks([null, makeBook('Damaged', { chapters: [null] }), makeBook('A', { progressIndex: 50 })]);
      const tab = await openTab();
      check('damaged-record-does-not-hide-others', tab.books.map(b => b.title), ['Damaged', 'A']);
      check('damaged-record-does-not-erase-library', await savedProgress(), { Damaged: 0, A: 50 });
    });

    /* ---------- Several open tabs ---------- */

    await test('tabs-add', async () => {
      await seedBooks([makeBook('A')]);
      const [first, second] = [await openTab(), await openTab()];
      first.books.unshift(makeBook('New'));
      await first.store.persistBooksNow(first.books);
      second.books[0].progressIndex = 20;
      await second.store.persistBooksNow(second.books);
      check('book-added-in-other-tab-survives', await savedProgress(), { New: 0, A: 20 });
    });

    await test('tabs-progress', async () => {
      await seedBooks([makeBook('A'), makeBook('B')]);
      const [first, second] = [await openTab(), await openTab()];
      first.books[0].progressIndex = 40;
      await first.store.persistBooksNow(first.books);
      second.books[1].progressIndex = 10;
      await second.store.persistBooksNow(second.books);
      check('progress-from-other-tab-is-not-reverted', await savedProgress(), { A: 40, B: 10 });
    });

    await test('tabs-delete', async () => {
      await seedBooks([makeBook('A'), makeBook('B')]);
      const [first, second] = [await openTab(), await openTab()];
      await first.store.persistBooksNow(first.books.filter(b => b.id !== 'A'));
      second.books[0].progressIndex = 5;
      await second.store.persistBooksNow(second.books);
      check('book-deleted-in-other-tab-stays-deleted', await savedTitles(), ['B']);
    });

    await test('tabs-rename', async () => {
      await seedBooks([makeBook('A')]);
      const [first, second] = [await openTab(), await openTab()];
      first.books[0].title = 'Renamed';
      await first.store.persistBooksNow(first.books);
      second.books[0].progressIndex = 30;
      await second.store.persistBooksNow(second.books);
      check('rename-from-other-tab-is-not-reverted', (await savedBooks()).map(b => [b.title, b.progressIndex]), [['Renamed', 30]]);
    });

    await test('tabs-bookmarks', async () => {
      await seedBooks([makeBook('A')]);
      const [first, second] = [await openTab(), await openTab()];
      await first.store.persistBookmarksNow([makeBookmark('bm-1')]);
      await second.store.persistBookmarksNow([makeBookmark('bm-2')]);
      check('bookmarks-from-both-tabs-survive', await savedBookmarkIds(), ['bm-1', 'bm-2']);
    });

    await test('tabs-clear', async () => {
      await seedBooks([makeBook('A')]);
      const [first, second] = [await openTab(), await openTab()];
      second.books.unshift(makeBook('New'));
      await second.store.persistBooksNow(second.books);
      await second.store.persistBookmarksNow([makeBookmark('bm-1')]);
      await first.store.clearBooksAndBookmarks();
      check('clear-removes-books-of-other-tab', await savedTitles(), []);
      check('clear-removes-bookmarks-of-other-tab', await savedBookmarkIds(), []);
      second.books[1].progressIndex = 5;
      await second.store.persistBooksNow(second.books);
      check('cleared-books-do-not-return', await savedTitles(), []);
    });

    await test('clear-legacy', async () => {
      storage.setItem('odak_books_v11', JSON.stringify([makeBook('Old')]));
      storage.setItem('odak_books_v8', JSON.stringify([makeBook('Older')]));
      storage.setItem('odak_bookmarks_v9', JSON.stringify([makeBookmark('bm-old')]));
      storage.setItem('odak_theme', 'sepia');
      const tab = await openTab();
      await tab.store.clearBooksAndBookmarks();
      check('clear-removes-texts-of-version-0.9', storage.dump(), JSON.stringify([['odak_theme', 'sepia']]));
      check('texts-of-version-0.9-do-not-return', (await openTab()).books, []);
    });

    await test('rapid-saves', async () => {
      await seedBooks([makeBook('A')]);
      const tab = await openTab();
      const saves = [10, 20, 30].map(index => {
        tab.books[0].progressIndex = index;
        return tab.store.persistBooksNow(tab.books);
      });
      await Promise.all(saves);
      check('rapid-saves-keep-the-last-position', await savedProgress(), { A: 30 });
    });

    /* ---------- Saves that IndexedDB refuses ---------- */

    for (const failure of ['refuse', 'rollback']) {
      await test(`${failure}-add`, async () => {
        await seedBooks([makeBook('A')]);
        const tab = await openTab();
        failingWrites = failure;
        tab.books.unshift(makeBook('New'));
        const saved = await tab.store.persistBooksNow(tab.books);
        failingWrites = '';
        check(`${failure}-add-is-not-in-database`, await savedTitles(), ['A']);
        check(`${failure}-add-is-reported-as-kept`, saved, { saved: true, quotaExceeded: false });
        const next = await openTab();
        check(`${failure}-add-is-back-on-next-start`, next.books.map(b => b.title), ['New', 'A']);
        check(`${failure}-add-reaches-database-on-next-start`, await savedTitles(), ['New', 'A']);
        check(`${failure}-add-leaves-no-copy-behind`, storage.dump().includes('kelime'), false);
      });
    }

    await test('refuse-delete', async () => {
      await seedBooks([makeBook('A'), makeBook('B')]);
      const tab = await openTab();
      failingWrites = 'refuse';
      await tab.store.persistBooksNow(tab.books.filter(b => b.id !== 'A'));
      failingWrites = '';
      const next = await openTab();
      check('refused-delete-is-done-on-next-start', next.books.map(b => b.title), ['B']);
    });

    await test('refuse-then-save', async () => {
      await seedBooks([makeBook('A')]);
      const tab = await openTab();
      failingWrites = 'refuse';
      tab.books.unshift(makeBook('New'));
      await tab.store.persistBooksNow(tab.books);
      failingWrites = '';
      tab.books[1].progressIndex = 15;
      await tab.store.persistBooksNow(tab.books);
      check('later-save-includes-refused-changes', await savedProgress(), { New: 0, A: 15 });
      check('later-save-leaves-no-copy-behind', storage.dump().includes('kelime'), false);
    });

    await test('refuse-bookmark', async () => {
      await seedBooks([makeBook('A')]);
      const tab = await openTab();
      failingWrites = 'refuse';
      await tab.store.persistBookmarksNow([makeBookmark('bm-1')]);
      failingWrites = '';
      const next = await openTab();
      check('refused-bookmark-is-back-on-next-start', next.bookmarks.map(b => b.id), ['bm-1']);
    });

    await test('both-storages-full', async () => {
      await seedBooks([makeBook('A')]);
      const tab = await openTab();
      failingWrites = 'refuse';
      storage.full = true;
      const saved = await tab.store.persistBooksNow([makeBook('New'), ...tab.books]);
      check('unsaved-book-is-reported', saved, { saved: false, quotaExceeded: true });
    });

    await test('no-indexeddb', async () => {
      failingOpens = Infinity;
      const tab = await openTab();
      tab.books.unshift(makeBook('First'));
      await tab.store.persistBooksNow(tab.books);
      const second = await openTab();
      second.books.unshift(makeBook('Second'));
      await second.store.persistBooksNow(second.books);
      const third = await openTab();
      check('library-works-without-indexeddb', third.books.map(b => b.title).slice(0, 2), ['Second', 'First']);
      check('samples-are-shown-without-indexeddb', third.books.length, 4);
    });

    await test('private-book', async () => {
      const tab = await openTab();
      const secret = makeBook('Secret', { content: 'gizlimetin', isEphemeral: true });
      await tab.store.persistBooksNow([secret, ...tab.books]);
      failingWrites = 'refuse';
      await tab.store.persistBooksNow([secret, ...tab.books]);
      failingWrites = '';
      check('private-book-is-not-in-database', JSON.stringify(await savedBooks()).includes('gizlimetin'), false);
      check('private-book-is-not-in-localstorage', storage.dump().includes('gizlimetin'), false);
    });

    await test('v11-preferences', async () => {
      const tab = await openTab();
      tab.store.savePreferencesSnapshot({
        wpm: 515,
        theme: 'navy',
        font: 'lexend',
        fontSize: '46px',
        orpColor: '#f59e0b',
        smartPdfClean: true,
        dynamicLength: true,
        punctuationPause: true,
        warmTint: false,
        rampUp: true,
        pausedContext: true,
        eyeBreak: true,
        pacerMode: true,
        dailyWordGoal: 2000
      });
      const reloaded = tab.store.loadPreferences('2026-12-27');
      check('pacer-mode-persists', reloaded.pacerMode, true);
      check('daily-goal-persists', reloaded.dailyWordGoal, 2000);
      check('wpm-persists', reloaded.wpm, 515);
    });

    await test('pacer-speed-is-not-saved', async () => {
      const tab = await openTab();
      tab.store.savePreferencesSnapshot({
        wpm: 640,
        pacerBaseWpm: 500,
        theme: 'slate',
        font: 'sans',
        fontSize: '46px',
        orpColor: '#f59e0b'
      });
      check('chosen-speed-is-saved-not-pacer-speed', tab.store.loadPreferences('2026-12-27').wpm, 500);
      tab.store.savePreferencesSnapshot({ wpm: 640, pacerBaseWpm: null, theme: 'slate', font: 'sans', fontSize: '46px', orpColor: '#f59e0b' });
      check('speed-is-saved-without-pacer', tab.store.loadPreferences('2026-12-27').wpm, 640);
    });

    await test('backup-meta', async () => {
      const tab = await openTab();
      check('first-start-sets-install-time', tab.store.getBackupMeta(1000), { installedAt: 1000, lastBackupAt: 0, lastReminderAt: 0 });
      check('install-time-is-set-once', tab.store.getBackupMeta(5000).installedAt, 1000);
      tab.store.markBackupDone(7000);
      tab.store.markBackupReminded(8000);
      check('backup-and-reminder-times-are-kept', tab.store.getBackupMeta(9000), { installedAt: 1000, lastBackupAt: 7000, lastReminderAt: 8000 });
      const nextTab = await openTab();
      check('another-start-reads-the-same-times', nextTab.store.getBackupMeta(9500).lastBackupAt, 7000);
    });

    await test('streak-and-edge-tap', async () => {
      const tab = await openTab();
      tab.store.saveStreakMeta(5, '2026-12-27');
      tab.store.savePreferencesSnapshot({
        wpm: 450,
        theme: 'slate',
        font: 'sans',
        fontSize: '46px',
        orpColor: '#f59e0b',
        edgeTapZones: true
      });
      check('streak-persists', tab.store.getStreakMeta(), { count: 5, lastReadDate: '2026-12-27' });
      check('edge-tap-persists', tab.store.loadPreferences('2026-12-27').edgeTapZones, true);
    });
  } finally {
    IDBObjectStore.prototype.put = realPut;
    restoreLocalStorage();
    restoreIndexedDB();
    realIndexedDB.deleteDatabase(TEST_DB);
  }

  return results;
}
