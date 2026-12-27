/**
 * Client-side visual quote share card generator (HTML5 Canvas -> PNG).
 * Zero external dependencies; works 100% offline.
 */

export const QUOTE_CARD_PALETTES = {
  slate: { bg: '#121214', card: '#1c1c20', border: '#27272a', textMain: '#f4f4f5', textMuted: '#a1a1aa' },
  navy: { bg: '#0b1324', card: '#131f38', border: '#1e3054', textMain: '#e8f0fe', textMuted: '#8ba3c7' },
  sage: { bg: '#151d18', card: '#1f2b23', border: '#2b3a30', textMain: '#ecf3ed', textMuted: '#879a8e' },
  espresso: { bg: '#1a1412', card: '#261d1a', border: '#382b26', textMain: '#f5ebe6', textMuted: '#a8948a' },
  oled: { bg: '#000000', card: '#0e0e10', border: '#1a1a1d', textMain: '#e4e4e7', textMuted: '#71717a' },
  sepia: { bg: '#f7f1e5', card: '#ece3d2', border: '#ded0ba', textMain: '#33261d', textMuted: '#7a6655' },
  light: { bg: '#f8fafc', card: '#ffffff', border: '#e2e8f0', textMain: '#0f172a', textMuted: '#64748b' }
};

export function getQuoteCardPalette(themeName, orpColor) {
  const palette = QUOTE_CARD_PALETTES[themeName] || QUOTE_CARD_PALETTES.slate;
  const accent = (!orpColor || orpColor === 'monochrome' || orpColor === 'none')
    ? palette.textMain
    : orpColor;
  return { ...palette, accent };
}

