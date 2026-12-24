/**
 * Chunked / Windowed Virtual Full-Text Modal Renderer
 * Renders chunks of 600 words on demand around the active word index so
 * even 100,000+ word PDFs open instantaneously without freezing the browser.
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
  let loadedStartChunk = 0;
  let loadedEndChunk = 0;
  let totalChunks = 0;

  function buildChunkElement(chunkIdx) {
    const start = chunkIdx * FULLTEXT_CHUNK_SIZE;
    const end = Math.min(currentWords.length, start + FULLTEXT_CHUNK_SIZE);

    const wrapper = document.createElement('div');
    wrapper.className = 'flex flex-wrap gap-x-0.5 gap-y-1.5 leading-8 mb-2';
    wrapper.dataset.chunkIndex = String(chunkIdx);

    const frag = document.createDocumentFragment();
    for (let idx = start; idx < end; idx++) {
      const span = document.createElement('span');
      span.textContent = currentWords[idx];
      span.dataset.wordIdx = String(idx);
      const isCurrent = idx === activeWordIndex;
      span.className =
        'cursor-pointer hover:underline rounded transition ' +
        (isCurrent
          ? 'bg-[var(--orp-color)]/20 text-[var(--orp-color)] ring-1 ring-[var(--orp-color)]/50 font-semibold px-1.5 py-0.5'
          : 'px-0.5 py-0.5 hover:bg-neutral-800/40 text-[var(--text-main)]');
      frag.appendChild(span);
    }

    wrapper.appendChild(frag);
    return wrapper;
  }

  function disconnectObserver() {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
  }

  function renderWindow(words, currentIndex) {
    disconnectObserver();
    currentWords = words || [];
    activeWordIndex = Math.max(0, Math.min(Math.max(0, currentWords.length - 1), currentIndex || 0));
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

    // Event delegation for fast click handling across thousands of words
    chunksHost.addEventListener('click', (e) => {
      const target = e.target;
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
      const activeSpan = chunksHost.querySelector(`[data-word-idx="${activeWordIndex}"]`);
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
