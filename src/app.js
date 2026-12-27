/**
 * Odak RSVP Application Orchestrator
 * Wires core engines, IndexedDB storage, and virtual full-text UI.
 */

import {
  trLower,
  trUpper,
  escapeHtml,
  repairBrokenTokens,
  cleanTocTitleText,
  isDecimalOrAbbreviation,
  tokenizeText,
  countWords,
  computeQuoteFlags
} from './core/turkish-text.js';

import { extractChaptersFromPlainText } from './core/toc-detector.js';

import {
  PARSER_VERSION,
  parsePdfArrayBuffer,
  parseDocxArrayBuffer,
  parseEpubArrayBuffer,
  parseTxtString
} from './core/pdf-extractor.js';

import {
  splitPreTokenizedWords,
  calculateOrp,
  findSentenceStartIndex,
  computeWordDelayMs,
  getCurrentPageNumber,
  getPrevCurrentNextChapter,
  createActiveReadingTimer,
  computeCompletionStats,
  isReaderShortcutAllowed,
  buildShareText,
  computePacerNextWpm
} from './core/rsvp-engine.js';

import {
  INITIAL_SAMPLE_TEXTS,
  findLastReadBook,
  pickUntitledName,
  filterLibraryBooks,
  computeDailyGoalProgress,
  serializeLibraryBackup,
  parseLibraryBackup,
  mergeLibraryBackup,
  createUniqueId,
  shouldRemindBackup,
  createBookStore
} from './storage/book-store.js';

import { createVirtualFullTextRenderer } from './ui/fulltext-virtual.js';
import { exportBookmarkCardPng } from './ui/quote-card.js';

const THEME_META_COLORS = {
  slate: '#121214',
  navy: '#0b1324',
  sage: '#151d18',
  espresso: '#1a1412',
  oled: '#000000',
  sepia: '#f7f1e5',
  light: '#f8fafc'
};

const THEME_RECOMMENDED_ORP = {
  slate: { color: '#f59e0b', name: 'Kehribar' },
  navy: { color: '#f59e0b', name: 'Kehribar' },
  sage: { color: '#e05e43', name: 'Kiremit Kırmızı' },
  espresso: { color: '#f59e0b', name: 'Kehribar' },
  sepia: { color: '#e05e43', name: 'Kiremit Kırmızı' },
  oled: { color: '#f59e0b', name: 'Kehribar' },
  light: { color: '#e05e43', name: 'Kiremit Kırmızı' }
};

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const CALIBRATION_SAMPLE_WORDS = (
  'Hızlı okuma, göz kaslarının satırlar üzerinde gereksiz sıçramalar yapmasını azaltarak kelimeleri doğrudan odak noktasında yakalama tekniğidir. ' +
  'Beynimiz aslında tek tek harflerden ziyade kelime kalıplarını bütüncül olarak çok daha yüksek bir hızda işleyebilir. ' +
  'Buradaki temel hedef yalnızca hızlanmak değil, ritmik duraklamalar eşliğinde anlamayı ve odaklanmayı aynı anda güçlendirmektir.'
).split(/\s+/);

function getLocalDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const AppState = {
  books: [],
  bookmarks: [],
  activeBook: null,
  words: [],
  quoteFlags: [],
  currentIndex: 0,
  isPlaying: false,
  showingHeadingCard: false,
  activeHeadingObj: null,
  etaMode: 'chapter',
  timerId: null,
  countdownTimerId: null,
  uploadedFileContent: null,
  uploadedFileWords: null,
  uploadedSourceType: null,
  autoFilledTitle: '',
  wpm: 450,
  theme: 'slate',
  font: 'sans',
  fontSize: '46px',
  orpColor: '#f59e0b',
  smartPdfClean: true,
  dynamicLength: true,
  punctuationPause: true,
  warmTint: false,
  rampUp: true,
  pausedContext: true,
  eyeBreak: true,
  pacerMode: false,
  pacerBaseWpm: null,
  pacerLastStepIndex: 0,
  dailyWordGoal: 1000,
  librarySearchQuery: '',
  libraryFilterStatus: 'all',
  playBurstWordCount: 0,
  reticleVisible: true,
  WORDS_PER_PAGE: 250,
  sessionWordsCount: 0,
  todayDateStr: getLocalDateStr(),
  todayWordsRead: 0
};

const activeReadingTimer = createActiveReadingTimer();
const bookStore = createBookStore();

const elements = {
  viewLibrary: document.getElementById('view-library'),
  viewAdd: document.getElementById('view-add'),
  viewBookmarks: document.getElementById('view-bookmarks'),
  viewSettings: document.getElementById('view-settings'),
  viewReader: document.getElementById('view-reader'),
  bottomNav: document.getElementById('bottom-nav'),
  warmTintOverlay: document.getElementById('warm-tint-overlay'),
  appToast: document.getElementById('app-toast'),
  toastIcon: document.getElementById('toast-icon'),
  toastMsg: document.getElementById('toast-msg'),

  tabLibrary: document.getElementById('tab-library'),
  tabAdd: document.getElementById('tab-add'),
  tabBookmarks: document.getElementById('tab-bookmarks'),
  tabSettings: document.getElementById('tab-settings'),

  libraryList: document.getElementById('library-list'),
  libraryEmpty: document.getElementById('library-empty'),
  libraryFilterBar: document.getElementById('library-filter-bar'),
  librarySearchInput: document.getElementById('library-search-input'),
  btnClearLibrarySearch: document.getElementById('btn-clear-library-search'),
  libraryNoMatch: document.getElementById('library-no-match'),
  btnResetLibraryFilter: document.getElementById('btn-reset-library-filter'),
  btnQuickSample: document.getElementById('btn-quick-sample'),
  btnEmptyAdd: document.getElementById('btn-empty-add'),

  bookmarksList: document.getElementById('bookmarks-list'),
  bookmarksEmpty: document.getElementById('bookmarks-empty'),

  statsDailyWords: document.getElementById('stats-daily-words'),
  statsTimeSaved: document.getElementById('stats-time-saved'),
  statsSpeedBadge: document.getElementById('stats-speed-badge'),
  statsGoalLabel: document.getElementById('stats-goal-label'),
  statsGoalFill: document.getElementById('stats-goal-fill'),
  quickResumeCard: document.getElementById('quick-resume-card'),
  quickResumeLabel: document.getElementById('quick-resume-label'),
  quickResumeTitle: document.getElementById('quick-resume-title'),
  quickResumePercent: document.getElementById('quick-resume-percent'),
  btnQuickResume: document.getElementById('btn-quick-resume'),
  quickResumeBtnText: document.getElementById('quick-resume-btn-text'),

  dropZone: document.getElementById('drop-zone'),
  uploadedFileSummary: document.getElementById('uploaded-file-summary'),
  uploadedFileBadge: document.getElementById('uploaded-file-badge'),
  uploadedFileName: document.getElementById('uploaded-file-name'),
  uploadedFileMeta: document.getElementById('uploaded-file-meta'),
  btnClearUploadedFile: document.getElementById('btn-clear-uploaded-file'),
  manualTextWrapper: document.getElementById('manual-text-wrapper'),
  inputTitle: document.getElementById('input-title'),
  inputContent: document.getElementById('input-content'),
  inputPdfFile: document.getElementById('input-pdf-file'),
  inputEpubFile: document.getElementById('input-epub-file'),
  inputDocxFile: document.getElementById('input-docx-file'),
  inputTxtFile: document.getElementById('input-txt-file'),
  inputIsEphemeral: document.getElementById('input-is-ephemeral'),
  wordCountPreview: document.getElementById('word-count-preview'),
  btnAddSave: document.getElementById('btn-save-and-read'),
  addLoading: document.getElementById('add-loading'),
  addLoadingText: document.getElementById('add-loading-text'),

  settingsWpmSlider: document.getElementById('settings-wpm-slider'),
  settingsWpmLabel: document.getElementById('settings-wpm-label'),
  btnOpenCalibration: document.getElementById('btn-open-calibration'),
  settingSmartPdfClean: document.getElementById('setting-smart-pdf-clean'),
  settingDynamicLength: document.getElementById('setting-dynamic-length'),
  settingPunctuationPause: document.getElementById('setting-punctuation-pause'),
  settingWarmTint: document.getElementById('setting-warm-tint'),
  settingRampUp: document.getElementById('setting-ramp-up'),
  settingPacerMode: document.getElementById('setting-pacer-mode'),
  settingPausedContext: document.getElementById('setting-paused-context'),
  settingEyeBreak: document.getElementById('setting-eye-break'),
  pausedContextSentence: document.getElementById('paused-context-sentence'),
  btnInstallPwa: document.getElementById('btn-install-pwa'),
  btnExportBackup: document.getElementById('btn-export-backup'),
  btnImportBackup: document.getElementById('btn-import-backup'),
  inputBackupFile: document.getElementById('input-backup-file'),
  backupLastLabel: document.getElementById('backup-last-label'),
  btnClearData: document.getElementById('btn-clear-data'),
  resetConfirmBox: document.getElementById('reset-confirm-box'),
  btnConfirmDeleteYes: document.getElementById('btn-confirm-delete-yes'),
  btnConfirmDeleteNo: document.getElementById('btn-confirm-delete-no'),

  readerTopBar: document.getElementById('reader-topbar'),
  readerControls: document.getElementById('reader-controls'),
  readerProgressFill: document.getElementById('reader-progress-fill'),
  readerChapterTicks: document.getElementById('reader-chapter-ticks'),
  readerStatsWord: document.getElementById('reader-stats-word'),
  readerStatsWpm: document.getElementById('reader-stats-wpm'),
  readerPageBadge: document.getElementById('reader-page-badge'),
  readerEtaBadge: document.getElementById('reader-eta-badge'),

  pausedStageFooter: document.getElementById('paused-stage-footer'),
  readerPausedPill: document.getElementById('reader-paused-pill'),
  pausedPillText: document.getElementById('paused-pill-text'),
  btnPrevSection: document.getElementById('btn-prev-section'),
  prevSectionLabel: document.getElementById('prev-section-label'),
  btnSkipSection: document.getElementById('btn-skip-section'),
  skipSectionLabel: document.getElementById('skip-section-label'),

  readerCurrentSectionTag: document.getElementById('reader-current-section-tag'),
  readerQuoteBadge: document.getElementById('reader-quote-badge'),
  btnReaderBack: document.getElementById('btn-reader-back'),
  btnOpenToc: document.getElementById('btn-open-toc'),
  btnOpenFulltext: document.getElementById('btn-open-fulltext'),
  btnSaveBookmark: document.getElementById('btn-save-bookmark'),
  bookmarkIconWrap: document.getElementById('bookmark-icon-wrap'),
  bookmarkStatusLabel: document.getElementById('bookmark-status-label'),
  btnReaderSettingsTrigger: document.getElementById('btn-reader-settings-trigger'),
  readerStage: document.getElementById('reader-stage'),
  cleanCountdown: document.getElementById('clean-countdown'),
  cleanCountdownVal: document.getElementById('clean-countdown-val'),
  btnCancelCountdown: document.getElementById('btn-cancel-countdown'),

  stageWordMode: document.getElementById('stage-word-mode'),
  stageHeadingMode: document.getElementById('stage-heading-mode'),
  headingCardKicker: document.getElementById('heading-card-kicker'),
  headingCardTitle: document.getElementById('heading-card-title'),
  headingCardSubtitle: document.getElementById('heading-card-subtitle'),

  orpDisplay: document.getElementById('orp-display'),
  orpLeft: document.getElementById('orp-left'),
  orpCenter: document.getElementById('orp-center'),
  orpRight: document.getElementById('orp-right'),
  reticleTop: document.getElementById('reticle-top'),
  reticleBottom: document.getElementById('reticle-bottom'),

  btnPlayToggle: document.getElementById('btn-play-toggle'),
  iconPlay: document.getElementById('icon-play'),
  iconPause: document.getElementById('icon-pause'),
  btnRewindSentence: document.getElementById('btn-rewind-sentence'),
  btnStepBack10: document.getElementById('btn-step-back-10'),
  btnStepBack1: document.getElementById('btn-step-back-1'),
  btnStepFwd1: document.getElementById('btn-step-fwd-1'),
  btnStepFwd10: document.getElementById('btn-step-fwd-10'),

  tocModal: document.getElementById('toc-modal'),
  tocList: document.getElementById('toc-list'),
  btnCloseToc: document.getElementById('btn-close-toc'),

  fulltextModal: document.getElementById('fulltext-modal'),
  fulltextTitle: document.getElementById('fulltext-title'),
  fulltextScrollRoot: document.getElementById('fulltext-scroll-root'),
  fulltextContent: document.getElementById('fulltext-content'),
  btnCloseFulltext: document.getElementById('btn-close-fulltext'),

  completionModal: document.getElementById('completion-modal'),
  completionBookTitle: document.getElementById('completion-book-title'),
  completionTime: document.getElementById('completion-time'),
  completionSpeed: document.getElementById('completion-speed'),
  completionSaved: document.getElementById('completion-saved'),
  shareCopyText: document.getElementById('share-copy-text'),
  btnCopyShare: document.getElementById('btn-copy-share'),
  shareBtnLabel: document.getElementById('share-btn-label'),
  btnCompletionRestart: document.getElementById('btn-completion-restart'),
  btnCompletionHome: document.getElementById('btn-completion-home'),

  calibrationModal: document.getElementById('calibration-modal'),
  btnCloseCalibration: document.getElementById('btn-close-calibration'),
  calOrpLeft: document.getElementById('cal-orp-left'),
  calOrpCenter: document.getElementById('cal-orp-center'),
  calOrpRight: document.getElementById('cal-orp-right'),
  calWpmLabel: document.getElementById('cal-wpm-label'),
  calWpmSlider: document.getElementById('cal-wpm-slider'),
  btnCalSlower: document.getElementById('btn-cal-slower'),
  btnCalFaster: document.getElementById('btn-cal-faster'),
  btnCalToggle: document.getElementById('btn-cal-toggle'),
  btnCalApply: document.getElementById('btn-cal-apply'),

  readerSettingsModal: document.getElementById('reader-settings-modal'),
  readerSettingsBackdrop: document.getElementById('reader-settings-backdrop'),
  btnCloseSettingsModal: document.getElementById('btn-close-settings-modal'),
  modalWpmSlider: document.getElementById('modal-wpm-slider'),
  modalWpmValue: document.getElementById('modal-wpm-value')
};