export function wrapCardTextLines(text, maxWidth, measureFn, maxLines = 14) {
  const safeText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!safeText) return [];
  const safeMaxWidth = Math.max(10, Number(maxWidth) || 700);
  const safeMaxLines = Math.max(1, Math.floor(Number(maxLines) || 14));
  const measure = typeof measureFn === 'function' ? measureFn : (s) => s.length * 10;

  const rawWords = safeText.split(' ');
  const lines = [];
  let current = '';
  let truncated = false;

  const breakLongWord = (word) => {
    const chunks = [];
    let part = '';
    for (let i = 0; i < word.length; i++) {
      const candidate = part + word[i];
      if (part && measure(candidate) > safeMaxWidth) {
        chunks.push(part);
        part = word[i];
      } else {
        part = candidate;
      }
    }
    if (part) chunks.push(part);
    return chunks;
  };

  for (let i = 0; i < rawWords.length; i++) {
    const word = rawWords[i];
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= safeMaxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
      if (lines.length >= safeMaxLines) {
        truncated = true;
        break;
      }
    }

    if (measure(word) > safeMaxWidth) {
      const parts = breakLongWord(word);
      for (let p = 0; p < parts.length; p++) {
        if (p < parts.length - 1) {
          lines.push(parts[p]);
          if (lines.length >= safeMaxLines) {
            truncated = true;
            break;
          }
        } else {
          current = parts[p];
        }
      }
      if (truncated) break;
    } else {
      current = word;
    }
  }

  if (!truncated && current) {
    if (lines.length >= safeMaxLines) {
      truncated = true;
    } else {
      lines.push(current);
    }
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1].replace(/[\s,;:.…]+$/, '');
    while (last.length > 1 && measure(`${last}…`) > safeMaxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }

  return lines;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderBookmarkCardCanvas(bm, { theme = 'slate', orpColor = '#f59e0b' } = {}) {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  const palette = getQuoteCardPalette(theme, orpColor);

  // Outer canvas background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Elevated card surface
  const pad = 64;
  const cardX = pad;
  const cardY = pad;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 44);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  const innerX = cardX + 84;
  const innerW = cardW - 168;

  // Top Odak mark (reticle + label)
  const logoY = cardY + 92;
  ctx.fillStyle = palette.accent;
  drawRoundedRectPath(ctx, innerX, logoY - 22, 6, 44, 3);
  ctx.fill();
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.textBaseline = 'middle';
  ctx.fillText('ODAK', innerX + 24, logoY + 1);

  // Decorative opening quote mark
  ctx.font = '700 130px "Newsreader", Georgia, serif';
  ctx.fillStyle = palette.accent;
  ctx.globalAlpha = 0.25;
  ctx.textBaseline = 'top';
  ctx.fillText('“', innerX - 10, logoY + 48);
  ctx.globalAlpha = 1;

  // Quote body (auto-sized for balance)
  const sentence = String((bm && bm.sentence) || '').trim();
  const note = String((bm && bm.note) || '').trim();
  let quoteFontPx = 34;
  let quoteLineHeight = 56;
  let maxQuoteLines = 12;
  if (sentence.length <= 120) {
    quoteFontPx = 50;
    quoteLineHeight = 76;
    maxQuoteLines = 8;
  } else if (sentence.length <= 220) {
    quoteFontPx = 42;
    quoteLineHeight = 64;
    maxQuoteLines = 10;
  }

  ctx.font = `italic 500 ${quoteFontPx}px "Newsreader", Georgia, serif`;
  ctx.fillStyle = palette.textMain;
  const quoteLines = wrapCardTextLines(`“${sentence}”`, innerW, (s) => ctx.measureText(s).width, maxQuoteLines);

  const footerDividerY = cardY + cardH - 180;
  const quoteAreaTop = logoY + 150;
  const noteBlockHeight = note ? 190 : 0;
  const quoteAreaBottom = footerDividerY - 40 - noteBlockHeight;
  const totalQuoteH = quoteLines.length * quoteLineHeight;
  let textY = quoteAreaTop + Math.max(0, (quoteAreaBottom - quoteAreaTop - totalQuoteH) / 2);

  quoteLines.forEach(line => {
    ctx.fillText(line, innerX, textY);
    textY += quoteLineHeight;
  });

  // Optional personal note callout
  if (note) {
    const noteY = footerDividerY - 175;
    ctx.font = '500 28px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    const noteLines = wrapCardTextLines(note, innerW - 44, (s) => ctx.measureText(s).width, 3);
    const barH = Math.max(48, noteLines.length * 40 + 18);
    ctx.fillStyle = palette.accent;
    drawRoundedRectPath(ctx, innerX, noteY, 6, barH, 3);
    ctx.fill();

    ctx.fillStyle = palette.textMuted;
    let ny = noteY + 8;
    noteLines.forEach(line => {
      ctx.fillText(line, innerX + 26, ny);
      ny += 40;
    });
  }

  // Bottom hairline divider
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerX, footerDividerY);
  ctx.lineTo(innerX + innerW, footerDividerY);
  ctx.stroke();

  // Footer left: book title + chapter + page
  const bookTitle = String((bm && bm.bookTitle) || 'Metin');
  const chapterPart = bm && bm.chapterTitle ? ` · ${bm.chapterTitle}` : '';
  const pageText = bm && bm.page ? `Sayfa ${bm.page}` : '';

  ctx.textBaseline = 'top';
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = palette.textMain;
  const maxMetaW = innerW - 240;
  const titleLines = wrapCardTextLines(`${bookTitle}${chapterPart}`, maxMetaW, (s) => ctx.measureText(s).width, 1);
  ctx.fillText(titleLines[0] || bookTitle, innerX, footerDividerY + 38);

  if (pageText) {
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillStyle = palette.accent;
    ctx.fillText(pageText, innerX, footerDividerY + 82);
  }

  // Footer right: subtle branding badge
  ctx.textAlign = 'right';
  ctx.font = '500 24px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Odak ile okundu', innerX + innerW, footerDividerY + 60);
  ctx.textAlign = 'left';

  return canvas;
}

export function exportBookmarkCardPng(bm, options = {}) {
  const canvas = renderBookmarkCardCanvas(bm, options);
  const rawSlug = String((bm && bm.bookTitle) || 'alinti')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'alinti';
  const pageSlug = bm && bm.page ? `-s${bm.page}` : '';
  const filename = `odak-alinti-${rawSlug}${pageSlug}.png`;

  const triggerDownload = (href, revokeLater = false) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (revokeLater) {
      setTimeout(() => URL.revokeObjectURL(href), 1500);
    }
  };

  if (typeof canvas.toBlob === 'function') {
    canvas.toBlob((blob) => {
      if (blob) {
        triggerDownload(URL.createObjectURL(blob), true);
      } else {
        triggerDownload(canvas.toDataURL('image/png'));
      }
    }, 'image/png');
    return true;
  }

  triggerDownload(canvas.toDataURL('image/png'));
  return true;
}
