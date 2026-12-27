/**
 * Bookmarks View Controller
 * Renders saved sentence quotes, inline personal note editor,
 * PNG quote card export, clipboard copy, jump-to-reader, and delete.
 */

import { escapeHtml } from '../core/turkish-text.js';
import { exportBookmarkCardPng } from './quote-card.js';

export function createBookmarksView({
  elements,
  state,
  bookStore,
  onOpenReader,
  onShowToast
}) {
  function renderBookmarks() {
    elements.bookmarksList.innerHTML = '';
    if (!state.bookmarks || state.bookmarks.length === 0) {
      elements.bookmarksEmpty.classList.remove('hidden');
      elements.bookmarksList.classList.add('hidden');
      return;
    }

    elements.bookmarksEmpty.classList.add('hidden');
    elements.bookmarksList.classList.remove('hidden');

    state.bookmarks.forEach(bm => {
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
        void bookStore.persistBookmarksNow(state.bookmarks);
        renderBookmarks();
        onShowToast(bm.note ? 'Not kaydedildi' : 'Not temizlendi', '📝', 1800);
      });

      card.querySelector('.btn-bm-card').addEventListener('click', () => {
        exportBookmarkCardPng(bm, { theme: state.theme, orpColor: state.orpColor });
        onShowToast('Görsel alıntı kartı indirildi', '🖼️', 2200);
      });

      card.querySelector('.btn-bm-jump').addEventListener('click', () => {
        const targetBook = state.books.find(b => b.id === bm.bookId);
        if (targetBook) {
          onOpenReader(targetBook, bm.wordIndex, false, false);
        } else {
          onShowToast('Bu kitaba ait metin kitaplıktan silinmiş.', '⚠️', 2500);
        }
      });

      card.querySelector('.btn-bm-copy').addEventListener('click', () => {
        const baseCopy = `“${bm.sentence}” — ${bm.bookTitle} (Sayfa ${bm.page})`;
        const copyStr = bm.note ? `${baseCopy}\nNot: ${bm.note}` : baseCopy;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(copyStr);
        }
        onShowToast('Alıntı panoya kopyalandı', '📋', 2000);
      });

      card.querySelector('.btn-bm-del').addEventListener('click', () => {
        state.bookmarks = state.bookmarks.filter(x => x.id !== bm.id);
        void bookStore.persistBookmarksNow(state.bookmarks);
        renderBookmarks();
      });

      elements.bookmarksList.appendChild(card);
    });
  }

  return { renderBookmarks };
}