let deferredInstallPrompt = null;
let toastTimeout = null;
function showToast(msg, icon = 'ℹ️', duration = 3000) {
  if (!elements.appToast) return;
  elements.toastIcon.textContent = icon;
  elements.toastMsg.textContent = msg;
  elements.appToast.classList.remove('hidden');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    elements.appToast.classList.add('hidden');
  }, duration);
}

function recordWordRead() {
  const localToday = getLocalDateStr();
  if (AppState.todayDateStr !== localToday) {
    AppState.todayDateStr = localToday;
    AppState.todayWordsRead = 0;
  }
  AppState.todayWordsRead++;
  AppState.sessionWordsCount++;
  bookStore.scheduleStatsSave(AppState.todayDateStr, AppState.todayWordsRead);
  updateStatsBanner();
}

function updateStatsBanner() {
  elements.statsDailyWords.textContent = AppState.todayWordsRead.toLocaleString('tr-TR');
  elements.statsSpeedBadge.textContent = AppState.wpm;

  const goalStats = computeDailyGoalProgress(AppState.todayWordsRead, AppState.dailyWordGoal);
  if (elements.statsGoalLabel) {
    elements.statsGoalLabel.textContent = goalStats.reached
      ? `${goalStats.wordsRead.toLocaleString('tr-TR')} / ${goalStats.goalWords.toLocaleString('tr-TR')} (%100 ✓)`
      : `${goalStats.wordsRead.toLocaleString('tr-TR')} / ${goalStats.goalWords.toLocaleString('tr-TR')} (%${goalStats.percent})`;
  }
  if (elements.statsGoalFill) {
    elements.statsGoalFill.style.width = `${goalStats.percent}%`;
    elements.statsGoalFill.classList.toggle('bg-emerald-400', goalStats.reached);
    elements.statsGoalFill.classList.toggle('bg-[var(--orp-color)]', !goalStats.reached);
  }

  const words = AppState.todayWordsRead;
  if (words === 0) {
    elements.statsTimeSaved.textContent = `Bugün henüz okuma yapmadınız · Hedef: ${AppState.wpm} WPM`;
    return;
  }

  const multiplier = (AppState.wpm / 200).toFixed(1);
  if (AppState.wpm > 200) {
    const standardMinutes = words / 200;
    const rsvpMinutes = words / AppState.wpm;
    const savedMinutes = Math.max(0, standardMinutes - rsvpMinutes);
    elements.statsTimeSaved.textContent = `Normal okumadan ${multiplier} kat hızlı · ~${savedMinutes.toFixed(1)} dk kazandınız ⚡`;
  } else {
    elements.statsTimeSaved.textContent = `Bugün ${words.toLocaleString('tr-TR')} kelime okudunuz (${multiplier}x tempo)`;
  }
}

function setDailyWordGoal(goalValue) {
  const safeGoal = Math.max(100, Math.min(50000, Math.round(Number(goalValue) || 1000)));
  AppState.dailyWordGoal = safeGoal;
  document.querySelectorAll('.daily-goal-btn').forEach(btn => {
    const btnGoal = parseInt(btn.dataset.goal, 10);
    if (btnGoal === safeGoal) {
      btn.classList.add('border-[var(--text-main)]', 'bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'font-semibold');
      btn.classList.remove('border-[var(--card-border)]', 'font-medium');
    } else {
      btn.classList.remove('border-[var(--text-main)]', 'bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'font-semibold');
      btn.classList.add('border-[var(--card-border)]', 'font-medium');
    }
  });
  updateStatsBanner();
  bookStore.savePreferencesSnapshot(AppState);
}

function updateOrpRecommendationUI() {
  const rec = THEME_RECOMMENDED_ORP[AppState.theme] || THEME_RECOMMENDED_ORP.slate;
  document.querySelectorAll('.rec-star-badge').forEach(star => {
    if (star.dataset.starColor === rec.color) {
      star.classList.remove('hidden');
    } else {
      star.classList.add('hidden');
    }
  });

  document.querySelectorAll('.orp-rec-desc-text').forEach(desc => {
    desc.innerHTML = `Seçili arka plan rengine tavsiye edilen odak rengi: <strong class="text-[var(--text-main)]">${rec.name}</strong>`;
  });
}

function applyTheme(themeName) {
  AppState.theme = themeName;
  document.body.className = `theme-${themeName} min-h-screen flex flex-col items-center justify-start overflow-x-hidden antialiased`;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && THEME_META_COLORS[themeName]) {
    themeMeta.setAttribute('content', THEME_META_COLORS[themeName]);
  }

  document.querySelectorAll('.theme-choice-btn').forEach(btn => {
    if (btn.dataset.theme === themeName) {
      btn.classList.add('ring-2', 'ring-[var(--text-main)]');
    } else {
      btn.classList.remove('ring-2', 'ring-[var(--text-main)]');
    }
  });

  updateOrpRecommendationUI();
  bookStore.savePreferencesSnapshot(AppState);
}

function applyFont(fontName) {
  AppState.font = fontName;
  elements.orpDisplay.classList.remove('font-sans-mode', 'font-lexend-mode', 'font-serif-mode', 'font-mono-mode');
  elements.orpDisplay.classList.add(`font-${fontName}-mode`);

  document.querySelectorAll('.font-choice-btn').forEach(btn => {
    if (btn.dataset.font === fontName) {
      btn.classList.add('bg-[var(--text-main)]', 'text-[var(--bg-color)]');
      btn.classList.remove('border-[var(--card-border)]');
    } else {
      btn.classList.remove('bg-[var(--text-main)]', 'text-[var(--bg-color)]');
      btn.classList.add('border-[var(--card-border)]');
    }
  });
  bookStore.savePreferencesSnapshot(AppState);
}

function applyFontSize(sizeStr) {
  AppState.fontSize = sizeStr;
  document.documentElement.style.setProperty('--orp-font-size', sizeStr);

  document.querySelectorAll('.size-choice-btn').forEach(btn => {
    if (btn.dataset.size === sizeStr) {
      btn.classList.add('bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'font-semibold');
      btn.classList.remove('border-[var(--card-border)]', 'font-medium');
    } else {
      btn.classList.remove('bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'font-semibold');
      btn.classList.add('border-[var(--card-border)]', 'font-medium');
    }
  });
  bookStore.savePreferencesSnapshot(AppState);
}

function applyOrpColor(colorHex) {
  AppState.orpColor = colorHex;
  const targetEl = document.body || document.documentElement;
  if (document.body) {
    document.documentElement.style.removeProperty('--orp-color');
  }
  if (colorHex === 'monochrome' || colorHex === 'none') {
    targetEl.style.setProperty('--orp-color', 'var(--text-main)');
  } else {
    targetEl.style.setProperty('--orp-color', colorHex);
  }

  document.querySelectorAll('.orp-color-btn').forEach(btn => {
    if (btn.dataset.color === colorHex) {
      btn.classList.add('orp-active');
    } else {
      btn.classList.remove('orp-active');
    }
  });
  bookStore.savePreferencesSnapshot(AppState);
}

function applyWarmTint(enable) {
  AppState.warmTint = enable;
  elements.settingWarmTint.checked = enable;
  if (enable) {
    elements.warmTintOverlay.classList.add('active');
  } else {
    elements.warmTintOverlay.classList.remove('active');
  }
  bookStore.savePreferencesSnapshot(AppState);
}

function setWpm(newWpm, fromPacer = false) {
  AppState.wpm = Math.max(100, Math.min(1000, newWpm));
  if (!fromPacer) {
    AppState.pacerLastStepIndex = Math.floor(activeReadingTimer.getElapsedMs() / 60000);
    // The reader chose this speed themselves, so it is the new base for the Pacer
    AppState.pacerBaseWpm = null;
  }
  elements.settingsWpmSlider.value = AppState.wpm;
  elements.settingsWpmLabel.textContent = `${AppState.wpm} WPM`;
  elements.modalWpmSlider.value = AppState.wpm;
  elements.modalWpmValue.textContent = `${AppState.wpm} WPM`;
  elements.readerStatsWpm.textContent = `${AppState.wpm} WPM`;
  updateEtaDisplay();
  updateStatsBanner();
  bookStore.savePreferencesSnapshot(AppState);
}

function switchTab(tabId) {
  elements.viewLibrary.classList.add('hidden');
  elements.viewAdd.classList.add('hidden');
  elements.viewBookmarks.classList.add('hidden');
  elements.viewSettings.classList.add('hidden');
  elements.viewReader.classList.add('hidden');
  elements.bottomNav.classList.remove('hidden');

  const tabs = [elements.tabLibrary, elements.tabAdd, elements.tabBookmarks, elements.tabSettings];
  tabs.forEach(btn => {
    btn.classList.remove('text-[var(--text-main)]');
    btn.classList.add('text-[var(--text-muted)]');
  });

  if (tabId === 'library') {
    elements.viewLibrary.classList.remove('hidden');
    elements.tabLibrary.classList.remove('text-[var(--text-muted)]');
    elements.tabLibrary.classList.add('text-[var(--text-main)]');
    renderLibrary();
  } else if (tabId === 'add') {
    elements.viewAdd.classList.remove('hidden');
    elements.tabAdd.classList.remove('text-[var(--text-muted)]');
    elements.tabAdd.classList.add('text-[var(--text-main)]');
  } else if (tabId === 'bookmarks') {
    elements.viewBookmarks.classList.remove('hidden');
    elements.tabBookmarks.classList.remove('text-[var(--text-muted)]');
    elements.tabBookmarks.classList.add('text-[var(--text-main)]');
    renderBookmarks();
  } else if (tabId === 'settings') {
    elements.viewSettings.classList.remove('hidden');
    elements.tabSettings.classList.remove('text-[var(--text-muted)]');
    elements.tabSettings.classList.add('text-[var(--text-main)]');
  }
}

function renderLibrary() {
  elements.libraryList.innerHTML = '';
  const count = AppState.books.length;
  updateStatsBanner();

  if (count === 0) {
    elements.libraryEmpty.classList.remove('hidden');
    elements.libraryList.classList.add('hidden');
    elements.quickResumeCard.classList.add('hidden');
    if (elements.libraryFilterBar) elements.libraryFilterBar.classList.add('hidden');
    if (elements.libraryNoMatch) elements.libraryNoMatch.classList.add('hidden');
    return;
  }

  elements.libraryEmpty.classList.add('hidden');
  if (elements.libraryFilterBar) elements.libraryFilterBar.classList.remove('hidden');

  document.querySelectorAll('.library-filter-btn').forEach(btn => {
    const isActive = btn.dataset.filter === AppState.libraryFilterStatus;
    if (isActive) {
      btn.classList.add('bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'border-[var(--text-main)]');
      btn.classList.remove('bg-[var(--card-bg)]', 'text-[var(--text-muted)]', 'border-[var(--card-border)]');
    } else {
      btn.classList.remove('bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'border-[var(--text-main)]');
      btn.classList.add('bg-[var(--card-bg)]', 'text-[var(--text-muted)]', 'border-[var(--card-border)]');
    }
  });
  if (elements.btnClearLibrarySearch) {
    elements.btnClearLibrarySearch.classList.toggle('hidden', !AppState.librarySearchQuery);
  }

  const lastActiveBook = findLastReadBook(AppState.books);
  if (lastActiveBook && lastActiveBook.totalWords > 0) {
    const hasProgress = (lastActiveBook.progressIndex || 0) > 0;
    const percent = Math.min(100, Math.round(((lastActiveBook.progressIndex || 0) / lastActiveBook.totalWords) * 100));
    elements.quickResumeTitle.textContent = (lastActiveBook.isEphemeral ? '🔒 ' : '') + (lastActiveBook.title || 'Adsız metin');
    elements.quickResumePercent.textContent = hasProgress ? `%${percent}` : 'Yeni';
    if (elements.quickResumeLabel) {
      elements.quickResumeLabel.textContent = hasProgress ? 'Kaldığın Yerden Devam Et' : 'Okumaya Başla';
    }
    if (elements.quickResumeBtnText) {
      elements.quickResumeBtnText.textContent = hasProgress ? 'Cümle Başından Devam Et (3 sn)' : 'Okumaya Başla';
    }
    elements.quickResumeCard.classList.remove('hidden');
  } else {
    elements.quickResumeCard.classList.add('hidden');
  }

  const filteredBooks = filterLibraryBooks(AppState.books, {
    query: AppState.librarySearchQuery,
    status: AppState.libraryFilterStatus
  });

  if (filteredBooks.length === 0) {
    elements.libraryList.classList.add('hidden');
    if (elements.libraryNoMatch) elements.libraryNoMatch.classList.remove('hidden');
    return;
  }

  if (elements.libraryNoMatch) elements.libraryNoMatch.classList.add('hidden');
  elements.libraryList.classList.remove('hidden');

  filteredBooks.forEach(book => {
    const percent = book.totalWords > 0
      ? Math.min(100, Math.round((book.progressIndex / book.totalWords) * 100))
      : 0;
    const chapterCount = book.chapters ? book.chapters.length : 0;
    const isOutdatedParser =
      !String(book.id || '').startsWith('sample-') &&
      Array.isArray(book.pageBreakIndices) &&
      book.pageBreakIndices.length > 0 &&
      (book.parserVersion || 1) < PARSER_VERSION;

    const card = document.createElement('div');
    card.className = 'p-4 rounded-2xl bg-[var(--card-bg)] border border-[var(--card-border)] hover:border-neutral-700 transition cursor-pointer';

    card.innerHTML = `
      <div class="flex items-start justify-between">
        <div class="flex-1 min-w-0 pr-2">
          <div class="card-title-row flex items-center gap-1.5">
            ${book.isEphemeral ? '<span class="text-[10px] text-amber-400" title="Gizli / Yalnızca Bellekte">🔒</span>' : ''}
            <h3 class="text-sm font-semibold text-[var(--text-main)] truncate">${escapeHtml(book.title || 'Adsız metin')}</h3>
          </div>
          <div class="card-rename-row hidden mt-1 flex items-center gap-1.5">
            <input type="text" class="rename-book-input flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[var(--bg-color)] border border-[var(--card-border)] focus:border-[var(--orp-color)] text-xs text-[var(--text-main)] focus:outline-none" />
            <button type="button" class="btn-rename-save px-2.5 py-1 rounded-lg bg-[var(--orp-color)] text-black text-[10px] font-semibold shrink-0">Kaydet</button>
            <button type="button" class="btn-rename-cancel px-2 py-1 rounded-lg border border-[var(--card-border)] text-[10px] text-[var(--text-muted)] shrink-0">İptal</button>
          </div>
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[11px] text-[var(--text-muted)]">
            <span>${book.totalWords.toLocaleString('tr-TR')} kelime</span>
            <span>•</span>
            <span>%${percent} okundu</span>
            ${chapterCount > 0 ? `<span>•</span><span class="text-[var(--orp-color)] font-medium">${chapterCount} başlık</span>` : ''}
          </div>
          ${isOutdatedParser ? '<div class="mt-1 text-[10px] text-[var(--text-muted)] opacity-80">Eski sürümle işlendi · daha temiz sonuç için yeniden yükleyin</div>' : ''}
        </div>
        <div class="flex items-center gap-0.5 shrink-0">
          <button type="button" class="btn-rename-book p-1.5 text-neutral-500 hover:text-[var(--text-main)] transition" title="İsmi Düzenle" data-id="${escapeHtml(book.id)}">
            <svg class="w-3.5 h-3.5 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
          </button>
          <button type="button" class="btn-delete-book p-1.5 text-neutral-600 hover:text-red-400 transition" title="Sil" data-id="${escapeHtml(book.id)}">
            <svg class="w-4 h-4 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
          </button>
        </div>
      </div>
      <div class="w-full h-1 bg-neutral-900 rounded-full mt-3 overflow-hidden">
        <div class="h-full bg-[var(--text-main)] rounded-full opacity-60" style="width: ${percent}%;"></div>
      </div>
    `;

    const titleRow = card.querySelector('.card-title-row');
    const renameRow = card.querySelector('.card-rename-row');
    const renameInput = card.querySelector('.rename-book-input');
    const btnRenameSave = card.querySelector('.btn-rename-save');
    const btnRenameCancel = card.querySelector('.btn-rename-cancel');

    const closeRenameUI = () => {
      renameRow.classList.add('hidden');
      titleRow.classList.remove('hidden');
    };

    const commitRename = () => {
      const nextTitle = (renameInput.value || '').trim();
      if (!nextTitle) {
        showToast('Metin adı boş bırakılamaz.', '⚠️', 2200);
        renameInput.focus();
        return;
      }
      if (isDuplicateBookTitle(nextTitle, book.id)) {
        showToast('Bu isimde başka bir metin zaten mevcut.', '⚠️', 2500);
        renameInput.focus();
        return;
      }
      if (nextTitle !== book.title) {
        book.title = nextTitle;
        let bmUpdated = false;
        AppState.bookmarks.forEach(bm => {
          if (bm.bookId === book.id) {
            bm.bookTitle = nextTitle;
            bmUpdated = true;
          }
        });
        void bookStore.persistBooksNow(AppState.books);
        if (bmUpdated) {
          void bookStore.persistBookmarksNow(AppState.bookmarks);
          renderBookmarks();
        }
        showToast('Metin adı güncellendi', '✏️', 2000);
      }
      renderLibrary();
    };

    card.addEventListener('click', (e) => {
      if (e.target.closest('.btn-delete-book, .btn-rename-book, .card-rename-row')) return;
      openReader(book, null, false, false);
    });

    card.querySelector('.btn-rename-book').addEventListener('click', (e) => {
      e.stopPropagation();
      titleRow.classList.add('hidden');
      renameRow.classList.remove('hidden');
      renameInput.value = book.title || '';
      renameInput.focus();
      renameInput.select();
    });

    btnRenameSave.addEventListener('click', (e) => {
      e.stopPropagation();
      commitRename();
    });

    btnRenameCancel.addEventListener('click', (e) => {
      e.stopPropagation();
      closeRenameUI();
    });

    renameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitRename();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeRenameUI();
      }
    });

    card.querySelector('.btn-delete-book').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteBook(book.id);
    });

    elements.libraryList.appendChild(card);
  });
}

