/**
 * Library View Controller
 * Renders book cards, search/status filter state, quick resume card,
 * inline rename, and book deletion.
 */

import { escapeHtml } from '../core/turkish-text.js';
import { findLastReadBook, filterLibraryBooks } from '../storage/book-store.js';

export function createLibraryView({
  elements,
  state,
  bookStore,
  parserVersion,
  onOpenReader,
  onRenderBookmarks,
  onShowToast,
  onUpdateStatsBanner,
  isDuplicateBookTitle
}) {
  function deleteBook(id) {
    state.books = state.books.filter(b => b.id !== id);
    void bookStore.persistBooksNow(state.books);
    renderLibrary();
    onShowToast('Metin silindi', '🗑️', 2000);
  }

  function renderLibrary() {
    elements.libraryList.innerHTML = '';
    const count = state.books.length;
    onUpdateStatsBanner();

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
      const isActive = btn.dataset.filter === state.libraryFilterStatus;
      if (isActive) {
        btn.classList.add('bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'border-[var(--text-main)]');
        btn.classList.remove('bg-[var(--card-bg)]', 'text-[var(--text-muted)]', 'border-[var(--card-border)]');
      } else {
        btn.classList.remove('bg-[var(--text-main)]', 'text-[var(--bg-color)]', 'border-[var(--text-main)]');
        btn.classList.add('bg-[var(--card-bg)]', 'text-[var(--text-muted)]', 'border-[var(--card-border)]');
      }
    });
    if (elements.btnClearLibrarySearch) {
      elements.btnClearLibrarySearch.classList.toggle('hidden', !state.librarySearchQuery);
    }

    const lastActiveBook = findLastReadBook(state.books);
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

    const filteredBooks = filterLibraryBooks(state.books, {
      query: state.librarySearchQuery,
      status: state.libraryFilterStatus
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
        (book.parserVersion || 1) < parserVersion;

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
          onShowToast('Metin adı boş bırakılamaz.', '⚠️', 2200);
          renameInput.focus();
          return;
        }
        if (isDuplicateBookTitle(nextTitle, book.id)) {
          onShowToast('Bu isimde başka bir metin zaten mevcut.', '⚠️', 2500);
          renameInput.focus();
          return;
        }
        if (nextTitle !== book.title) {
          book.title = nextTitle;
          let bmUpdated = false;
          state.bookmarks.forEach(bm => {
            if (bm.bookId === book.id) {
              bm.bookTitle = nextTitle;
              bmUpdated = true;
            }
          });
          void bookStore.persistBooksNow(state.books);
          if (bmUpdated) {
            void bookStore.persistBookmarksNow(state.bookmarks);
            onRenderBookmarks();
          }
          onShowToast('Metin adı güncellendi', '✏️', 2000);
        }
        renderLibrary();
      };

      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-delete-book, .btn-rename-book, .card-rename-row')) return;
        onOpenReader(book, null, false, false);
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

  return { renderLibrary, deleteBook };
}
