/**
 * Chunked / Windowed Virtual Full-Text Modal Renderer
 * Renders chunks of 600 words on demand around the active word index so
 * even 100,000+ word PDFs open instantaneously without freezing the browser,
 * while formatting chapters, group labels, subtle page breaks, and readable paragraphs
 * like a clean Word / e-book document.
 */

export const FULLTEXT_CHUNK_SIZE = 600;

export function createVirtualFullTextRenderer({
  containerEl,
  scrollRootEl,
  onWordSelect
}) {
  let activeObserver = null;
  let currentWords = [];
  let activeWordIndex = 0;
  let chapterMap = new Map();
  let pageBreakMap = new Map();
  let docTitle = '';
  let loadedStartChunk = 0;
  let loadedEndChunk = 0;
  let totalChunks = 0;

  // prependEarlierChunk keeps the text in place itself. The scroll anchoring of the browser
  // would add the same correction a second time.
  scrollRootEl.style.overflowAnchor = 'none';

  function buildMetaMaps(meta = {}) {
    chapterMap = new Map();
    pageBreakMap = new Map();
    docTitle = meta.bookTitle ? String(meta.bookTitle).trim() : '';

    const chapters = Array.isArray(meta.chapters) ? meta.chapters : [];
    let lastShownGroup = '';
    chapters.forEach(ch => {
      if (!ch || typeof ch.wordIndex !== 'number') return;
      const wIdx = ch.wordIndex;
      const title = String(ch.title || '').trim();
      const group = String(ch.group || '').trim();
      if (!title) return;

      const list = chapterMap.get(wIdx) || [];
      if (!list.some(item => item.title === title)) {
        const showGroup = Boolean(group && group !== title && group !== lastShownGroup);
        if (group) lastShownGroup = group;
        list.push({ title, group: showGroup ? group : '', page: ch.page || null });
        chapterMap.set(wIdx, list);
      }
    });

    const pbs = Array.isArray(meta.pageBreakIndices) ? meta.pageBreakIndices : [];
    if (pbs.length > 1) {
      pbs.forEach(pb => {
        if (pb && typeof pb.wordIndex === 'number' && pb.pageNumber) {
          pageBreakMap.set(pb.wordIndex, pb.pageNumber);
        }
      });
    }
  }

  function buildChunkElement(chunkIdx) {
    const start = chunkIdx * FULLTEXT_CHUNK_SIZE;
    const end = Math.min(currentWords.length, start + FULLTEXT_CHUNK_SIZE);

    const wrapper = document.createElement('div');
    wrapper.className = 'space-y-1 mb-2 select-none';
    wrapper.dataset.chunkIndex = String(chunkIdx);

    const frag = document.createDocumentFragment();
    let currentPara = null;
    let paraWordCount = 0;

    function flushPara() {
      if (currentPara) {
        frag.appendChild(currentPara);
        currentPara = null;
        paraWordCount = 0;
      }
    }

    if (chunkIdx === 0 && docTitle) {
      const titleBox = document.createElement('div');
      titleBox.className = 'pb-3 mb-4 border-b border-[var(--card-border)]';
      const titleText = document.createElement('div');
      titleText.className = 'text-base sm:text-lg font-bold tracking-tight text-[var(--text-main)]';
      titleText.textContent = docTitle;
      titleBox.appendChild(titleText);
      frag.appendChild(titleBox);
    }

    const sentenceEndRx = /[.!?…][”"’')]*$/;

    for (let idx = start; idx < end; idx++) {
      if (chapterMap.has(idx)) {
        flushPara();
        const chList = chapterMap.get(idx);
        chList.forEach(ch => {
          const chBlock = document.createElement('div');
          chBlock.dataset.wordIdx = String(idx);
          chBlock.className = 'mt-5 mb-2.5 pt-3 border-t border-[var(--card-border)]/70 cursor-pointer group';

          if (ch.group) {
            const grpEl = document.createElement('div');
            grpEl.className = 'text-[10px] font-bold uppercase tracking-wider text-[var(--orp-color)] mb-0.5';
            grpEl.textContent = ch.group;
            chBlock.appendChild(grpEl);
          }

          const row = document.createElement('div');
          row.className = 'flex items-baseline justify-between gap-3';

          const headingEl = document.createElement('div');
          headingEl.className = 'text-sm sm:text-base font-bold text-[var(--text-main)] group-hover:text-[var(--orp-color)] transition leading-snug';
          headingEl.textContent = ch.title;
          row.appendChild(headingEl);

          if (ch.page) {
            const pgEl = document.createElement('span');
            pgEl.className = 'text-[10px] font-mono text-[var(--text-muted)] shrink-0';
            pgEl.textContent = `s. ${ch.page}`;
            row.appendChild(pgEl);
          }

          chBlock.appendChild(row);
          frag.appendChild(chBlock);
        });
      } else if (idx > 0 && pageBreakMap.has(idx)) {
        const pgNum = pageBreakMap.get(idx);
        if (sentenceEndRx.test(currentWords[idx - 1] || '')) {
          flushPara();
          const pgDivider = document.createElement('div');
          pgDivider.className = 'my-2.5 flex items-center gap-2 text-[10px] font-mono text-[var(--text-muted)]/60 select-none';
          const lineL = document.createElement('span');
          lineL.className = 'flex-1 h-px bg-[var(--card-border)]/50';
          const lbl = document.createElement('span');
          lbl.textContent = `Sayfa ${pgNum}`;
          const lineR = document.createElement('span');
          lineR.className = 'flex-1 h-px bg-[var(--card-border)]/50';
          pgDivider.appendChild(lineL);
          pgDivider.appendChild(lbl);
          pgDivider.appendChild(lineR);
          frag.appendChild(pgDivider);
        } else {
          if (!currentPara) {
            currentPara = document.createElement('p');
            currentPara.className = 'mb-3.5 leading-7 text-[15px] text-[var(--text-main)]';
          }
          if (paraWordCount > 0) {
            currentPara.appendChild(document.createTextNode(' '));
          }
          const inlinePg = document.createElement('span');
          inlinePg.className = 'inline-block mx-1 px-1.5 py-0.5 rounded bg-[var(--card-bg)] border border-[var(--card-border)] text-[9px] font-mono text-[var(--text-muted)] align-middle select-none';
          inlinePg.textContent = `s. ${pgNum}`;
          currentPara.appendChild(inlinePg);
          paraWordCount++;
        }
      }

      if (!currentPara) {
        currentPara = document.createElement('p');
        currentPara.className = 'mb-3.5 leading-7 text-[15px] text-[var(--text-main)]';
      }

      if (paraWordCount > 0) {
        currentPara.appendChild(document.createTextNode(' '));
      }

      const span = document.createElement('span');
      span.textContent = currentWords[idx];
      span.dataset.wordIdx = String(idx);
      const isCurrent = idx === activeWordIndex;
      span.className =
        'cursor-pointer hover:underline rounded transition ' +
        (isCurrent
          ? 'bg-[var(--orp-color)]/20 text-[var(--orp-color)] ring-1 ring-[var(--orp-color)]/50 font-semibold px-1.5 py-0.5'
          : 'px-0.5 py-0.5 hover:bg-neutral-500/15 text-[var(--text-main)]');
      currentPara.appendChild(span);
      paraWordCount++;

      if (paraWordCount >= 45 && sentenceEndRx.test(currentWords[idx] || '') && idx + 1 < end) {
        flushPara();
      }
    }

    flushPara();
    wrapper.appendChild(frag);
    return wrapper;
  }

  function disconnectObserver() {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
  }

  function renderWindow(words, currentIndex, meta = {}) {
    disconnectObserver();
    currentWords = words || [];
    activeWordIndex = Math.max(0, Math.min(Math.max(0, currentWords.length - 1), currentIndex || 0));
    buildMetaMaps(meta);
    containerEl.innerHTML = '';

    if (currentWords.length === 0) return;

    totalChunks = Math.ceil(currentWords.length / FULLTEXT_CHUNK_SIZE);
    const centerChunk = Math.floor(activeWordIndex / FULLTEXT_CHUNK_SIZE);
    loadedStartChunk = Math.max(0, centerChunk - 1);
    loadedEndChunk = Math.min(totalChunks - 1, centerChunk + 1);

    const topSentinel = document.createElement('div');
    topSentinel.id = 'fulltext-top-sentinel';
    topSentinel.className = 'py-2 text-center text-[11px] text-[var(--text-muted)]';

    const chunksHost = document.createElement('div');
    chunksHost.id = 'fulltext-chunks-host';

    const bottomSentinel = document.createElement('div');
    bottomSentinel.id = 'fulltext-bottom-sentinel';
    bottomSentinel.className = 'py-2 text-center text-[11px] text-[var(--text-muted)]';

    for (let c = loadedStartChunk; c <= loadedEndChunk; c++) {
      chunksHost.appendChild(buildChunkElement(c));
    }

    function updateSentinels() {
      if (loadedStartChunk > 0) {
        topSentinel.innerHTML = `<button type="button" class="px-3 py-1 rounded-lg border border-[var(--card-border)] hover:border-[var(--text-muted)] text-[10px]">Önceki bölümü yükle (${loadedStartChunk * FULLTEXT_CHUNK_SIZE} kelime önce)</button>`;
        topSentinel.classList.remove('hidden');
      } else {
        topSentinel.innerHTML = '';
        topSentinel.classList.add('hidden');
      }
      if (loadedEndChunk < totalChunks - 1) {
        bottomSentinel.innerHTML = `<button type="button" class="px-3 py-1 rounded-lg border border-[var(--card-border)] hover:border-[var(--text-muted)] text-[10px]">Devamını yükle (${currentWords.length - (loadedEndChunk + 1) * FULLTEXT_CHUNK_SIZE} kelime kaldı)</button>`;
        bottomSentinel.classList.remove('hidden');
      } else {
        bottomSentinel.innerHTML = '';
        bottomSentinel.classList.add('hidden');
      }
    }

    function prependEarlierChunk() {
      if (loadedStartChunk <= 0) return;
      const prevScrollHeight = scrollRootEl.scrollHeight;
      loadedStartChunk--;
      chunksHost.insertBefore(buildChunkElement(loadedStartChunk), chunksHost.firstChild);
      const delta = scrollRootEl.scrollHeight - prevScrollHeight;
      scrollRootEl.scrollTop += delta;
      updateSentinels();
    }

    function appendNextChunk() {
      if (loadedEndChunk >= totalChunks - 1) return;
      loadedEndChunk++;
      chunksHost.appendChild(buildChunkElement(loadedEndChunk));
      updateSentinels();
    }

    topSentinel.addEventListener('click', prependEarlierChunk);
    bottomSentinel.addEventListener('click', appendNextChunk);

    // Event delegation for fast click handling across thousands of words and headings
    chunksHost.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('[data-word-idx]') : e.target;
      if (target && target.dataset && target.dataset.wordIdx !== undefined) {
        const idx = parseInt(target.dataset.wordIdx, 10);
        if (!Number.isNaN(idx) && onWordSelect) {
          onWordSelect(idx);
        }
      }
    });

    containerEl.appendChild(topSentinel);
    containerEl.appendChild(chunksHost);
    containerEl.appendChild(bottomSentinel);
    updateSentinels();

    if (typeof IntersectionObserver !== 'undefined') {
      activeObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            if (entry.target === topSentinel) {
              prependEarlierChunk();
            } else if (entry.target === bottomSentinel) {
              appendNextChunk();
            }
          });
        },
        { root: scrollRootEl, rootMargin: '180px' }
      );
      activeObserver.observe(topSentinel);
      activeObserver.observe(bottomSentinel);
    }

    setTimeout(() => {
      const activeSpan = chunksHost.querySelector(`span[data-word-idx="${activeWordIndex}"]`);
      if (activeSpan) {
        activeSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
  }

  return {
    renderWindow,
    disconnectObserver
  };
}