function deleteBook(id) {
  AppState.books = AppState.books.filter(b => b.id !== id);
  void bookStore.persistBooksNow(AppState.books);
  renderLibrary();
  showToast('Metin silindi', '🗑️', 2000);
}

function renderBookmarks() {
  elements.bookmarksList.innerHTML = '';
  if (!AppState.bookmarks || AppState.bookmarks.length === 0) {
    elements.bookmarksEmpty.classList.remove('hidden');
    elements.bookmarksList.classList.add('hidden');
    return;
  }

  elements.bookmarksEmpty.classList.add('hidden');
  elements.bookmarksList.classList.remove('hidden');

  AppState.bookmarks.forEach(bm => {
    const noteText = typeof bm.note === 'string' ? bm.note.trim() : '';
    const card = document.createElement('div');
    card.className = 'p-4 rounded-2xl bg-[var(--card-bg)] border border-[var(--card-border)] space-y-2.5';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--text-muted)]">
        <span class="flex-1 min-w-0 truncate font-sans font-semibold text-[var(--orp-color)]">${escapeHtml(bm.bookTitle)} ${bm.chapterTitle ? '· ' + escapeHtml(bm.chapterTitle) : ''}</span>
        <span class="shrink-0">Sayfa ${bm.page}</span>
      </div>
      <p class="text-xs text-[var(--text-main)] font-serif-mode italic leading-relaxed">
        “${escapeHtml(bm.sentence)}”
      </p>
      ${noteText ? `<div class="bm-note-display pl-2.5 py-1 border-l-2 border-[var(--orp-color)] text-[11px] text-[var(--text-muted)] leading-snug whitespace-pre-wrap">${escapeHtml(noteText)}</div>` : ''}
      <div class="bm-note-editor hidden space-y-1.5 pt-1">
        <textarea rows="2" maxlength="400" class="bm-note-input w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-color)] border border-[var(--card-border)] focus:border-[var(--orp-color)] text-[11px] text-[var(--text-main)] focus:outline-none resize-none placeholder:text-neutral-500" placeholder="Bu alıntıyla ilgili kısa notunuz..."></textarea>
        <div class="flex justify-end gap-1.5">
          <button type="button" class="btn-bm-note-cancel px-2.5 py-1 rounded-lg border border-[var(--card-border)] text-[10px] text-[var(--text-muted)]">İptal</button>
          <button type="button" class="btn-bm-note-save px-2.5 py-1 rounded-lg bg-[var(--orp-color)] text-black text-[10px] font-semibold">Kaydet</button>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button type="button" class="btn-bm-jump px-3 py-1 rounded-lg bg-[var(--text-main)] text-[var(--bg-color)] text-[10px] font-semibold hover:opacity-90 transition">
          Buradan Oku
        </button>
        <div class="flex items-center gap-1.5">
          <button type="button" class="btn-bm-note px-2 py-1 rounded-lg border border-[var(--card-border)] text-[10px] text-[var(--text-muted)] hover:text-[var(--text-main)] transition">
            ${noteText ? 'Notu Düzenle' : 'Not Ekle'}
          </button>
          <button type="button" class="btn-bm-card px-2 py-1 rounded-lg border border-[var(--card-border)] text-[10px] text-[var(--text-muted)] hover:text-[var(--orp-color)] transition" title="Görsel Kart Olarak İndir (PNG)">
            Kart
          </button>
          <button type="button" class="btn-bm-copy px-2 py-1 rounded-lg border border-[var(--card-border)] text-[10px] text-[var(--text-muted)] hover:text-[var(--text-main)] transition">
            Kopyala
          </button>
          <button type="button" class="btn-bm-del p-1 text-neutral-500 hover:text-red-400 transition" title="Sil">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
          </button>
        </div>
      </div>
    `;

    const noteEditor = card.querySelector('.bm-note-editor');
    const noteInput = card.querySelector('.bm-note-input');
    const noteSaveBtn = card.querySelector('.btn-bm-note-save');
    const noteCancelBtn = card.querySelector('.btn-bm-note-cancel');

    card.querySelector('.btn-bm-note').addEventListener('click', () => {
      noteEditor.classList.toggle('hidden');
      if (!noteEditor.classList.contains('hidden')) {
        noteInput.value = bm.note || '';
        noteInput.focus();
      }
    });

    noteCancelBtn.addEventListener('click', () => {
      noteEditor.classList.add('hidden');
    });

    noteSaveBtn.addEventListener('click', () => {
      bm.note = (noteInput.value || '').trim();
      void bookStore.persistBookmarksNow(AppState.bookmarks);
      renderBookmarks();
      showToast(bm.note ? 'Not kaydedildi' : 'Not temizlendi', '📝', 1800);
    });

    card.querySelector('.btn-bm-card').addEventListener('click', () => {
      exportBookmarkCardPng(bm, { theme: AppState.theme, orpColor: AppState.orpColor });
      showToast('Görsel alıntı kartı indirildi', '🖼️', 2200);
    });

    card.querySelector('.btn-bm-jump').addEventListener('click', () => {
      const targetBook = AppState.books.find(b => b.id === bm.bookId);
      if (targetBook) {
        openReader(targetBook, bm.wordIndex, false, false);
      } else {
        showToast('Bu kitaba ait metin kitaplıktan silinmiş.', '⚠️', 2500);
      }
    });

    card.querySelector('.btn-bm-copy').addEventListener('click', () => {
      const baseCopy = `“${bm.sentence}” — ${bm.bookTitle} (Sayfa ${bm.page})`;
      const copyStr = bm.note ? `${baseCopy}\nNot: ${bm.note}` : baseCopy;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(copyStr);
      }
      showToast('Alıntı panoya kopyalandı', '📋', 2000);
    });

    card.querySelector('.btn-bm-del').addEventListener('click', () => {
      AppState.bookmarks = AppState.bookmarks.filter(x => x.id !== bm.id);
      void bookStore.persistBookmarksNow(AppState.bookmarks);
      renderBookmarks();
    });

    elements.bookmarksList.appendChild(card);
  });
}

function isDuplicateBookTitle(candidateTitle, excludeBookId = null) {
  const norm = trLower(String(candidateTitle || '').trim());
  if (!norm) return false;
  return AppState.books.some(b => b.id !== excludeBookId && trLower(String(b.title || '').trim()) === norm);
}

function findBookmarkForCurrentSentence() {
  const book = AppState.activeBook;
  if (!book || !AppState.words || AppState.words.length === 0) return { startIdx: 0, existing: null };
  const startIdx = findSentenceStartIndex(AppState.words, AppState.currentIndex, book.chapters || []);
  const existing = AppState.bookmarks.find(bm => bm.bookId === book.id && bm.wordIndex === startIdx) || null;
  return { startIdx, existing };
}

function updateBookmarkButtonUI() {
  const btn = elements.btnSaveBookmark;
  if (!btn) return;
  if (AppState.activeBook && AppState.activeBook.isEphemeral) {
    btn.classList.add('hidden');
    return;
  }
  btn.classList.remove('hidden');
  const { existing } = findBookmarkForCurrentSentence();
  const isSaved = Boolean(existing);

  if (elements.bookmarkIconWrap) {
    elements.bookmarkIconWrap.innerHTML = isSaved
      ? `<svg class="w-3.5 h-3.5 text-[var(--orp-color)]" fill="currentColor" viewBox="0 0 20 20"><path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z"></path></svg>`
      : `<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"></path></svg>`;
  }
  if (elements.bookmarkStatusLabel) {
    elements.bookmarkStatusLabel.textContent = isSaved ? 'Kaydedildi' : 'Kaydedilmedi';
  }
  if (isSaved) {
    btn.classList.add('border-[var(--orp-color)]/60', 'bg-[var(--orp-color)]/10', 'text-[var(--orp-color)]');
    btn.classList.remove('border-[var(--card-border)]', 'text-[var(--text-muted)]');
    btn.title = 'Kayıttan Kaldır';
  } else {
    btn.classList.remove('border-[var(--orp-color)]/60', 'bg-[var(--orp-color)]/10', 'text-[var(--orp-color)]');
    btn.classList.add('border-[var(--card-border)]', 'text-[var(--text-muted)]');
    btn.title = 'Bu Cümleyi Kaydet';
  }
}

function saveCurrentSentenceAsBookmark() {
  const book = AppState.activeBook;
  if (!book || !AppState.words || AppState.words.length === 0) return;
  if (book.isEphemeral) {
    showToast('Gizli belgelerde cümle kaydedilemez.', '🔒', 2000);
    return;
  }

  const { startIdx, existing } = findBookmarkForCurrentSentence();
  if (existing) {
    AppState.bookmarks = AppState.bookmarks.filter(bm => bm.id !== existing.id);
    void bookStore.persistBookmarksNow(AppState.bookmarks);
    updateBookmarkButtonUI();
    renderBookmarks();
    showToast('Cümle kaydı kaldırıldı', '🔖', 1800);
    return;
  }

  let endIdx = Math.max(startIdx, AppState.currentIndex);
  const maxLookahead = Math.min(AppState.words.length - 1, startIdx + 120);
  let reachedSentenceEnd = false;
  while (endIdx <= maxLookahead) {
    const w = AppState.words[endIdx];
    if (/[.!?…][”"’')]*$/.test(w) && !isDecimalOrAbbreviation(w)) {
      reachedSentenceEnd = true;
      break;
    }
    if (endIdx === maxLookahead) break;
    endIdx++;
  }

  let sentenceStr = AppState.words.slice(startIdx, endIdx + 1).join(' ');
  if (!reachedSentenceEnd && endIdx < AppState.words.length - 1) {
    sentenceStr = sentenceStr.replace(/[,;:\s]+$/, '') + '…';
  }
  const pageInfo = getCurrentPageNumber(AppState.currentIndex, book, AppState.WORDS_PER_PAGE);
  const { current } = getPrevCurrentNextChapter(AppState.currentIndex, book, AppState.activeHeadingObj);

  const newBm = {
    id: createUniqueId('bm'),
    bookId: book.id,
    bookTitle: book.title || 'Metin',
    chapterTitle: current ? cleanTocTitleText(current.title) : '',
    page: pageInfo.current,
    wordIndex: startIdx,
    sentence: sentenceStr
  };

  AppState.bookmarks.unshift(newBm);
  void bookStore.persistBookmarksNow(AppState.bookmarks);
  updateBookmarkButtonUI();
  renderBookmarks();

  const btn = elements.btnSaveBookmark;
  if (btn) {
    btn.classList.remove('bookmark-saved-anim');
    void btn.offsetWidth;
    btn.classList.add('bookmark-saved-anim');
    setTimeout(() => btn.classList.remove('bookmark-saved-anim'), 500);
  }
  showToast('Cümle Alıntılar sekmesine kaydedildi', '🔖', 2000);
}

function renderChapterTicks(book, totalWords) {
  if (!elements.readerChapterTicks) return;
  elements.readerChapterTicks.innerHTML = '';
  if (!book || !book.chapters || book.chapters.length === 0 || totalWords <= 1) return;

  book.chapters.forEach(ch => {
    if (ch.wordIndex > 0 && ch.wordIndex < totalWords) {
      const pct = (ch.wordIndex / totalWords) * 100;
      const tick = document.createElement('span');
      tick.className = 'chapter-tick';
      tick.style.left = `${pct.toFixed(2)}%`;
      elements.readerChapterTicks.appendChild(tick);
    }
  });
}

function showChapterHeadingOnStage(chapterObj) {
  const targetIdx = Math.max(0, Math.min(Math.max(0, AppState.words.length - 1), chapterObj.wordIndex || 0));
  AppState.showingHeadingCard = true;
  AppState.activeHeadingObj = chapterObj;
  AppState.currentIndex = targetIdx;
  if (AppState.activeBook) {
    AppState.activeBook.progressIndex = targetIdx;
    bookStore.scheduleBookProgressSave(AppState.books);
  }

  elements.stageWordMode.classList.add('hidden');
  elements.stageHeadingMode.classList.remove('hidden');

  elements.headingCardKicker.textContent = chapterObj.group ? cleanTocTitleText(chapterObj.group) : 'BÖLÜM BAŞLIĞI';
  elements.headingCardTitle.textContent = cleanTocTitleText(chapterObj.title || 'Bölüm');
  elements.headingCardSubtitle.textContent = chapterObj.page ? `Sayfa ${chapterObj.page}` : '';

  pauseReading('Bölüme başlamak için dokunun');
}

function hideChapterHeadingOnStage() {
  AppState.showingHeadingCard = false;
  AppState.activeHeadingObj = null;
  elements.stageHeadingMode.classList.add('hidden');
  elements.stageWordMode.classList.remove('hidden');
}

function updateProgressAndSkipUI() {
  if (!AppState.words || AppState.words.length === 0) return;
  const total = AppState.words.length;
  const index = AppState.currentIndex;

  elements.readerStatsWord.textContent = `${index + 1} / ${total}`;
  const percent = Math.min(100, Math.round(((index + 1) / total) * 100));
  elements.readerProgressFill.style.width = `${percent}%`;

  const pageInfo = getCurrentPageNumber(index, AppState.activeBook, AppState.WORDS_PER_PAGE);
  elements.readerPageBadge.textContent = `Sayfa ${pageInfo.current} / ${pageInfo.total}`;

  const hasToc = Boolean(AppState.activeBook && AppState.activeBook.chapters && AppState.activeBook.chapters.length > 0);
  if (elements.btnOpenToc) {
    if (hasToc) {
      elements.btnOpenToc.classList.remove('hidden');
    } else {
      elements.btnOpenToc.classList.add('hidden');
    }
  }

  const { prev, current, next } = getPrevCurrentNextChapter(index, AppState.activeBook, AppState.activeHeadingObj);
  if (current) {
    const label = current.group ? `${cleanTocTitleText(current.group)} · ${cleanTocTitleText(current.title)}` : cleanTocTitleText(current.title);
    elements.readerCurrentSectionTag.textContent = trUpper(label);
  } else {
    elements.readerCurrentSectionTag.textContent = '';
  }

  const isCountdownActive = Boolean(AppState.countdownTimerId);
  if (!AppState.isPlaying && !AppState.showingHeadingCard && !isCountdownActive && AppState.quoteFlags[index]) {
    elements.readerQuoteBadge.classList.remove('hidden');
  } else {
    elements.readerQuoteBadge.classList.add('hidden');
  }

  if (!AppState.isPlaying) {
    if (prev) {
      elements.prevSectionLabel.textContent = 'Önceki Kısım';
      elements.btnPrevSection.classList.remove('hidden');
    } else {
      elements.btnPrevSection.classList.add('hidden');
    }

    if (next) {
      const curTitleLower = ((current ? current.title : '') + ' ' + (current && current.group ? current.group : '')).toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
      if (curTitleLower.includes('önsöz') || curTitleLower.includes('ön söz') || curTitleLower.includes('preface')) {
        elements.skipSectionLabel.textContent = 'Önsözü Atla';
      } else if (curTitleLower.includes('giriş')) {
        elements.skipSectionLabel.textContent = 'Girişi Atla';
      } else {
        elements.skipSectionLabel.textContent = 'Sonraki Kısım';
      }
      elements.btnSkipSection.classList.remove('hidden');
    } else {
      elements.btnSkipSection.classList.add('hidden');
    }
  }

  if (elements.pausedContextSentence) {
    if (!AppState.isPlaying && !AppState.showingHeadingCard && AppState.pausedContext && AppState.words.length > 0) {
      const chaps = (AppState.activeBook && AppState.activeBook.chapters) || [];
      const chapBoundaries = new Set(chaps.map(c => c.wordIndex));

      let sStart = index;
      const minStart = Math.max(0, index - 200);
      while (sStart > minStart) {
        if (chapBoundaries.has(sStart)) break;
        const prevW = AppState.words[sStart - 1];
        if (/[.!?…][”"’')]*$/.test(prevW) && !isDecimalOrAbbreviation(prevW)) break;
        sStart--;
      }

      let sEnd = Math.max(sStart, index);
      const maxLook = Math.min(AppState.words.length - 1, Math.max(sStart + 200, index + 200));
      while (sEnd < maxLook) {
        const w = AppState.words[sEnd];
        if (chapBoundaries.has(sEnd + 1)) break;
        if (/[.!?…][”"’')]*$/.test(w) && !isDecimalOrAbbreviation(w)) break;
        sEnd++;
      }

      const trimmedStart = sStart > 0 && !chapBoundaries.has(sStart) && !( /[.!?…][”"’')]*$/.test(AppState.words[sStart - 1]) && !isDecimalOrAbbreviation(AppState.words[sStart - 1]) );
      const trimmedEnd = sEnd < AppState.words.length - 1 && !chapBoundaries.has(sEnd + 1) && !( /[.!?…][”"’')]*$/.test(AppState.words[sEnd]) && !isDecimalOrAbbreviation(AppState.words[sEnd]) );

      const htmlParts = [];
      for (let wIdx = sStart; wIdx <= sEnd; wIdx++) {
        const wEsc = escapeHtml(AppState.words[wIdx]);
        if (wIdx === index) {
          htmlParts.push(`<span data-paused-active="true" class="text-[var(--orp-color)] font-semibold not-italic underline underline-offset-2">${wEsc}</span>`);
        } else {
          htmlParts.push(wEsc);
        }
      }

      const firstRaw = AppState.words[sStart] || '';
      const lastRaw = AppState.words[sEnd] || '';
      const startsWithQuote = !trimmedStart && /^[“"«]/.test(firstRaw);
      const endsWithQuote = !trimmedEnd && /[”"»]$/.test(lastRaw);
      const prefix = (startsWithQuote ? '' : '“') + (trimmedStart ? '…' : '');
      const suffix = (trimmedEnd ? '…' : '') + (endsWithQuote ? '' : '”');

      const box = elements.pausedContextSentence;
      box.innerHTML = `${prefix}${htmlParts.join(' ')}${suffix}`;
      box.classList.remove('hidden');

      if (box.scrollHeight > box.clientHeight) {
        const activeSpan = box.querySelector('[data-paused-active="true"]');
        if (activeSpan) {
          box.scrollTop = Math.max(0, activeSpan.offsetTop - box.clientHeight / 2 + activeSpan.offsetHeight / 2);
        }
      } else {
        box.scrollTop = 0;
      }
    } else {
      elements.pausedContextSentence.classList.add('hidden');
    }
  }

  updateBookmarkButtonUI();
  updateEtaDisplay();
}

function updateEtaDisplay() {
  if (!AppState.words || AppState.words.length === 0) {
    elements.readerEtaBadge.textContent = '~0 dk';
    return;
  }

  const wpm = AppState.wpm || 450;
  const { next } = getPrevCurrentNextChapter(AppState.currentIndex, AppState.activeBook, AppState.activeHeadingObj);

  if (AppState.etaMode === 'chapter' && next && next.wordIndex > AppState.currentIndex) {
    const chapRemainingWords = Math.max(0, next.wordIndex - AppState.currentIndex);
    const chapMins = chapRemainingWords / wpm;
    if (chapMins < 1) {
      const secs = Math.max(1, Math.round(chapMins * 60));
      elements.readerEtaBadge.textContent = `Bölüm: ${secs} sn`;
    } else {
      elements.readerEtaBadge.textContent = `Bölüm: ~${Math.ceil(chapMins)} dk`;
    }
  } else {
    const totalRemainingWords = Math.max(0, AppState.words.length - (AppState.currentIndex + 1));
    const totalMins = totalRemainingWords / wpm;
    if (totalMins < 1) {
      elements.readerEtaBadge.textContent = 'Kitap: < 1 dk';
    } else {
      elements.readerEtaBadge.textContent = `Kitap: ~${Math.round(totalMins)} dk`;
    }
  }
}

function getBookWords(book) {
  if (!book || !book.content) return [];
  if (book.preTokenized) {
    return splitPreTokenizedWords(book.content);
  }
  return tokenizeText(book.content);
}

function openReader(book, targetWordIndex = null, autoStart = false, triggerCountdown = false) {
  AppState.activeBook = book;
  book.lastReadAt = Date.now();
  AppState.words = getBookWords(book);
  AppState.quoteFlags = computeQuoteFlags(AppState.words);
  AppState.sessionWordsCount = 0;
  AppState.pacerLastStepIndex = 0;
  activeReadingTimer.reset();

  if (targetWordIndex !== null) {
    AppState.currentIndex = Math.max(0, Math.min(AppState.words.length - 1, targetWordIndex));
  } else {
    AppState.currentIndex = Math.min(book.progressIndex || 0, Math.max(0, AppState.words.length - 1));
  }

  AppState.isPlaying = false;
  AppState.showingHeadingCard = false;
  stopTimer();
  stopCountdown();

  elements.viewLibrary.classList.add('hidden');
  elements.viewAdd.classList.add('hidden');
  elements.viewBookmarks.classList.add('hidden');
  elements.viewSettings.classList.add('hidden');
  elements.bottomNav.classList.add('hidden');
  elements.completionModal.classList.add('hidden');
  elements.viewReader.classList.remove('hidden');

  setWpm(AppState.wpm);
  applyTheme(AppState.theme);
  applyFont(AppState.font);
  applyFontSize(AppState.fontSize);
  applyOrpColor(AppState.orpColor);
  applyWarmTint(AppState.warmTint);

  updateReticleDisplay();
  renderChapterTicks(book, AppState.words.length);

  const matchingChapter = (book.chapters || []).find(c => c.wordIndex === AppState.currentIndex);
  if (matchingChapter && !triggerCountdown && !autoStart) {
    showChapterHeadingOnStage(matchingChapter);
  } else {
    hideChapterHeadingOnStage();
    updateReaderDisplay();
  }

  updatePlayButtonUI();

  if (triggerCountdown) {
    runCleanCountdown(() => {
      beginPlaybackLoop();
    });
  } else if (autoStart) {
    beginPlaybackLoop();
  }
}

function getOpenReaderDialog() {
  const dialogs = {
    toc: elements.tocModal,
    completion: elements.completionModal,
    fulltext: elements.fulltextModal,
    settings: elements.readerSettingsModal
  };
  return Object.keys(dialogs).find(name => !dialogs[name].classList.contains('hidden')) || '';
}

function closeReader() {
  stopTimer();
  stopCountdown();
  activeReadingTimer.pause();
  AppState.isPlaying = false;
  releaseScreenWakeLock();
  restorePacerBaseWpm();
  if (AppState.activeBook) {
    AppState.activeBook.progressIndex = AppState.currentIndex;
    void bookStore.persistBooksNow(AppState.books);
  }
  void bookStore.flushAllPending();
  switchTab('library');
}

function updateReaderDisplay() {
  if (!AppState.words || AppState.words.length === 0) {
    elements.orpLeft.textContent = '';
    elements.orpCenter.textContent = 'Metin Boş';
    elements.orpRight.textContent = '';
    return;
  }

  const index = AppState.currentIndex;
  const currentWord = AppState.words[index] || '';

  const { left, center, right } = calculateOrp(currentWord);
  const basePx = parseInt(AppState.fontSize, 10) || 46;
  const containerW = (elements.orpDisplay.parentElement && elements.orpDisplay.parentElement.clientWidth) || 350;
  const halfWidth = Math.max(110, (containerW / 2) - 18);
  const maxHalfChars = Math.max(left.length, right.length, 1);
  const maxSafeForHalf = Math.floor(halfWidth / (maxHalfChars * 0.68));
  const maxSafeForTotal = Math.floor((halfWidth * 2) / (Math.max(currentWord.length, 1) * 0.65));
  const finalPx = Math.max(18, Math.min(basePx, maxSafeForHalf, maxSafeForTotal));
  elements.orpDisplay.style.fontSize = `${finalPx}px`;

  elements.orpLeft.textContent = left;
  elements.orpCenter.textContent = center;
  elements.orpRight.textContent = right;

  updateProgressAndSkipUI();

  if (AppState.activeBook) {
    AppState.activeBook.progressIndex = index;
    bookStore.scheduleBookProgressSave(AppState.books);
  }
}

function updateReticleDisplay() {
  if (AppState.reticleVisible) {
    elements.reticleTop.classList.remove('opacity-0');
    elements.reticleBottom.classList.remove('opacity-0');
  } else {
    elements.reticleTop.classList.add('opacity-0');
    elements.reticleBottom.classList.add('opacity-0');
  }
}

function togglePlay() {
  if (AppState.countdownTimerId) {
    stopCountdown();
    beginPlaybackLoop();
    return;
  }

  if (AppState.showingHeadingCard) {
    hideChapterHeadingOnStage();
    updateReaderDisplay();
    startReadingDirect();
    return;
  }

  if (AppState.isPlaying) {
    pauseReading();
  } else {
    startReadingDirect();
  }
}

function startReadingDirect() {
  if (!AppState.words || AppState.words.length === 0) return;
  beginPlaybackLoop();
}

function runCleanCountdown(onComplete) {
  stopCountdown();
  elements.cleanCountdown.classList.remove('hidden');
  elements.readerCurrentSectionTag.classList.add('hidden');
  elements.readerQuoteBadge.classList.add('hidden');
  elements.pausedStageFooter.classList.add('hidden');
  let count = 3;
  elements.cleanCountdownVal.textContent = count;

  AppState.countdownTimerId = setInterval(() => {
    count--;
    if (count > 0) {
      elements.cleanCountdownVal.textContent = count;
    } else {
      stopCountdown();
      onComplete();
    }
  }, 1000);
}

function stopCountdown() {
  if (AppState.countdownTimerId) {
    clearInterval(AppState.countdownTimerId);
    AppState.countdownTimerId = null;
  }
  elements.cleanCountdown.classList.add('hidden');
}

function beginPlaybackLoop() {
  activeReadingTimer.start();
  AppState.playBurstWordCount = 0;
  AppState.isPlaying = true;
  void acquireScreenWakeLock();
  updatePlayButtonUI();
  scheduleNextWord();
}

function pauseReading(customPillMessage = null) {
  AppState.isPlaying = false;
  activeReadingTimer.pause();
  releaseScreenWakeLock();
  stopTimer();
  stopCountdown();
  updatePlayButtonUI(customPillMessage);
  updateProgressAndSkipUI();
  void bookStore.flushAllPending();
}

function stopTimer() {
  if (AppState.timerId) {
    clearTimeout(AppState.timerId);
    AppState.timerId = null;
  }
}

function scheduleNextWord() {
  if (!AppState.isPlaying) return;

  const book = AppState.activeBook;
  const chapters = (book && book.chapters) ? book.chapters : [];
  const nextIdx = AppState.currentIndex + 1;
  const isLastWordOfBook = AppState.currentIndex >= AppState.words.length - 1;
  const nextChapterAtNextWord = chapters.find(c => c.wordIndex === nextIdx);

  const delay = computeWordDelayMs({
    word: AppState.words[AppState.currentIndex] || '',
    index: AppState.currentIndex,
    totalWords: AppState.words.length,
    wpm: AppState.wpm,
    playBurstWordCount: AppState.playBurstWordCount,
    chapters,
    isQuote: Boolean(AppState.quoteFlags[AppState.currentIndex]),
    settings: {
      rampUp: AppState.rampUp,
      dynamicLength: AppState.dynamicLength,
      punctuationPause: AppState.punctuationPause
    }
  });

  AppState.timerId = setTimeout(() => {
    if (!AppState.isPlaying) return;

    recordWordRead();
    AppState.playBurstWordCount = (AppState.playBurstWordCount || 0) + 1;

    if (AppState.pacerMode) {
      const pacerRes = computePacerNextWpm({
        currentWpm: AppState.wpm,
        activeElapsedMs: activeReadingTimer.getElapsedMs(),
        lastStepIndex: AppState.pacerLastStepIndex
      });
      AppState.pacerLastStepIndex = pacerRes.nextStepIndex;
      if (pacerRes.shouldBump) {
        // Remember the chosen speed: the Pacer's climb must not become the saved speed
        if (AppState.pacerBaseWpm === null) AppState.pacerBaseWpm = AppState.wpm;
        setWpm(pacerRes.nextWpm, true);
        showToast(`Pacer: ${pacerRes.nextWpm} WPM`, '⚡', 1800);
      }
    }

    if (AppState.eyeBreak && AppState.sessionWordsCount > 0 && AppState.sessionWordsCount % 1500 === 0 && !isLastWordOfBook) {
      pauseReading('👁️ Göz Dinlendirme Molası · Devam için dokunun');
      return;
    }

    if (AppState.currentIndex < AppState.words.length - 1) {
      if (nextChapterAtNextWord) {
        AppState.currentIndex = nextIdx;
        showChapterHeadingOnStage(nextChapterAtNextWord);
        return;
      }

      AppState.currentIndex = nextIdx;
      updateReaderDisplay();
      if (AppState.isPlaying) {
        scheduleNextWord();
      }
    } else {
      pauseReading();
      updateReaderDisplay();
      showCompletionModal();
    }
  }, delay);
}

function updatePlayButtonUI(customPillMessage = null) {
  const isCountdownActive = Boolean(AppState.countdownTimerId);
  if (AppState.isPlaying) {
    elements.iconPlay.classList.add('hidden');
    elements.iconPause.classList.remove('hidden');
    elements.pausedStageFooter.classList.add('hidden');
    elements.readerTopBar.classList.add('opacity-0', 'pointer-events-none');
    elements.readerControls.classList.add('opacity-0', 'pointer-events-none');
    elements.readerCurrentSectionTag.classList.add('hidden');
    elements.readerQuoteBadge.classList.add('hidden');
    if (elements.pausedContextSentence) elements.pausedContextSentence.classList.add('hidden');
  } else {
    elements.iconPlay.classList.remove('hidden');
    elements.iconPause.classList.add('hidden');
    elements.pausedPillText.textContent =
      customPillMessage || (AppState.showingHeadingCard ? 'Bölüme başlamak için dokunun' : 'Başlamak için dokunun');
    elements.readerTopBar.classList.remove('opacity-0', 'pointer-events-none');
    elements.readerControls.classList.remove('opacity-0', 'pointer-events-none');

    if (isCountdownActive) {
      elements.pausedStageFooter.classList.add('hidden');
      elements.readerCurrentSectionTag.classList.add('hidden');
      elements.readerQuoteBadge.classList.add('hidden');
    } else {
      elements.pausedStageFooter.classList.remove('hidden');
      if (AppState.activeBook && AppState.activeBook.chapters && AppState.activeBook.chapters.length > 0) {
        elements.readerCurrentSectionTag.classList.remove('hidden');
      } else {
        elements.readerCurrentSectionTag.classList.add('hidden');
      }
    }
  }
}

function stepWords(delta) {
  if (!AppState.words || AppState.words.length === 0) return;
  hideChapterHeadingOnStage();
  pauseReading();
  AppState.currentIndex = Math.max(0, Math.min(AppState.words.length - 1, AppState.currentIndex + delta));
  updateReaderDisplay();
}

let screenWakeLockSentinel = null;
let screenWakeLockPending = false;

// Nothing touches the screen while words flow, so the phone would go dark after about 30 seconds
async function acquireScreenWakeLock() {
  if (!('wakeLock' in navigator) || screenWakeLockSentinel || screenWakeLockPending) return;
  screenWakeLockPending = true;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (AppState.isPlaying) {
      screenWakeLockSentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (screenWakeLockSentinel === sentinel) screenWakeLockSentinel = null;
      });
    } else {
      void sentinel.release(); // paused while the request was on its way
    }
  } catch (e) {
    // Refused (battery saver, background tab, unsupported): reading still works, the screen just may dim
  } finally {
    screenWakeLockPending = false;
  }
}

function releaseScreenWakeLock() {
  const sentinel = screenWakeLockSentinel;
  screenWakeLockSentinel = null;
  if (sentinel) {
    try {
      void sentinel.release();
    } catch (e) {}
  }
}

// Pacer climbs are temporary: leaving the reader brings back the speed the reader had chosen
function restorePacerBaseWpm() {
  if (AppState.pacerBaseWpm) {
    setWpm(AppState.pacerBaseWpm);
  }
  AppState.pacerBaseWpm = null;
}

// Keeps the browser from clearing the library when the device runs low on space (and on iOS after 7 idle days)
function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist().catch(() => {});
    }
  } catch (e) {}
}

function updateBackupStatusLabel() {
  if (!elements.backupLastLabel) return;
  const { lastBackupAt } = bookStore.getBackupMeta();
  elements.backupLastLabel.textContent = lastBackupAt
    ? `Son yedek: ${new Date(lastBackupAt).toLocaleDateString('tr-TR')}`
    : 'Henüz yedek alınmadı';
}

function maybeRemindBackup() {
  const userBookCount = AppState.books.filter(b => !b.isEphemeral && !String(b.id || '').startsWith('sample-')).length;
  if (shouldRemindBackup({ now: Date.now(), ...bookStore.getBackupMeta(), userBookCount })) {
    bookStore.markBackupReminded();
    showToast('Kitaplığını uzun süredir yedeklemedin: Ayarlar → Kitaplık Yedeği', '💾', 7000);
  }
}

function applyImportedPreferences(prefs) {
  if (!prefs) return;
  if (Number.isFinite(prefs.wpm)) setWpm(prefs.wpm);
  if (prefs.theme) applyTheme(prefs.theme);
  if (prefs.font) applyFont(prefs.font);
  if (prefs.fontSize) applyFontSize(prefs.fontSize);
  if (prefs.orpColor) applyOrpColor(prefs.orpColor);
  [
    ['rampUp', 'settingRampUp'],
    ['pausedContext', 'settingPausedContext'],
    ['eyeBreak', 'settingEyeBreak'],
    ['smartPdfClean', 'settingSmartPdfClean'],
    ['dynamicLength', 'settingDynamicLength'],
    ['punctuationPause', 'settingPunctuationPause'],
    ['pacerMode', 'settingPacerMode']
  ].forEach(([stateKey, elementKey]) => {
    if (typeof prefs[stateKey] === 'boolean') {
      AppState[stateKey] = prefs[stateKey];
      if (elements[elementKey]) elements[elementKey].checked = prefs[stateKey];
    }
  });
  if (typeof prefs.warmTint === 'boolean') applyWarmTint(prefs.warmTint);
  if (Number.isFinite(prefs.dailyWordGoal)) setDailyWordGoal(prefs.dailyWordGoal);
  bookStore.savePreferencesSnapshot(AppState);
}

function rewindToSentenceStart() {
  if (!AppState.words || AppState.words.length === 0) return;
  const chapters = (AppState.activeBook && AppState.activeBook.chapters) ? AppState.activeBook.chapters : [];
  hideChapterHeadingOnStage();
  pauseReading();

  let targetIdx = findSentenceStartIndex(AppState.words, AppState.currentIndex, chapters);
  if (targetIdx === AppState.currentIndex && AppState.currentIndex > 0) {
    targetIdx = findSentenceStartIndex(AppState.words, AppState.currentIndex - 1, chapters);
  }
  AppState.currentIndex = Math.max(0, Math.min(AppState.words.length - 1, targetIdx));
  updateReaderDisplay();
  showToast('Cümle başına dönüldü', '↺', 1400);
}

function exportLibraryBackupFile() {
  const payload = serializeLibraryBackup(AppState.books, AppState.bookmarks, AppState);
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `odak-yedek-${getLocalDateStr()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  bookStore.markBackupDone();
  updateBackupStatusLabel();
  showToast('Kitaplık yedeği indirildi', '💾', 2400);
}

async function handleImportBackupFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseLibraryBackup(text);
    if (!parsed.ok) {
      showToast(parsed.error || 'Yedek okunamadı.', '⚠️', 3500);
      return;
    }

    const merged = mergeLibraryBackup(AppState.books, AppState.bookmarks, parsed);
    AppState.books = merged.books;
    AppState.bookmarks = merged.bookmarks;
    await Promise.all([
      bookStore.persistBooksNow(AppState.books),
      bookStore.persistBookmarksNow(AppState.bookmarks)
    ]);

    applyImportedPreferences(parsed.preferences);

    renderLibrary();
    renderBookmarks();
    showToast(
      `Yedek yüklendi: +${merged.addedBooks} kitap, +${merged.addedBookmarks} alıntı · tercihler geri yüklendi`,
      '✅',
      3500
    );
  } catch (err) {
    showToast('Yedek dosyası içe aktarılamadı.', '⚠️', 3500);
  } finally {
    if (elements.inputBackupFile) {
      elements.inputBackupFile.value = '';
    }
  }
}

function openTocModal() {
  pauseReading();
  const book = AppState.activeBook;
  if (!book || !book.chapters || book.chapters.length === 0) return;

  elements.tocList.innerHTML = '';
  const chapters = book.chapters;
  const { current } = getPrevCurrentNextChapter(AppState.currentIndex, book, AppState.activeHeadingObj);
  let lastGroup = null;
  let activeBtnElem = null;

  chapters.forEach(chap => {
    const pureTitle = cleanTocTitleText(chap.title);
    const pureGroup = chap.group ? cleanTocTitleText(chap.group) : '';
    const isCurrent = Boolean(current && current.wordIndex === chap.wordIndex && current.title === chap.title);
    const pageBadgeHtml = chap.page
      ? `<span class="text-[10px] font-mono text-[var(--text-muted)] shrink-0">s. ${escapeHtml(String(chap.page))}</span>`
      : '';
    const statusOrArrowHtml = isCurrent
      ? `
        <span class="toc-current-badge inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--orp-color)]/15 border border-[var(--orp-color)]/30 text-[10px] font-medium text-[var(--orp-color)]">
          <span class="w-1.5 h-1.5 rounded-full bg-[var(--orp-color)] animate-pulse"></span>
          <span>Buradasınız</span>
        </span>
      `
      : `<svg class="w-4 h-4 text-[var(--text-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>`;

    if (chap.group && chap.group !== lastGroup) {
      lastGroup = chap.group;
      if (pureTitle === pureGroup) {
        const groupBtn = document.createElement('button');
        groupBtn.className = `w-full text-left mt-2 px-3 py-2.5 rounded-2xl border transition flex items-center justify-between gap-2 ${
          isCurrent
            ? 'bg-[var(--orp-color)]/15 border-[var(--orp-color)]/70'
            : 'bg-[var(--card-bg)]/60 border-[var(--card-border)]/70 hover:border-[var(--orp-color)]/50'
        }`;
        groupBtn.innerHTML = `
          <div class="pr-2 min-w-0 flex-1">
            <div class="text-[11px] font-bold tracking-wider text-[var(--orp-color)] leading-snug">${escapeHtml(trUpper(pureGroup))}</div>
          </div>
          <div class="shrink-0 flex items-center gap-2">
            ${pageBadgeHtml}
            ${statusOrArrowHtml}
          </div>
        `;
        if (isCurrent) activeBtnElem = groupBtn;
        groupBtn.addEventListener('click', () => {
          elements.tocModal.classList.add('hidden');
          showChapterHeadingOnStage(chap);
        });
        elements.tocList.appendChild(groupBtn);
        return;
      }

      const groupHeader = document.createElement('div');
      groupHeader.className = 'pt-3 pb-1 px-2 text-[11px] font-bold tracking-wider text-[var(--orp-color)] border-b border-[var(--card-border)]/60';
      groupHeader.textContent = trUpper(pureGroup);
      elements.tocList.appendChild(groupHeader);
    }

    const btn = document.createElement('button');
    btn.className = `w-full text-left p-3.5 rounded-2xl border transition flex items-center justify-between gap-2 ${
      isCurrent
        ? 'bg-[var(--orp-color)]/12 border-[var(--orp-color)]/70 text-[var(--text-main)]'
        : 'bg-[var(--card-bg)] border-[var(--card-border)] hover:border-[var(--text-muted)] text-[var(--text-main)]'
    }`;

    btn.innerHTML = `
      <div class="pr-2 min-w-0 flex-1">
        <div class="text-xs sm:text-sm font-semibold leading-snug">${escapeHtml(pureTitle)}</div>
      </div>
      <div class="shrink-0 flex items-center gap-2">
        ${pageBadgeHtml}
        ${statusOrArrowHtml}
      </div>
    `;

    if (isCurrent) activeBtnElem = btn;

    btn.addEventListener('click', () => {
      elements.tocModal.classList.add('hidden');
      showChapterHeadingOnStage(chap);
    });

    elements.tocList.appendChild(btn);
  });

  elements.tocModal.classList.remove('hidden');

  if (activeBtnElem) {
    setTimeout(() => {
      activeBtnElem.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }
}

function showCompletionModal() {
  const book = AppState.activeBook;
  if (!book) return;

  elements.completionBookTitle.textContent = (book.isEphemeral ? '🔒 ' : '') + (book.title || 'Metin');

  const { averageWpm, elapsedSec, savedSec } = computeCompletionStats({
    totalWords: AppState.words.length,
    sessionWords: AppState.sessionWordsCount,
    activeMs: activeReadingTimer.getElapsedMs(),
    wpm: AppState.wpm
  });
  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  elements.completionTime.textContent = `${mins} dk ${secs} sn`;

  elements.completionSpeed.textContent = `${averageWpm} WPM`;

  const savedMins = (savedSec / 60).toFixed(1);
  elements.completionSaved.textContent = savedSec < 6
    ? 'Hızlı okuma tamamlandı ⚡'
    : `Normal okumaya kıyasla ~${savedMins} dk kazandınız ⚡`;

  const shareTitle = book.isEphemeral ? 'Gizli Belge' : book.title;
  const shareText = buildShareText(shareTitle, averageWpm, elapsedSec);
  elements.shareCopyText.dataset.rawShare = shareText;
  elements.shareCopyText.textContent = `"${shareText}"`;

  elements.completionModal.classList.remove('hidden');
}

const fullTextRenderer = createVirtualFullTextRenderer({
  containerEl: elements.fulltextContent,
  scrollRootEl: elements.fulltextScrollRoot,
  onWordSelect: (idx) => {
    hideChapterHeadingOnStage();
    AppState.currentIndex = idx;
    updateReaderDisplay();
    fullTextRenderer.disconnectObserver();
    elements.fulltextModal.classList.add('hidden');
    pauseReading();
  }
});

function openFullTextModal() {
  pauseReading();
  if (!AppState.activeBook || !AppState.words.length) return;
  elements.fulltextTitle.textContent = AppState.activeBook.title || 'Metin';
  elements.fulltextModal.classList.remove('hidden');
  fullTextRenderer.renderWindow(AppState.words, AppState.currentIndex, {
    chapters: AppState.activeBook.chapters || [],
    pageBreakIndices: AppState.activeBook.pageBreakIndices || [],
    bookTitle: AppState.activeBook.title || ''
  });
}

function closeFullTextModal() {
  fullTextRenderer.disconnectObserver();
  elements.fulltextModal.classList.add('hidden');
}

function showUploadedFileUI(fileName, badgeType, metaText, fullContent, words = null) {
  AppState.uploadedFileContent = fullContent;
  AppState.uploadedFileWords = Array.isArray(words) ? words : null;
  AppState.uploadedSourceType = badgeType || null;
  if (elements.inputContent) elements.inputContent.value = '';
  if (elements.manualTextWrapper) elements.manualTextWrapper.classList.add('hidden');
  if (elements.uploadedFileSummary) {
    elements.uploadedFileBadge.textContent = badgeType;
    elements.uploadedFileName.textContent = fileName;
    elements.uploadedFileMeta.textContent = metaText;
    elements.uploadedFileSummary.classList.remove('hidden');
  }
}

// Replaces the name of an earlier file, but not a title the user has typed
function fillTitleFromFile(title) {
  const current = elements.inputTitle.value;
  if (current && current !== AppState.autoFilledTitle) return;
  elements.inputTitle.value = title;
  AppState.autoFilledTitle = title;
}

function clearUploadedFileUI() {
  if (elements.inputTitle.value === AppState.autoFilledTitle) elements.inputTitle.value = '';
  AppState.autoFilledTitle = '';
  AppState.uploadedFileContent = null;
  AppState.uploadedFileWords = null;
  AppState.uploadedSourceType = null;
  if (elements.uploadedFileSummary) elements.uploadedFileSummary.classList.add('hidden');
  if (elements.manualTextWrapper) elements.manualTextWrapper.classList.remove('hidden');
  if (elements.inputPdfFile) elements.inputPdfFile.value = '';
  if (elements.inputEpubFile) elements.inputEpubFile.value = '';
  if (elements.inputDocxFile) elements.inputDocxFile.value = '';
  if (elements.inputTxtFile) elements.inputTxtFile.value = '';
  delete elements.dropZone.dataset.pageCount;
  delete elements.dropZone.dataset.pageBreaks;
  delete elements.dropZone.dataset.chapters;
  updateWordCountPreview();
}

async function handlePdfUpload(file) {
  if (!file) return;
  if (file.size > MAX_FILE_SIZE_BYTES) {
    showToast('Dosya boyutu çok büyük (Maksimum 25 MB).', '⚠️', 4500);
    return;
  }

  elements.addLoading.classList.remove('hidden');
  elements.addLoadingText.textContent = 'PDF yapısı ve İçindekiler analiz ediliyor...';

  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await parsePdfArrayBuffer(
      arrayBuffer,
      { smartPdfClean: AppState.smartPdfClean },
      (curPage, total) => {
        elements.addLoadingText.textContent = `Sayfa ${curPage} / ${total} analiz ediliyor...`;
      }
    );

    fillTitleFromFile(file.name.replace(/\.[^/.]+$/, ''));

    elements.dropZone.dataset.pageCount = result.pageCount;
    elements.dropZone.dataset.pageBreaks = JSON.stringify(result.pageBreakIndices);
    elements.dropZone.dataset.chapters = JSON.stringify(result.chapters);

    const metaDesc = result.chapters.length > 0
      ? `${result.pageCount} sayfa • ${result.words.length.toLocaleString('tr-TR')} kelime • ${result.chapters.length} İçindekiler başlığı`
      : `${result.pageCount} sayfa • ${result.words.length.toLocaleString('tr-TR')} kelime`;
    showUploadedFileUI(file.name, 'PDF', metaDesc, result.finalText, result.words);

    elements.addLoading.classList.add('hidden');
    showToast(
      result.chapters.length > 0
        ? `${result.pageCount} sayfa ve ${result.chapters.length} içindekiler başlığı hazır!`
        : `${result.pageCount} sayfalık PDF okumaya hazır!`,
      '📚',
      3000
    );
  } catch (err) {
    elements.addLoading.classList.add('hidden');
    showToast(`Hata: ${err.message || 'PDF okunamadı'}`, '⚠️', 5000);
  }
}

async function handleDocxUpload(file) {
  if (!file) return;
  if (file.size > MAX_FILE_SIZE_BYTES) {
    showToast('Dosya boyutu çok büyük (Maksimum 25 MB).', '⚠️', 4500);
    return;
  }
  elements.addLoading.classList.remove('hidden');
  elements.addLoadingText.textContent = 'Word (.docx) belgesi ayrıştırılıyor...';
  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await parseDocxArrayBuffer(arrayBuffer);

    delete elements.dropZone.dataset.pageCount;
    delete elements.dropZone.dataset.pageBreaks;
    elements.dropZone.dataset.chapters = JSON.stringify(result.chapters);

    fillTitleFromFile(file.name.replace(/\.[^/.]+$/, ''));

    const metaDesc = result.chapters.length > 0
      ? `${result.words.length.toLocaleString('tr-TR')} kelime • ${result.chapters.length} İçindekiler başlığı`
      : `${result.words.length.toLocaleString('tr-TR')} kelime`;
    showUploadedFileUI(file.name, 'DOCX', metaDesc, result.finalText, result.words);
    elements.addLoading.classList.add('hidden');
    showToast('Word (.docx) belgesi okumaya hazır.', '📘', 2500);
  } catch (err) {
    elements.addLoading.classList.add('hidden');
    showToast(`Hata: ${err.message || 'DOCX okunamadı'}`, '⚠️', 4500);
  }
}

async function handleEpubUpload(file) {
  if (!file) return;
  if (file.size > MAX_FILE_SIZE_BYTES) {
    showToast('Dosya boyutu çok büyük (Maksimum 25 MB).', '⚠️', 4500);
    return;
  }
  elements.addLoading.classList.remove('hidden');
  elements.addLoadingText.textContent = 'EPUB e-kitap yapısı ayrıştırılıyor...';
  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await parseEpubArrayBuffer(arrayBuffer, file.name);

    fillTitleFromFile(result.title);

    elements.dropZone.dataset.pageCount = result.pageCount;
    elements.dropZone.dataset.pageBreaks = JSON.stringify(result.pageBreakIndices);
    elements.dropZone.dataset.chapters = JSON.stringify(result.chapters);

    const metaDesc = result.chapters.length > 0
      ? `${result.pageCount} bölüm • ${result.words.length.toLocaleString('tr-TR')} kelime • ${result.chapters.length} İçindekiler başlığı`
      : `${result.words.length.toLocaleString('tr-TR')} kelime`;
    showUploadedFileUI(file.name, 'EPUB', metaDesc, result.finalText, result.words);
    elements.addLoading.classList.add('hidden');
    showToast('EPUB e-kitap okumaya hazır.', '📙', 2500);
  } catch (err) {
    elements.addLoading.classList.add('hidden');
    showToast(`Hata: ${err.message || 'EPUB okunamadı'}`, '⚠️', 4500);
  }
}

function handleTxtUpload(file) {
  if (!file) return;
  if (file.size > MAX_FILE_SIZE_BYTES) {
    showToast('Dosya boyutu çok büyük (Maksimum 25 MB).', '⚠️', 4500);
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const result = parseTxtString(e.target.result);
      delete elements.dropZone.dataset.pageCount;
      delete elements.dropZone.dataset.pageBreaks;
      elements.dropZone.dataset.chapters = JSON.stringify(result.chapters);

      fillTitleFromFile(file.name.replace(/\.[^/.]+$/, ''));

      const metaDesc = result.chapters.length > 0
        ? `${result.words.length.toLocaleString('tr-TR')} kelime • ${result.chapters.length} İçindekiler başlığı`
        : `${result.words.length.toLocaleString('tr-TR')} kelime`;
      showUploadedFileUI(file.name, 'TXT', metaDesc, result.finalText, result.words);
      showToast('Metin dosyası okumaya hazır.', '📝', 2500);
    } catch (err) {
      showToast(err.message || 'Metin okunamadı.', '⚠️', 4500);
    }
  };
  reader.readAsText(file, 'UTF-8');
}

function updateWordCountPreview() {
  if (Array.isArray(AppState.uploadedFileWords)) {
    elements.wordCountPreview.textContent = `${AppState.uploadedFileWords.length.toLocaleString('tr-TR')} kelime`;
    return;
  }
  const wordCount = countWords(AppState.uploadedFileContent || elements.inputContent.value);
  elements.wordCountPreview.textContent = `${wordCount.toLocaleString('tr-TR')} kelime`;
}

/* =====================================================================
   SPEED CALIBRATION MINI-PLAYER
   ===================================================================== */
const calState = {
  isPlaying: false,
  index: 0,
  wpm: 450,
  timerId: null
};

function renderCalibrationWord() {
  const word = CALIBRATION_SAMPLE_WORDS[calState.index % CALIBRATION_SAMPLE_WORDS.length];
  const { left, center, right } = calculateOrp(word);
  elements.calOrpLeft.textContent = left;
  elements.calOrpCenter.textContent = center;
  elements.calOrpRight.textContent = right;
}

function updateCalibrationWpm(val) {
  calState.wpm = Math.max(150, Math.min(950, val));
  elements.calWpmSlider.value = calState.wpm;
  elements.calWpmLabel.textContent = `${calState.wpm} WPM`;
}

function stopCalibrationPlayback() {
  calState.isPlaying = false;
  if (calState.timerId) {
    clearTimeout(calState.timerId);
    calState.timerId = null;
  }
  elements.btnCalToggle.textContent = 'Testi Başlat';
}

function stepCalibrationLoop() {
  if (!calState.isPlaying) return;
  renderCalibrationWord();
  const delay = computeWordDelayMs({
    word: CALIBRATION_SAMPLE_WORDS[calState.index],
    index: calState.index,
    totalWords: CALIBRATION_SAMPLE_WORDS.length,
    wpm: calState.wpm,
    playBurstWordCount: 25,
    chapters: [],
    isQuote: false,
    settings: { rampUp: false, dynamicLength: true, punctuationPause: true }
  });
  calState.timerId = setTimeout(() => {
    if (!calState.isPlaying) return;
    calState.index = (calState.index + 1) % CALIBRATION_SAMPLE_WORDS.length;
    stepCalibrationLoop();
  }, delay);
}

function initEventListeners() {
  elements.tabLibrary.addEventListener('click', () => switchTab('library'));
  elements.tabAdd.addEventListener('click', () => switchTab('add'));
  elements.tabBookmarks.addEventListener('click', () => switchTab('bookmarks'));
  elements.tabSettings.addEventListener('click', () => switchTab('settings'));

  elements.btnEmptyAdd.addEventListener('click', () => switchTab('add'));

  if (elements.librarySearchInput) {
    elements.librarySearchInput.addEventListener('input', (e) => {
      AppState.librarySearchQuery = e.target.value || '';
      renderLibrary();
    });
  }
  if (elements.btnClearLibrarySearch) {
    elements.btnClearLibrarySearch.addEventListener('click', () => {
      AppState.librarySearchQuery = '';
      if (elements.librarySearchInput) {
        elements.librarySearchInput.value = '';
        elements.librarySearchInput.focus();
      }
      renderLibrary();
    });
  }
  document.querySelectorAll('.library-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      AppState.libraryFilterStatus = btn.dataset.filter || 'all';
      renderLibrary();
    });
  });
  if (elements.btnResetLibraryFilter) {
    elements.btnResetLibraryFilter.addEventListener('click', () => {
      AppState.librarySearchQuery = '';
      AppState.libraryFilterStatus = 'all';
      if (elements.librarySearchInput) elements.librarySearchInput.value = '';
      renderLibrary();
    });
  }

  elements.btnQuickSample.addEventListener('click', () => {
    const sampleCopy = JSON.parse(JSON.stringify(INITIAL_SAMPLE_TEXTS[0]));
    if (AppState.books.some(b => b.id === sampleCopy.id)) {
      sampleCopy.id = createUniqueId(sampleCopy.id);
    }
    AppState.books.unshift(sampleCopy);
    void bookStore.persistBooksNow(AppState.books);
    renderLibrary();
    showToast('Örnek kitap eklendi', '📚', 2000);
  });

  elements.btnQuickResume.addEventListener('click', () => {
    const lastActiveBook = findLastReadBook(AppState.books);
    if (!lastActiveBook) return;
    const progress = lastActiveBook.progressIndex || 0;
    if (progress === 0) {
      openReader(lastActiveBook, 0, false, false);
      return;
    }
    const words = getBookWords(lastActiveBook);
    const sentenceStart = findSentenceStartIndex(words, progress, lastActiveBook.chapters || []);
    openReader(lastActiveBook, sentenceStart, false, true);
  });

  elements.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    elements.dropZone.classList.add('border-[var(--text-main)]');
  });
  elements.dropZone.addEventListener('dragleave', () => {
    elements.dropZone.classList.remove('border-[var(--text-main)]');
  });
  elements.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    elements.dropZone.classList.remove('border-[var(--text-main)]');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      const lowerName = (file.name || '').toLowerCase();
      if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
        void handlePdfUpload(file);
      } else if (lowerName.endsWith('.epub')) {
        void handleEpubUpload(file);
      } else if (lowerName.endsWith('.docx')) {
        void handleDocxUpload(file);
      } else {
        handleTxtUpload(file);
      }
    }
  });

  elements.inputContent.addEventListener('input', updateWordCountPreview);
  elements.inputPdfFile.addEventListener('change', (e) => void handlePdfUpload(e.target.files[0]));
  if (elements.inputEpubFile) elements.inputEpubFile.addEventListener('change', (e) => void handleEpubUpload(e.target.files[0]));
  if (elements.inputDocxFile) elements.inputDocxFile.addEventListener('change', (e) => void handleDocxUpload(e.target.files[0]));
  elements.inputTxtFile.addEventListener('change', (e) => handleTxtUpload(e.target.files[0]));

  if (elements.btnClearUploadedFile) {
    elements.btnClearUploadedFile.addEventListener('click', clearUploadedFileUI);
  }

  if (elements.inputIsEphemeral && elements.btnAddSave) {
    elements.inputIsEphemeral.addEventListener('change', () => {
      elements.btnAddSave.textContent = elements.inputIsEphemeral.checked ? 'Gizli Oku (Kaydetme)' : 'Kaydet ve Oku';
    });
  }

  elements.btnAddSave.addEventListener('click', () => {
    const rawTitle = elements.inputTitle ? elements.inputTitle.value : '';
    if (rawTitle.length > 0 && rawTitle.trim().length === 0) {
      if (elements.inputTitle) elements.inputTitle.focus();
      showToast('Başlık yalnızca boşluklardan oluşamaz.', '⚠️', 2500);
      return;
    }
    const title = rawTitle.trim() || pickUntitledName(AppState.books.map(book => book.title));
    const isFromUploadedFile = Boolean(AppState.uploadedFileContent);
    let content = (AppState.uploadedFileContent || elements.inputContent.value || '').trim();

    if (!content) {
      if (!isFromUploadedFile && elements.inputContent) elements.inputContent.focus();
      showToast('Lütfen önce bir metin yapıştırın veya dosya yükleyin.', '⚠️', 2500);
      return;
    }

    if (isDuplicateBookTitle(title)) {
      if (elements.inputTitle) elements.inputTitle.focus();
      showToast('Bu isimde bir metin zaten mevcut. Lütfen farklı bir ad girin.', '⚠️', 3000);
      return;
    }

    if (!isFromUploadedFile) {
      content = repairBrokenTokens(
        content
          .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])-\s+\d{1,4}\s+([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1$2')
          .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9.,;!?])\*{1,3}(?=\s|$)/g, '$1')
      );
    }

    let pageCount = parseInt(elements.dropZone.dataset.pageCount || '0', 10);
    let pageBreakIndices = [];
    let chapters = [];

    if (elements.dropZone.dataset.pageBreaks) {
      try { pageBreakIndices = JSON.parse(elements.dropZone.dataset.pageBreaks); } catch (e) {}
    }
    if (elements.dropZone.dataset.chapters !== undefined) {
      try { chapters = JSON.parse(elements.dropZone.dataset.chapters); } catch (e) {}
    } else {
      const extracted = extractChaptersFromPlainText(content);
      if (extracted.cleanedText) content = extracted.cleanedText;
      chapters = extracted.chapters || [];
    }

    chapters = (chapters || [])
      .map(ch => ({
        ...ch,
        title: cleanTocTitleText(ch.title),
        group: ch.group ? cleanTocTitleText(ch.group) : ''
      }))
      .filter(ch => ch.title.length >= 2);

    const isUploadedPreTokenized = isFromUploadedFile && Array.isArray(AppState.uploadedFileWords) && AppState.uploadedFileWords.length > 0;
    const words = isUploadedPreTokenized ? AppState.uploadedFileWords : tokenizeText(content);
    if (isUploadedPreTokenized) {
      content = words.join(' ');
    }
    if (words.length === 0) {
      showToast('Metin geçerli kelimeler içermiyor.', '⚠️', 2500);
      return;
    }

    if (!pageCount || pageCount === 0) {
      pageCount = Math.max(1, Math.ceil(words.length / AppState.WORDS_PER_PAGE));
    }

    const isEphemeral = elements.inputIsEphemeral.checked;

    const newBook = {
      id: createUniqueId('book'),
      title,
      content,
      progressIndex: 0,
      totalWords: words.length,
      pageCount,
      pageBreakIndices,
      chapters,
      isEphemeral,
      preTokenized: isUploadedPreTokenized,
      parserVersion: isUploadedPreTokenized ? PARSER_VERSION : undefined,
      sourceType: isFromUploadedFile ? (AppState.uploadedSourceType || undefined) : undefined
    };

    AppState.books.unshift(newBook);
    void bookStore.persistBooksNow(AppState.books).then(res => {
      if (res.quotaExceeded) {
        showToast('Depolama alanı doldu! Lütfen eski metinleri silin.', '⚠️', 4500);
      } else if (!res.saved) {
        showToast('Metin kaydedilemedi. Bu sekmeyi kapatırsanız kaybolur.', '⚠️', 6000);
      }
    });

    elements.inputTitle.value = '';
    elements.inputContent.value = '';
    elements.inputIsEphemeral.checked = false;
    if (elements.btnAddSave) elements.btnAddSave.textContent = 'Kaydet ve Oku';
    clearUploadedFileUI();

    openReader(newBook, 0, false, false);
  });

  elements.btnReaderBack.addEventListener('click', closeReader);
  elements.btnOpenToc.addEventListener('click', openTocModal);
  elements.btnCloseToc.addEventListener('click', () => elements.tocModal.classList.add('hidden'));
  elements.btnOpenFulltext.addEventListener('click', openFullTextModal);
  elements.btnCloseFulltext.addEventListener('click', closeFullTextModal);
  elements.btnSaveBookmark.addEventListener('click', saveCurrentSentenceAsBookmark);

  if (elements.pausedContextSentence) {
    let dragStartX = 0;
    let dragStartY = 0;
    let wasDragged = false;
    const markStart = (pt) => {
      dragStartX = pt.clientX;
      dragStartY = pt.clientY;
      wasDragged = false;
    };
    const markMove = (pt) => {
      if (Math.hypot(pt.clientX - dragStartX, pt.clientY - dragStartY) > 6) {
        wasDragged = true;
      }
    };
    elements.pausedContextSentence.addEventListener('pointerdown', (e) => markStart(e), { passive: true });
    elements.pausedContextSentence.addEventListener('pointermove', (e) => markMove(e), { passive: true });
    elements.pausedContextSentence.addEventListener('touchstart', (e) => { if (e.touches[0]) markStart(e.touches[0]); }, { passive: true });
    elements.pausedContextSentence.addEventListener('touchmove', (e) => {
      if (e.touches[0]) markMove(e.touches[0]);
      e.stopPropagation();
    }, { passive: true });
    elements.pausedContextSentence.addEventListener('click', (e) => {
      if (wasDragged) {
        e.stopPropagation();
        e.preventDefault();
        wasDragged = false;
      }
    });
    elements.pausedContextSentence.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  }

  elements.readerEtaBadge.addEventListener('click', () => {
    AppState.etaMode = AppState.etaMode === 'chapter' ? 'book' : 'chapter';
    updateEtaDisplay();
  });

  elements.btnPrevSection.addEventListener('click', (e) => {
    e.stopPropagation();
    const { prev } = getPrevCurrentNextChapter(AppState.currentIndex, AppState.activeBook, AppState.activeHeadingObj);
    if (prev) showChapterHeadingOnStage(prev);
  });

  elements.btnSkipSection.addEventListener('click', (e) => {
    e.stopPropagation();
    const { next } = getPrevCurrentNextChapter(AppState.currentIndex, AppState.activeBook, AppState.activeHeadingObj);
    if (next) showChapterHeadingOnStage(next);
  });

  elements.btnPlayToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePlay();
  });
  if (elements.btnCancelCountdown) {
    elements.btnCancelCountdown.addEventListener('click', (e) => {
      e.stopPropagation();
      pauseReading();
    });
  }
  elements.readerStage.addEventListener('click', togglePlay);

  if (elements.btnRewindSentence) {
    elements.btnRewindSentence.addEventListener('click', (e) => {
      e.stopPropagation();
      rewindToSentenceStart();
    });
  }
  elements.btnStepBack10.addEventListener('click', (e) => { e.stopPropagation(); stepWords(-10); });
  elements.btnStepBack1.addEventListener('click', (e) => { e.stopPropagation(); stepWords(-1); });
  elements.btnStepFwd1.addEventListener('click', (e) => { e.stopPropagation(); stepWords(1); });
  elements.btnStepFwd10.addEventListener('click', (e) => { e.stopPropagation(); stepWords(10); });

  elements.btnReaderSettingsTrigger.addEventListener('click', () => {
    pauseReading();
    elements.readerSettingsModal.classList.remove('hidden');
  });
  elements.readerSettingsBackdrop.addEventListener('click', () => elements.readerSettingsModal.classList.add('hidden'));
  elements.btnCloseSettingsModal.addEventListener('click', () => elements.readerSettingsModal.classList.add('hidden'));

  elements.modalWpmSlider.addEventListener('input', (e) => setWpm(parseInt(e.target.value, 10)));
  elements.settingsWpmSlider.addEventListener('input', (e) => setWpm(parseInt(e.target.value, 10)));

  elements.settingSmartPdfClean.addEventListener('change', (e) => {
    AppState.smartPdfClean = e.target.checked;
    bookStore.savePreferencesSnapshot(AppState);
  });
  elements.settingDynamicLength.addEventListener('change', (e) => {
    AppState.dynamicLength = e.target.checked;
    bookStore.savePreferencesSnapshot(AppState);
  });
  elements.settingPunctuationPause.addEventListener('change', (e) => {
    AppState.punctuationPause = e.target.checked;
    bookStore.savePreferencesSnapshot(AppState);
  });
  elements.settingWarmTint.addEventListener('change', (e) => {
    applyWarmTint(e.target.checked);
  });
  if (elements.settingRampUp) {
    elements.settingRampUp.addEventListener('change', (e) => {
      AppState.rampUp = e.target.checked;
      bookStore.savePreferencesSnapshot(AppState);
    });
  }
  if (elements.settingPacerMode) {
    elements.settingPacerMode.addEventListener('change', (e) => {
      AppState.pacerMode = e.target.checked;
      AppState.pacerLastStepIndex = Math.floor(activeReadingTimer.getElapsedMs() / 60000);
      bookStore.savePreferencesSnapshot(AppState);
    });
  }
  document.querySelectorAll('.daily-goal-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setDailyWordGoal(parseInt(btn.dataset.goal, 10));
    });
  });
  if (elements.btnExportBackup) {
    elements.btnExportBackup.addEventListener('click', exportLibraryBackupFile);
  }
  if (elements.btnImportBackup && elements.inputBackupFile) {
    elements.btnImportBackup.addEventListener('click', () => elements.inputBackupFile.click());
    elements.inputBackupFile.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      void handleImportBackupFile(file);
    });
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (elements.btnInstallPwa) {
      elements.btnInstallPwa.classList.remove('hidden');
    }
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (elements.btnInstallPwa) {
      elements.btnInstallPwa.classList.add('hidden');
    }
    showToast('Odak cihaza kuruldu!', '📲', 2600);
  });
  if (elements.btnInstallPwa) {
    elements.btnInstallPwa.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch (e) {}
      deferredInstallPrompt = null;
      elements.btnInstallPwa.classList.add('hidden');
    });
  }
  if (elements.settingPausedContext) {
    elements.settingPausedContext.addEventListener('change', (e) => {
      AppState.pausedContext = e.target.checked;
      bookStore.savePreferencesSnapshot(AppState);
      updateProgressAndSkipUI();
    });
  }
  if (elements.settingEyeBreak) {
    elements.settingEyeBreak.addEventListener('change', (e) => {
      AppState.eyeBreak = e.target.checked;
      bookStore.savePreferencesSnapshot(AppState);
    });
  }

  document.querySelectorAll('.theme-choice-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.dataset.theme;
      applyTheme(nextTheme);
      if ((nextTheme === 'sepia' || nextTheme === 'light') && AppState.orpColor === '#f59e0b') {
        const rec = THEME_RECOMMENDED_ORP[nextTheme];
        if (rec && rec.color) {
          applyOrpColor(rec.color);
        }
      }
    });
  });
  document.querySelectorAll('.font-choice-btn').forEach(btn => {
    btn.addEventListener('click', () => applyFont(btn.dataset.font));
  });
  document.querySelectorAll('.size-choice-btn').forEach(btn => {
    btn.addEventListener('click', () => applyFontSize(btn.dataset.size));
  });
  document.querySelectorAll('.orp-color-btn').forEach(btn => {
    btn.addEventListener('click', () => applyOrpColor(btn.dataset.color));
  });

  // Calibration modal listeners
  if (elements.btnOpenCalibration) {
    elements.btnOpenCalibration.addEventListener('click', () => {
      calState.index = 0;
      updateCalibrationWpm(AppState.wpm);
      renderCalibrationWord();
      stopCalibrationPlayback();
      elements.calibrationModal.classList.remove('hidden');
    });
  }
  if (elements.btnCloseCalibration) {
    elements.btnCloseCalibration.addEventListener('click', () => {
      stopCalibrationPlayback();
      elements.calibrationModal.classList.add('hidden');
    });
  }
  if (elements.calWpmSlider) {
    elements.calWpmSlider.addEventListener('input', (e) => updateCalibrationWpm(parseInt(e.target.value, 10)));
  }
  if (elements.btnCalSlower) {
    elements.btnCalSlower.addEventListener('click', () => updateCalibrationWpm(calState.wpm - 50));
  }
  if (elements.btnCalFaster) {
    elements.btnCalFaster.addEventListener('click', () => updateCalibrationWpm(calState.wpm + 50));
  }
  if (elements.btnCalToggle) {
    elements.btnCalToggle.addEventListener('click', () => {
      if (calState.isPlaying) {
        stopCalibrationPlayback();
      } else {
        calState.isPlaying = true;
        elements.btnCalToggle.textContent = 'Durdur';
        stepCalibrationLoop();
      }
    });
  }
  if (elements.btnCalApply) {
    elements.btnCalApply.addEventListener('click', () => {
      stopCalibrationPlayback();
      setWpm(calState.wpm);
      elements.calibrationModal.classList.add('hidden');
      showToast(`Okuma hızı ${calState.wpm} WPM olarak ayarlandı.`, '⚡', 2500);
    });
  }

  elements.btnCompletionRestart.addEventListener('click', () => {
    elements.completionModal.classList.add('hidden');
    AppState.currentIndex = 0;
    restorePacerBaseWpm();
    AppState.sessionWordsCount = 0;
    AppState.pacerLastStepIndex = 0;
    activeReadingTimer.reset();
    hideChapterHeadingOnStage();
    pauseReading();
    updateReaderDisplay();
  });
  elements.btnCompletionHome.addEventListener('click', () => {
    elements.completionModal.classList.add('hidden');
    closeReader();
  });
  elements.btnCopyShare.addEventListener('click', () => {
    const textToCopy = elements.shareCopyText.dataset.rawShare || buildShareText(AppState.activeBook?.title, AppState.wpm, 60);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textToCopy);
    } else {
      const ta = document.createElement('textarea');
      ta.value = textToCopy;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    elements.shareBtnLabel.textContent = 'Kopyalandı! ✓';
    setTimeout(() => { elements.shareBtnLabel.textContent = 'Davet Metnini Kopyala'; }, 2000);
  });

  elements.btnClearData.addEventListener('click', () => {
    elements.resetConfirmBox.classList.remove('hidden');
    elements.btnClearData.classList.add('hidden');
  });
  elements.btnConfirmDeleteNo.addEventListener('click', () => {
    elements.resetConfirmBox.classList.add('hidden');
    elements.btnClearData.classList.remove('hidden');
  });
  elements.btnConfirmDeleteYes.addEventListener('click', () => {
    AppState.books = [];
    AppState.bookmarks = [];
    void bookStore.clearBooksAndBookmarks();
    renderLibrary();
    elements.resetConfirmBox.classList.add('hidden');
    elements.btnClearData.classList.remove('hidden');
    showToast('Tüm veriler silindi.', '🧹', 2500);
  });

  window.addEventListener('beforeunload', () => {
    void bookStore.flushAllPending();
  });

  window.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
    if (elements.viewReader.classList.contains('hidden')) return;
    if (!isReaderShortcutAllowed(e, getOpenReaderDialog())) return;

    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      stepWords(e.shiftKey ? -10 : -1);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      stepWords(e.shiftKey ? 10 : 1);
    } else if (e.code === 'ArrowUp') {
      e.preventDefault();
      setWpm(AppState.wpm + 25);
      showToast(`${AppState.wpm} WPM`, '⚡', 900);
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      setWpm(AppState.wpm - 25);
      showToast(`${AppState.wpm} WPM`, '⚡', 900);
    } else if (e.code === 'KeyB') {
      e.preventDefault();
      saveCurrentSentenceAsBookmark();
    } else if (e.code === 'KeyR') {
      e.preventDefault();
      rewindToSentenceStart();
    } else if (e.code === 'KeyT') {
      e.preventDefault();
      if (!elements.tocModal.classList.contains('hidden')) {
        elements.tocModal.classList.add('hidden');
      } else if (AppState.activeBook && AppState.activeBook.chapters && AppState.activeBook.chapters.length > 0) {
        openTocModal();
      }
    } else if (e.code === 'KeyF') {
      e.preventDefault();
      if (!elements.fulltextModal.classList.contains('hidden')) {
        closeFullTextModal();
      } else {
        openFullTextModal();
      }
    } else if (e.code === 'Escape') {
      if (!elements.tocModal.classList.contains('hidden')) {
        elements.tocModal.classList.add('hidden');
      } else if (!elements.completionModal.classList.contains('hidden')) {
        elements.completionModal.classList.add('hidden');
      } else if (!elements.fulltextModal.classList.contains('hidden')) {
        closeFullTextModal();
      } else if (!elements.readerSettingsModal.classList.contains('hidden')) {
        elements.readerSettingsModal.classList.add('hidden');
      } else {
        closeReader();
      }
    }
  });
}

async function initApp() {
  const prefs = bookStore.loadPreferences(AppState.todayDateStr);
  Object.assign(AppState, prefs);

  const loaded = await bookStore.loadInitialLibraryAndBookmarks();
  AppState.books = loaded.books;
  AppState.bookmarks = loaded.bookmarks;

  applyTheme(AppState.theme);
  applyFont(AppState.font);
  applyFontSize(AppState.fontSize);
  applyOrpColor(AppState.orpColor);
  applyWarmTint(AppState.warmTint);
  setWpm(AppState.wpm);

  elements.settingSmartPdfClean.checked = AppState.smartPdfClean;
  elements.settingDynamicLength.checked = AppState.dynamicLength;
  elements.settingPunctuationPause.checked = AppState.punctuationPause;
  if (elements.settingRampUp) elements.settingRampUp.checked = AppState.rampUp;
  if (elements.settingPacerMode) elements.settingPacerMode.checked = Boolean(AppState.pacerMode);
  if (elements.settingPausedContext) elements.settingPausedContext.checked = AppState.pausedContext;
  if (elements.settingEyeBreak) elements.settingEyeBreak.checked = AppState.eyeBreak;
  setDailyWordGoal(AppState.dailyWordGoal);

  initEventListeners();
  renderLibrary();
  document.addEventListener('visibilitychange', () => {
    // The browser drops the screen lock when the page is hidden; take it again when reading continues
    if (document.visibilityState === 'visible' && AppState.isPlaying) {
      void acquireScreenWakeLock();
    }
  });
  requestPersistentStorage();
  updateBackupStatusLabel();
  maybeRemindBackup();
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    const hadServiceWorkerController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // The first install also takes control; only a replaced version needs to be announced
      if (hadServiceWorkerController) {
        showToast('Yeni sürüm indirildi: uygulamayı yeniden açınca geçerli olur', '🔄', 6000);
      }
    });
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  if (loaded.loadFailed) {
    showToast('Kayıtlı kitaplık şu anda okunamıyor. Kayıtlarınız silinmedi, lütfen sayfayı yenileyin.', '⚠️', 10000);
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => void initApp());
} else {
  void initApp();
}
