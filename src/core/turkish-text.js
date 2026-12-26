/**
 * Pure Turkish text normalization, phonotactic syllable healing,
 * stray single-letter repair, tokenization, and matching utilities.
 * Zero DOM dependencies so it runs identically in browser app and test suite.
 */

export function trLower(str) {
  if (!str) return '';
  return String(str).toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
}

export function trUpper(str) {
  if (!str) return '';
  return String(str).toLocaleUpperCase('tr-TR');
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Quotes are escaped as well, so the result is safe inside attribute values too
export function escapeHtml(text) {
  if (!text) return '';
  return String(text).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

export function isBinaryContent(text) {
  if (!text) return false;
  const sample = text.slice(0, 1000);
  let suspiciousCount = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (code === 0 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) {
      suspiciousCount++;
    }
  }
  return suspiciousCount > 5;
}

export function normalizeTurkishChars(rawStr) {
  if (!rawStr) return '';
  let s = String(rawStr);

  // 1. Decode HTML/XML numeric and named entities
  if (s.includes('&')) {
    s = s
      .replace(/&#304;|&#x0*130;/gi, 'İ')
      .replace(/&#305;|&#x0*131;/gi, 'ı')
      .replace(/&#286;|&#x0*11e;/gi, 'Ğ')
      .replace(/&#287;|&#x0*11f;/gi, 'ğ')
      .replace(/&#350;|&#x0*15e;/gi, 'Ş')
      .replace(/&#351;|&#x0*15f;/gi, 'ş')
      .replace(/&#199;|&#x0*c7;|&Ccedil;/g, 'Ç')
      .replace(/&#231;|&#x0*e7;|&ccedil;/g, 'ç')
      .replace(/&#214;|&#x0*d6;|&Ouml;/g, 'Ö')
      .replace(/&#246;|&#x0*f6;|&ouml;/g, 'ö')
      .replace(/&#220;|&#x0*dc;|&Uuml;/g, 'Ü')
      .replace(/&#252;|&#x0*fc;|&uuml;/g, 'ü')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&amp;/gi, '&')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&ndash;/gi, '–')
      .replace(/&mdash;/gi, '—')
      .replace(/&hellip;/gi, '…');
  }

  // 2. Decode UTF-8 interpreted as Windows-1252 / Latin-1 mojibake
  if (/[ÃÄÅâ]/.test(s)) {
    s = s
      .replace(/Ã‡/g, 'Ç')
      .replace(/Ã§/g, 'ç')
      .replace(/Äž/g, 'Ğ')
      .replace(/ÄŸ/g, 'ğ')
      .replace(/Ä°/g, 'İ')
      .replace(/Ä±/g, 'ı')
      .replace(/Ã–/g, 'Ö')
      .replace(/Ã¶/g, 'ö')
      .replace(/Åž/g, 'Ş')
      .replace(/ÅŸ/g, 'ş')
      .replace(/Ãœ/g, 'Ü')
      .replace(/Ã¼/g, 'ü')
      .replace(/â€™/g, '’')
      .replace(/â€˜/g, '‘')
      .replace(/â€œ/g, '“')
      .replace(/â€\u009d/g, '”')
      .replace(/â€”/g, '—')
      .replace(/â€“/g, '–')
      .replace(/â€¦/g, '…');
  }

  // 3. Fix legacy Windows-1254 / ISO-8859-9 mis-mapped to Latin-1 in older PDFs
  s = s
    .replace(/\u00D0/g, 'Ğ')
    .replace(/\u00F0/g, 'ğ')
    .replace(/\u00DD/g, 'İ')
    .replace(/\u00FD/g, 'ı')
    .replace(/\u00DE/g, 'Ş')
    .replace(/\u00FE/g, 'ş');

  // 4. Expand PDF typographic ligatures
  s = s
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl');

  // 5. Fuse spacing/combining diacritics into proper Turkish characters
  s = s
    .replace(/C\s*[\u0327\u00B8]/g, 'Ç')
    .replace(/c\s*[\u0327\u00B8]/g, 'ç')
    .replace(/S\s*[\u0327\u00B8]/g, 'Ş')
    .replace(/s\s*[\u0327\u00B8]/g, 'ş')
    .replace(/G\s*[\u0306\u02D8]/g, 'Ğ')
    .replace(/g\s*[\u0306\u02D8]/g, 'ğ')
    .replace(/I\s*[\u0307\u02D9]/g, 'İ')
    .replace(/i\s*[\u0307\u02D9]/g, 'i')
    .replace(/O\s*[\u0308\u00A8]/g, 'Ö')
    .replace(/o\s*[\u0308\u00A8]/g, 'ö')
    .replace(/U\s*[\u0308\u00A8]/g, 'Ü')
    .replace(/u\s*[\u0308\u00A8]/g, 'ü');

  // 6. Standard Unicode NFC normalization + strip stray duplicate combining marks
  try {
    s = s.normalize('NFC');
  } catch (e) {}
  s = s
    .replace(/([ğĞ])[\u0306\u02D8]+/g, '$1')
    .replace(/([şŞçÇ])[\u0327\u00B8]+/g, '$1')
    .replace(/([İi])[\u0307\u02D9]+/g, '$1')
    .replace(/([öÖüÜ])[\u0308\u00A8]+/g, '$1');

  // 7. Repair known PDF/OCR corrupted 'Ğ' glyph artifacts (e.g. ÇA<".İDAŞ -> ÇAĞDAŞ) and stray </> in uppercase Turkish words
  s = s
    .replace(/([A-ZĞÜŞİÖÇ])<"\.[İI]([A-ZĞÜŞİÖÇ])/g, '$1Ğ$2')
    .replace(/([A-ZĞÜŞİÖÇ])<[”"'`.,]*\.[İI]([A-ZĞÜŞİÖÇ])/g, '$1Ğ$2')
    .replace(/([a-zğüşıöç])<"\.[iı]([a-zğüşıöç])/g, '$1ğ$2')
    .replace(/([A-ZĞÜŞİÖÇ]{2,})[<>]+([A-ZĞÜŞİÖÇ]+)/g, '$1$2')
    .replace(/([A-ZĞÜŞİÖÇ]+)[<>]+([A-ZĞÜŞİÖÇ]{2,})/g, '$1$2');

  return s;
}

export function isTrVowel(ch) {
  return /^[aeıioöuüAEIİOÖUÜ]$/.test(ch);
}

export function hasVowelHarmony(wordWithVowel, suffixText) {
  const vowels = wordWithVowel.match(/[aeıioöuüAEIİOÖUÜ]/g) || [];
  const sVowels = suffixText.match(/[aeıioöuüAEIİOÖUÜ]/g) || [];
  if (vowels.length === 0 || sVowels.length === 0) return true;
  const lastV = trLower(vowels[vowels.length - 1]);
  const firstSV = trLower(sVowels[0]);
  const backVowels = new Set(['a', 'ı', 'o', 'u']);
  return backVowels.has(lastV) === backVowels.has(firstSV);
}

export function isLikelyHeadlessStem(nextBare) {
  const lower = trLower(nextBare);
  return /^(aşarı|tatürk|oğru|onra|ırasında|ılında|ılları|üzyıl|lkesi|zerinde|zerine|çinde|çin|arşı|adar|ibi|öre|önem|ünya|evlet|evrim|ilgi|ilim|üçük|üyük|ütün|irlik|irey|oğul|oğum|urdu|urum|üzen|üşün)/.test(lower);
}

export const VALID_TR_TWO_LETTER_WORDS = new Set([
  'bu', 'şu', 've', 'da', 'de', 'ki', 'mi', 'mı', 'mu', 'mü', 'ne', 'ya', 'ye', 'su', 'ta',
  'el', 'al', 'ol', 'öl', 'il', 'iç', 'üç', 'aç', 'uç', 'öç', 'iş', 'aş', 'eş', 'at', 'et',
  'it', 'ot', 'ak', 'ek', 'ok', 'az', 'ez', 'iz', 'öz', 'uz', 'üz', 'an', 'en', 'in', 'on',
  'ön', 'ün', 'un', 'av', 'ev', 'oy', 'uy', 'ay', 'ey', 'ad', 'ip', 'er', 'is', 'us', 'ab',
  'af', 'ah', 'oh', 'eh', 'be', 'ha', 'of', 'uf', 'od', 'es', 'em', 'eğ', 'iğ', 'ir', 'ar',
  'ır', 'ur', 'ür', 'öf', 'ağ', 'hu'
]);

export const VALID_SHORT_FOREIGN_OR_ABBR = new Set([
  'of', 'in', 'is', 'at', 'by', 'or', 'an', 'on', 'no', 'so', 'up', 'we', 'he',
  'my', 'if', 'go', 'it', 'am', 'pm', 'vs', 'vb', 'vd', 'dr', 'av', 'km', 'cm',
  'mm', 'kg', 'mg', 'ml', 'lt', 'tl', 'tv', 'ab', 'bm', 'tc', 'id', 'ai', 'pc', 'os', 'ui',
  'ux', 'ok', 'hp', 'gb', 'mb', 'kb'
]);

export const COMMON_STANDALONE_WORDS = new Set([
  'bir', 'var', 'yok', 'her', 'çok', 'daha', 'gibi', 'için', 'ile', 'ama', 'veya', 'hem',
  'sonra', 'önce', 'kadar', 'olan', 'olarak', 'değil', 'bile', 'sadece', 'yalnız', 'fakat',
  'ancak', 'lakin', 'çünkü', 'eğer', 'ise', 'yeni', 'eski', 'büyük', 'küçük', 'iyi', 'kötü',
  'son', 'ilk', 'tek', 'tüm', 'bütün', 'bazı', 'aynı', 'başka', 'diğer', 'kendi', 'ben',
  'sen', 'biz', 'siz', 'onlar', 'bunun', 'şunun', 'onun', 'burada', 'orada', 'şimdi', 'artık',
  'hep', 'hiç', 'nasıl', 'neden', 'niçin', 'kim', 'kimi', 'kime', 'neyi', 'nereye', 'yer',
  'gün', 'yıl', 'zaman', 'şey', 'kişi', 'insan', 'hayat', 'dünya', 'devlet', 'kitap', 'metin',
  'sayfa', 'bölüm', 'ev', 'el', 'göz', 'söz', 'yol', 'ses', 'renk', 'hız', 'kal', 'gel', 'git',
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one',
  'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see',
  'two', 'way', 'who', 'did', 'its', 'put', 'say', 'she', 'too', 'use', 'that', 'with', 'have',
  'this', 'will', 'your', 'from', 'they', 'know', 'want', 'been', 'good', 'much', 'some',
  'time', 'very', 'when', 'come', 'here', 'just', 'like', 'long', 'make', 'many', 'over',
  'such', 'take', 'than', 'them', 'well', 'only', 'work', 'read', 'book', 'page', 'word',
  'text', 'code', 'test', 'fast', 'home'
]);

const BOUND_SUFFIX_OR_TAIL_RX = /^(?:vil(?:[a-zğüşıöç'’]*)?|rih(?:i|e|de|den|sel|ler|leri)?|let(?:i|in|e|te|ten|ler|leri|imiz|iniz)?|ker(?:i|in|e|de|den|ler|leri|lik|liği)?|lum(?:u|un|a|da|dan|lar|ları|sal)?|huriyet[a-zğüşıöç'’]*|riyet[a-zğüşıöç'’]*|iyet[a-zğüşıöç'’]*|daş[a-zğüşıöç'’]*|uluş[a-zğüşıöç'’]*|[ıiüu]ms[ıiüu]z[a-zğüşıöç'’]*|nazl[ıi]ğ[a-zğüşıöç'’]*|kümet[a-zğüşıöç'’]*|tisat[a-zğüşıöç'’]*|tisad[a-zğüşıöç'’]*|peryaliz[a-zğüşıöç'’]*|cizesi[a-zğüşıöç'’]*|alizm[a-zğüşıöç'’]*|alist[a-zğüşıöç'’]*|lizm[a-zğüşıöç'’]*|münde|münden|müne|münü|ekten|sal|sel|tem|[dt][ıiüu]r[ıiüu]c[ıiüu][a-zğüşıöç'’]*|t[ıiüu]rma[a-zğüşıöç'’]*|t[ıiüu]rme[a-zğüşıöç'’]*|m[ae]n(?:i|e|ler|leri)?|lar[a-zğüşıöç'’]*|ler[a-zğüşıöç'’]*|malar[a-zğüşıöç'’]*|meler[a-zğüşıöç'’]*|ş[ıiüu]l[ıiüu]r[a-zğüşıöç'’]*|c[ae]ler[a-zğüşıöç'’]*|l[ıiüu]l[ıiüu]k[a-zğüşıöç'’]*|mak|mek|mas[ıi]|mesi|maya|meye|madan|meden|maks[ıi]z[ıi]n|meksizin|lanma[a-zğüşıöç'’]*|lenme[a-zğüşıöç'’]*|lanan[a-zğüşıöç'’]*|lenen[a-zğüşıöç'’]*|lanm[ıi]ş[a-zğüşıöç'’]*|lenm[i]ş[a-zğüşıöç'’]*|laşma[a-zğüşıöç'’]*|leşme[a-zğüşıöç'’]*|laşan[a-zğüşıöç'’]*|leşen[a-zğüşıöç'’]*|laşm[ıi]ş[a-zğüşıöç'’]*|leşm[i]ş[a-zğüşıöç'’]*|laşt[ıi]r[a-zğüşıöç'’]*|leşt[i]r[a-zğüşıöç'’]*|l[ıiüu]ks[ıiüu]z[a-zğüşıöç'’]*|l[ıiüu]kl[aeıi][a-zğüşıöç'’]*|l[ıiüu]k|l[ıiüu][ğg][ıiüu][a-zğüşıöç'’]*|s[ıiüu]z[a-zğüşıöç'’]*|m[ıiüu]şl[ıiüu][ğg][a-zğüşıöç'’]*|m[ıiüu]şl[ıiüu]k|m[ıiüu]şt[ıiüu]r|s[ıiüu]ndak[ıi][a-zğüşıöç'’]*|s[ıiüu]ndan|s[ıiüu]nden|[dt][ıiüu][ğg][ıiüu][a-zğüşıöç'’]*|[dt][ıiüu]klar[ıi][a-zğüşıöç'’]*|[dt][iü]kler[i][a-zğüşıöç'’]*|maktad[ıi]r[a-zğüşıöç'’]*|mekted[i]r[a-zğüşıöç'’]*|acakt[ıi]r[a-zğüşıöç'’]*|ecekt[i]r[a-zğüşıöç'’]*|l[ıi]ğ[ıi]n[a-zğüşıöç'’]*|l[uü]ğ[uü]n[a-zğüşıöç'’]*|ğ[a-zğüşıöç'’]+)(?:[.,;:!?”"')]*)?$/;

// Words that look like one of those endings: "tür", "size", "düğün", "lüks", "ligi", "vilayet"
const ENDING_LOOKALIKE_RX = /^(?:t[uüı]r$|dur$|siz(?!l[iı]k|ce)|sız[ıma]|süz[gmü]|düğ[üm]|lig|lüks|larva|vil[al]|kere$|maya$|man[iı]?$)/;

const EN_STRONG_FUNCTION_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'with', 'that', 'this',
  'have', 'from', 'will', 'can', 'was', 'were', 'been', 'they', 'their',
  'what', 'when', 'where', 'which', 'your', 'about', 'into', 'would', 'could',
  'should', 'there', 'these', 'those', 'other', 'another', 'while', 'however',
  'because', 'through', 'between', 'without', 'before', 'after', 'than', 'then',
  'them', 'does', 'did', 'has', 'had', 'being', 'some', 'such', 'only', 'very',
  'more', 'most', 'much', 'many', 'also', 'just'
]);

const EN_SHORT_FUNCTION_WORDS = new Set([
  'it', 'in', 'of', 'on', 'at', 'is', 'to', 'so', 'as', 'do',
  'be', 'we', 'he', 'or', 'an', 'by', 'up', 'my', 'me', 'no', 'if'
]);

const EN_FUNCTION_WORDS = new Set([
  ...EN_STRONG_FUNCTION_WORDS,
  ...EN_SHORT_FUNCTION_WORDS
]);

const EN_PROTECTED_TWO_LETTER = new Set([
  'in', 'is', 'it', 'if', 'of', 'by', 'or', 'an', 'on', 'no', 'so', 'up',
  'we', 'he', 'my', 'go', 'at', 'am', 'pm'
]);

export const EN_FLEX_TWO_LETTER = new Set(['to', 'do', 'me', 'as']);

const TR_DOC_STOPWORDS = new Set([
  'bir', 've', 'bu', 'da', 'de', 'için', 'ile', 'olan', 'olarak', 'ama', 'fakat',
  'ancak', 'gibi', 'daha', 'çok', 'kadar', 'sonra', 'önce', 'değil', 'her', 'tüm',
  'şu', 'ki', 'mı', 'mi', 'mu', 'mü', 'ne', 'veya', 'ya', 'hem', 'ise', 'çünkü',
  'eğer', 'ben', 'sen', 'biz', 'siz', 'onlar', 'bütün', 'kendi', 'olan'
]);

export function isEnglishDocument(text) {
  if (!text) return false;
  const sample = normalizeTurkishChars(String(text)).slice(0, 8000);
  const tokens = sample.match(/[a-zA-ZğüşıöçĞÜŞİÖÇ]+/g) || [];
  if (tokens.length < 4) return false;

  const trDiacriticMatches = sample.match(/[ğüşıöçĞÜŞİÖÇ]/g);
  const trDiacriticCount = trDiacriticMatches ? trDiacriticMatches.length : 0;
  let totalAlphaChars = 0;
  let enStrongCount = 0;
  let enFuncCount = 0;
  let trStopCount = 0;

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    totalAlphaChars += raw.length;
    const trLow = trLower(raw);
    if (TR_DOC_STOPWORDS.has(trLow)) trStopCount++;
    if (/^[a-zA-Z]+$/.test(raw)) {
      const low = raw.toLowerCase();
      if (EN_STRONG_FUNCTION_WORDS.has(low)) enStrongCount++;
      if (EN_FUNCTION_WORDS.has(low)) enFuncCount++;
    }
  }

  const trDiacriticRatio = trDiacriticCount / Math.max(1, totalAlphaChars);
  if (trDiacriticRatio >= 0.015) return false;
  if (trStopCount > enFuncCount * 1.2 && trStopCount >= 2) return false;

  const enRatio = enFuncCount / tokens.length;
  if (tokens.length >= 8 && enRatio >= 0.12 && enFuncCount >= 3) return true;
  if (trDiacriticCount === 0 && (enStrongCount >= 2 || (enFuncCount >= 3 && enFuncCount > trStopCount * 2))) {
    return true;
  }
  return false;
}

export function isPhonotacticallyValidJoin(left, right) {
  const l = trLower(left).replace(/[^a-zğüşıöç]/g, '');
  const r = trLower(right).replace(/[^a-zğüşıöç]/g, '');
  if (!l || !r) return false;
  const combined = l + r;
  const boundaryStart = Math.max(0, l.length - 2);
  const boundarySlice = combined.slice(boundaryStart, l.length + 2);
  if (/[aeıioöuü]{3}/.test(boundarySlice)) return false;
  if (/[^aeıioöuü]{4}/.test(boundarySlice)) return false;
  return true;
}

export function healBrokenTurkishSyllables(inputStr, opts = {}) {
  if (!inputStr) return '';
  if (opts && opts.isEnglish) return inputStr;
  const tokens = inputStr.split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return inputStr;

  const hasTurkishDiacritics = /[ğüşıöçĞÜŞİÖÇ]/.test(inputStr);
  let enStrongCount = 0;
  let enShortCount = 0;
  let enCommonCount = 0;
  for (let t = 0; t < tokens.length; t++) {
    const bare = tokens[t].replace(/[^a-zA-Z]/g, '').toLowerCase();
    if (!bare) continue;
    if (EN_STRONG_FUNCTION_WORDS.has(bare)) enStrongCount++;
    else if (EN_SHORT_FUNCTION_WORDS.has(bare)) enShortCount++;
    else if (COMMON_STANDALONE_WORDS.has(bare) && !VALID_TR_TWO_LETTER_WORDS.has(bare)) enCommonCount++;
  }
  const isEnglishContext =
    !hasTurkishDiacritics &&
    (enStrongCount >= 1 || enShortCount >= 2 || (enShortCount >= 1 && enCommonCount >= 1));

  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const cur = tokens[i];
    const next = i + 1 < tokens.length ? tokens[i + 1] : null;

    if (next) {
      const cleanCur = cur.replace(/^[“"«(]+/, '');
      const prefixPunct = cur.slice(0, cur.length - cleanCur.length);
      const curLower = trLower(cleanCur);
      const curAsciiLower = /^[A-Za-z]{2}$/.test(cleanCur) ? cleanCur.toLowerCase() : null;
      const nextBare = next.replace(/[.,;:!?”"')]+$/, '');
      const nextLower = trLower(nextBare);
      const nextAsciiLower = /^[A-Za-z]+$/.test(nextBare) ? nextBare.toLowerCase() : null;

      const nextIsAlphabeticBody = /^[a-zA-ZğüşıöçĞÜŞİÖÇ]{2,}[a-zA-ZğüşıöçĞÜŞİÖÇ'’.,;:!?”"')]*$/.test(next);
      const curIsAllCaps = cleanCur === trUpper(cleanCur) && /[A-ZĞÜŞİÖÇ]/.test(cleanCur);
      const nextIsAllCaps = nextBare === trUpper(nextBare) && /[A-ZĞÜŞİÖÇ]/.test(nextBare);
      const caseCompatible = curIsAllCaps ? nextIsAllCaps : /^[a-zğüşıöç]/.test(next);

      const isProtectedAbbrOrEn =
        VALID_SHORT_FOREIGN_OR_ABBR.has(curLower) ||
        (curAsciiLower !== null && (VALID_SHORT_FOREIGN_OR_ABBR.has(curAsciiLower) || EN_PROTECTED_TWO_LETTER.has(curAsciiLower)));

      const isFlexEn =
        curAsciiLower !== null &&
        EN_FLEX_TWO_LETTER.has(curAsciiLower) &&
        (isEnglishContext ||
          (nextAsciiLower !== null &&
            (COMMON_STANDALONE_WORDS.has(nextAsciiLower) ||
              VALID_TR_TWO_LETTER_WORDS.has(nextAsciiLower) ||
              VALID_SHORT_FOREIGN_OR_ABBR.has(nextAsciiLower) ||
              EN_FLEX_TWO_LETTER.has(nextAsciiLower))));

      // Rule 1: 2-letter non-word leading syllable (e.g. "si vil" -> "sivil", "me tin" -> "metin", "do ğru" -> "doğru", "to pluluk" -> "topluluk")
      const isTwoLetterNonWord =
        /^[a-zA-ZğüşıöçĞÜŞİÖÇ]{2}$/.test(cleanCur) &&
        /[aeıioöuüAEIİOÖUÜ]/.test(cleanCur) &&
        !VALID_TR_TWO_LETTER_WORDS.has(curLower) &&
        (!isProtectedAbbrOrEn || (curAsciiLower === 'do' && /^ğ/.test(nextLower))) &&
        !isFlexEn;

      if (
        isTwoLetterNonWord &&
        nextIsAlphabeticBody &&
        caseCompatible &&
        !COMMON_STANDALONE_WORDS.has(nextLower) &&
        !VALID_TR_TWO_LETTER_WORDS.has(nextLower) &&
        isPhonotacticallyValidJoin(cleanCur, nextBare)
      ) {
        tokens[i + 1] = prefixPunct + cleanCur + next;
        i++;
        continue;
      }

      // Rule 2: Detached bound suffix or headless Turkish second half (e.g. "dev let", "as ker", "ta rih", "to plum", "geliştir mek", "toplum sal")
      const isNextStandaloneProtected =
        COMMON_STANDALONE_WORDS.has(nextLower) ||
        VALID_TR_TWO_LETTER_WORDS.has(nextLower) ||
        VALID_SHORT_FOREIGN_OR_ABBR.has(nextLower) ||
        (nextAsciiLower !== null && COMMON_STANDALONE_WORDS.has(nextAsciiLower));

      if (
        /^[a-zA-ZğüşıöçĞÜŞİÖÇ]{2,}$/.test(cleanCur) &&
        nextIsAlphabeticBody &&
        caseCompatible &&
        !isNextStandaloneProtected
      ) {
        const isLetSpecial = nextLower === 'let' && curLower === 'dev';
        const isKerSpecial = /^ker(?:i|in|e|de|den|ler|leri|lik|liği)?$/.test(nextLower) && curLower === 'as';
        const isPlumSpecial = /^plum(?:u|un|a|da|dan|lar|ları|sal|sallaşma)?$/.test(nextLower) && curLower === 'to';
        const isRihSpecial = /^rih(?:i|e|de|den|sel|ler|leri)?$/.test(nextLower) && curLower === 'ta';
        const isMenSpecial = /^m[ae]n(?:i|e|ler|leri)?$/.test(nextLower) && !isEnglishContext && cleanCur.length >= 4;
        const isSalSelSpecial = /^(?:sal|sel)$/.test(nextLower) && cleanCur.length >= 4 && !/^(?:su|yağmur|dere|büyük|küçük)$/.test(curLower);
        const isEbilirSpecial = /^bilir[a-zğüşıöç'’]*$/.test(nextLower) && /[ae]$/.test(curLower) && cleanCur.length >= 5 && !COMMON_STANDALONE_WORDS.has(curLower);
        const isIyetSpecial = /^(?:iyet|alizm|alist|lizm)[a-zğüşıöç'’]*$/.test(nextLower);
        const isGeneralTail =
          nextLower !== 'let' &&
          !/^(?:sal|sel)$/.test(nextLower) &&
          !/^m[ae]n(?:i|e|ler|leri)?$/.test(nextLower) &&
          !isProtectedAbbrOrEn &&
          !isFlexEn &&
          BOUND_SUFFIX_OR_TAIL_RX.test(nextLower) &&
          !ENDING_LOOKALIKE_RX.test(nextLower) &&
          (isIyetSpecial || hasVowelHarmony(cleanCur, nextBare));

        if (
          (isLetSpecial || isKerSpecial || isPlumSpecial || isRihSpecial || isMenSpecial || isSalSelSpecial || isEbilirSpecial || isGeneralTail) &&
          isPhonotacticallyValidJoin(cleanCur, nextBare)
        ) {
          tokens[i + 1] = prefixPunct + cleanCur + next;
          i++;
          continue;
        }
      }

      // Rule 5: Impossible Turkish word-final stem (ends in 'ğ' or '[rtlnkpşszçd]m', e.g. "görm ek", "yetm ez", "Değ il", "doğ ru")
      // NEVER touches valid standalone word pairs like "bir su" or loanwords ending in "-izm" ("Kemalizm ve").
      const isProtectedRightWord =
        (VALID_TR_TWO_LETTER_WORDS.has(nextLower) && !/^(?:ek|ez|il)$/.test(nextLower)) ||
        /^(?:ve|de|da|ki|mi|mı|mu|mü|ne|bu|şu|su|ya|ile|için|gibi|ama|fakat)$/.test(nextLower);
      if (
        !isEnglishContext &&
        /^[a-zA-ZğüşıöçĞÜŞİÖÇ]{3,}$/.test(cleanCur) &&
        (curLower.endsWith('ğ') || hasBrokenEnding(curLower)) &&
        nextIsAlphabeticBody &&
        !isProtectedRightWord &&
        caseCompatible &&
        hasVowelHarmony(cleanCur, nextBare) &&
        isPhonotacticallyValidJoin(cleanCur, nextBare)
      ) {
        tokens[i + 1] = prefixPunct + cleanCur + next;
        i++;
        continue;
      }

      // Rule 6: High-confidence OCR split-word repairs where left side is a non-word fragment or broken OCR pair
      // (e.g. "Ned en" -> "Neden", "n den" -> "neden", "PRO JE" -> "PROJE", "Tep ki" -> "Tepki", "Am acı" -> "Amacı", "Ön ce" -> "Önce")
      // Valid standalone word pairs like "bir su" are strictly excluded.
      if (!isEnglishContext && caseCompatible) {
        const isOcrSplitPair =
          (curLower === 'ned' && /^en(?:i|in|e|le|ler|leri)?$/.test(nextLower)) ||
          (curLower === 'pro' && /^je(?:si|sin|sine|ler|leri|lerin|ye|yi)?$/.test(nextLower)) ||
          (curLower === 'tep' && /^ki(?:si|ler|leri|ye|yi)?$/.test(nextLower)) ||
          (curLower === 'am' && /^ac[ıi](?:na|nı|ndan|yla|mız)?$/.test(nextLower)) ||
          (curLower === 'ön' && /^ce(?:ki|si|den|leri)?$/.test(nextLower)) ||
          (curLower === 'kema' && /^lizm[a-zğüşıöç'’]*$/.test(nextLower));

        if (isOcrSplitPair) {
          tokens[i + 1] = prefixPunct + cleanCur + next;
          i++;
          continue;
        }

        // Single-letter OCR drop "n den" -> "neden" (lowercase 'n' + 'den')
        if (cleanCur === 'n' && nextLower === 'den') {
          tokens[i + 1] = prefixPunct + 'ne' + next;
          i++;
          continue;
        }
        if (cleanCur === 'N' && nextLower === 'den') {
          tokens[i + 1] = prefixPunct + 'Ne' + next;
          i++;
          continue;
        }
      }
    }

    // Rule 3 & Rule 4: Reattach detached 2-letter Turkish suffix (e.g. "Proje si" -> "Projesi")
    // or invalid Turkish word-initial consonant-cluster tail (e.g. "Atarü rk'ün" -> "Atarürk'ün") onto prev
    if (!isEnglishContext && out.length > 0 && !/^[“"«(]/.test(cur)) {
      const curBareBack = cur.replace(/[.,;:!?”"')…]+$/, '');
      const curLowerBack = trLower(curBareBack);
      const prev = out[out.length - 1];
      const prevBare = prev.replace(/^[“"«(]+/, '');
      const prevEndsWithLetter = /[a-zA-ZğüşıöçĞÜŞİÖÇ]$/.test(prev);
      const prevIsAllCaps = prevBare === trUpper(prevBare) && /[A-ZĞÜŞİÖÇ]/.test(prevBare);
      const curIsAllCapsBack = curBareBack === trUpper(curBareBack) && /[A-ZĞÜŞİÖÇ]/.test(curBareBack);

      if (prevEndsWithLetter && prevBare.length >= 2) {
        // Rule 3: 2-letter non-word Turkish suffix
        const caseCompat3 = prevIsAllCaps ? curIsAllCapsBack : /^[a-zğüşıöç]{2}$/.test(curBareBack);
        const isTwoLetterSuffix =
          prevBare.length >= 3 &&
          /^[a-zA-ZğüşıöçĞÜŞİÖÇ]{2}$/.test(curBareBack) &&
          /[aeıioöuüAEIİOÖUÜ]/.test(curBareBack) &&
          !VALID_TR_TWO_LETTER_WORDS.has(curLowerBack) &&
          !VALID_SHORT_FOREIGN_OR_ABBR.has(curLowerBack) &&
          !EN_FLEX_TWO_LETTER.has(curLowerBack) &&
          !EN_PROTECTED_TWO_LETTER.has(curLowerBack);

        if (
          isTwoLetterSuffix &&
          caseCompat3 &&
          hasVowelHarmony(prevBare, curBareBack) &&
          isPhonotacticallyValidJoin(prevBare, curBareBack)
        ) {
          out[out.length - 1] = prev + cur;
          i++;
          continue;
        }

        // Rule 4: Invalid Turkish word-initial consonant-cluster tail (rk'ün, rt, lt, nt, nd + vowel/apostrophe)
        const isConsonantClusterTail =
          !prevIsAllCaps &&
          isTrVowel(prevBare.slice(-1)) &&
          /^(?:rk|rt|lt|nt|nd|nk|lk|rp|rs|rş|rz|rç|nç)(?:['’][a-zğüşıöç]+|[aeıioöuü][a-zğüşıöç'’]*)$/.test(curBareBack);

        if (
          isConsonantClusterTail &&
          hasVowelHarmony(prevBare, curBareBack) &&
          isPhonotacticallyValidJoin(prevBare, curBareBack)
        ) {
          out[out.length - 1] = prev + cur;
          i++;
          continue;
        }
      }
    }

    out.push(cur);
    i++;
  }

  return out.join(' ');
}

export function healStraySingleLetters(inputStr, opts = {}) {
  if (!inputStr) return '';
  const isEn = Boolean(opts && opts.isEnglish);
  const rawTokens = inputStr.split(/\s+/).filter(Boolean);
  if (rawTokens.length <= 1) return inputStr;

  // PASS A: Merge runs of 2+ consecutive single-letter tokens (e.g. "b a ş a r ı" -> "başarı", "G İ R İ Ş" -> "GİRİŞ")
  const passA = [];
  let i = 0;
  while (i < rawTokens.length) {
    const t = rawTokens[i];
    const isSingleChar = /^[a-zA-ZğüşıöçĞÜŞİÖÇ]$/.test(t);
    if (
      !isEn &&
      isSingleChar &&
      i + 1 < rawTokens.length &&
      /^[a-zA-ZğüşıöçĞÜŞİÖÇ][.,;:!?”"')]?$/.test(rawTokens[i + 1])
    ) {
      let combined = t;
      let j = i + 1;
      while (j < rawTokens.length && /^[a-zA-ZğüşıöçĞÜŞİÖÇ][.,;:!?”"')]?$/.test(rawTokens[j])) {
        combined += rawTokens[j];
        if (/[.,;:!?”"')]$/.test(rawTokens[j])) {
          j++;
          break;
        }
        j++;
      }
      passA.push(combined);
      i = j;
    } else {
      passA.push(t);
      i++;
    }
  }

  // PASS B: Merge single uppercase letter (except standalone "O" before a valid word, or "A"/"I" in English) with following lowercase stem
  const passB = [];
  for (let k = 0; k < passA.length; k++) {
    const cur = passA[k];
    const next = k + 1 < passA.length ? passA[k + 1] : null;
    const cleanCur = cur.replace(/^[“"«(]+/, '');
    const prefixQuotes = cur.slice(0, cur.length - cleanCur.length);

    if (/^[A-ZĞÜŞİÖÇ]$/.test(cleanCur) && next && /^[a-zğüşıöç]/.test(next)) {
      const nextBare = next.replace(/[.,;:!?”"')]+$/, '');
      const isPronounO =
        cleanCur === 'O' &&
        !isLikelyHeadlessStem(nextBare);
      const isEnglishSingleUpper = isEn && (cleanCur === 'A' || cleanCur === 'I');
      // "B aşarılar" is a torn word, "C vitamini" is not: no Turkish word starts with "cv"
      const isWordStart =
        isTrVowel(cleanCur) !== isTrVowel(next[0]) ||
        /^(?:[bdfgkpt]r|[bfgkps]l|s[kmnpt])/.test(trLower(cleanCur) + next);

      if (isWordStart && !isPronounO && !isEnglishSingleUpper) {
        passB.push(prefixQuotes + cleanCur + next);
        k++;
        continue;
      }
    }
    passB.push(cur);
  }

  // PASS C: Resolve remaining single lowercase letters (preserving standalone "o" and English "a" in English context)
  const result = [];
  for (let k = 0; k < passB.length; k++) {
    const cur = passB[k];
    const singleLowerMatch = cur.match(/^([a-zğüşıöç])(['’][a-zA-ZğüşıöçĞÜŞİÖÇ]+)?([.,;:!?”"')]*)?$/);
    if (!singleLowerMatch) {
      result.push(cur);
      continue;
    }

    const ch = singleLowerMatch[1];
    const aposPart = singleLowerMatch[2] || '';
    const punctPart = singleLowerMatch[3] || '';

    // "o", or the mark of a list: "b) armut"
    if ((ch === 'o' && !aposPart && !punctPart) || punctPart.startsWith(')')) {
      result.push(cur);
      continue;
    }

    if (isEn && (ch === 'a' || ch === 'i') && !aposPart && !punctPart) {
      result.push(cur);
      continue;
    }

    const hasPrev = result.length > 0;
    const prev = hasPrev ? result[result.length - 1] : '';
    const prevEndsWithPunct = /[.,;:!?”"')]$/.test(prev);
    const prevEndsWithLetter = /[a-zA-ZğüşıöçĞÜŞİÖÇ]$/.test(prev);
    const hasNext = k + 1 < passB.length;
    const next = hasNext ? passB[k + 1] : '';
    const nextStartsWithLetter = /^[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(next);
    const nextBare = next.replace(/[.,;:!?”"')]+$/, '');

    // Preserve English indefinite article "a" between ASCII words when next word or prev word is English
    if (
      ch === 'a' &&
      !aposPart &&
      !punctPart &&
      hasPrev &&
      hasNext &&
      /^[a-zA-Z]+$/.test(prev.replace(/[.,;:!?”"')]+$/, '')) &&
      /^[a-zA-Z]+$/.test(nextBare) &&
      (COMMON_STANDALONE_WORDS.has(nextBare.toLowerCase()) ||
        VALID_SHORT_FOREIGN_OR_ABBR.has(prev.toLowerCase()) ||
        EN_FLEX_TWO_LETTER.has(prev.toLowerCase()) ||
        EN_PROTECTED_TWO_LETTER.has(prev.toLowerCase()))
    ) {
      result.push(cur);
      continue;
    }

    if ((aposPart || punctPart || !hasNext || !nextStartsWithLetter) && hasPrev && prevEndsWithLetter) {
      result[result.length - 1] = prev + cur;
      continue;
    }

    if (!aposPart && !punctPart && (!hasPrev || prevEndsWithPunct || !prevEndsWithLetter) && hasNext && nextStartsWithLetter) {
      passB[k + 1] = ch + next;
      continue;
    }

    if (hasPrev && prevEndsWithLetter && hasNext && nextStartsWithLetter) {
      if (ch === 'ğ') {
        result[result.length - 1] = prev + cur;
        continue;
      }
      if (/^[bcdg]$/.test(ch)) {
        passB[k + 1] = ch + next;
        continue;
      }
      if (isLikelyHeadlessStem(nextBare)) {
        passB[k + 1] = ch + next;
        continue;
      }
      if (!isTrVowel(ch) && !isTrVowel(nextBare.charAt(0))) {
        result[result.length - 1] = prev + cur;
        continue;
      }
      if (isTrVowel(ch) && isTrVowel(nextBare.charAt(0))) {
        result[result.length - 1] = prev + cur;
        continue;
      }
      if (hasVowelHarmony(prev, ch)) {
        result[result.length - 1] = prev + cur;
        continue;
      } else {
        passB[k + 1] = ch + next;
        continue;
      }
    }

    result.push(cur);
  }

  return result.join(' ');
}

function separateGluedStraightQuotes(str) {
  if (!str || !str.includes('"')) return str;
  const wordOrQuoteLeftRx = /[a-zA-ZğüşıöçĞÜŞİÖÇ0-9'’:]/;
  const letterRightRx = /[a-zA-ZğüşıöçĞÜŞİÖÇ]/;
  let out = '';
  let inStraightQuote = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\n' || ch === '\r') {
      inStraightQuote = false;
      out += ch;
      continue;
    }
    if (ch !== '"') {
      out += ch;
      continue;
    }

    const prev = i > 0 ? str[i - 1] : '';
    const next = i + 1 < str.length ? str[i + 1] : '';
    const gluedLeft = prev !== '' && wordOrQuoteLeftRx.test(prev);
    const gluedRight = next !== '' && letterRightRx.test(next);

    if (gluedLeft && gluedRight) {
      if (prev === ':') {
        out += ' "';
        inStraightQuote = true;
      } else if (inStraightQuote) {
        // A suffix belongs to the quoted title: "Kelile ve Dimne"nin
        const nextWord = str.slice(i + 1, i + 20).match(/^[a-zA-ZğüşıöçĞÜŞİÖÇ]+/)[0];
        out += APOSTROPHE_SUFFIX_RX.test(nextWord) ? '"' : '" ';
        inStraightQuote = false;
      } else {
        const nextIsUpper = /[A-ZĞÜŞİÖÇ]/.test(next);
        const lookaheadSlice = str.slice(i + 1, i + 140);
        const hasLaterQuoteOnLine = /^[^\r\n]*"/.test(lookaheadSlice);
        if (nextIsUpper || hasLaterQuoteOnLine) {
          out += ' "';
          inStraightQuote = true;
        } else {
          out += '" ';
          inStraightQuote = false;
        }
      }
    } else if (!gluedLeft && gluedRight) {
      out += '"';
      inStraightQuote = true;
    } else if (gluedLeft && !gluedRight) {
      out += '"';
      inStraightQuote = false;
    } else {
      out += '"';
      inStraightQuote = !inStraightQuote;
    }
  }

  return out;
}

const NON_SUFFIX_AFTER_APOS = new Set([
  've', 'bu', 'şu', 'ki', 'ne', 'ya', 'mi', 'mı', 'mu', 'mü', 'o',
  'ile', 'için', 'bir', 'ama', 'ise', 'her', 'çok', 'var', 'yok',
  'gibi', 'daha', 'kadar', 'sonra', 'önce', 'olarak', 'olan', 'veya',
  'hem', 'fakat', 'ancak', 'değil', 'bile'
]);

// "görm" and "yetm", but not "film", "reform" or "turizm"
function hasBrokenEnding(lowerWord) {
  return /[rtlnkpşszçd]m$/.test(lowerWord) && !/(?:izm|ritm|film|form|norm|alarm)$/.test(lowerWord);
}

const APOSTROPHE_SUFFIX_RX = /^(?:[nsy]?[aeıiuü]|n?[ıiuü]n|n?[dt][ae]n?|y?l[ae]|l[ae]r[a-zğüşıöç]*)$/;

// Is this token no word of its own, but torn off from one? "r", "si", "leşme", "ğru", "rk'ün", "’ün"
function isWordPiece(token, prev = '', next = '') {
  if (/^['’]/.test(token) && APOSTROPHE_SUFFIX_RX.test(token.slice(1))) return true;
  const word = token.replace(/^[“"«('‘]+|[.,;:!?…”"»)'’]+$/g, '');
  const lower = trLower(word);
  if (lower.length === 1) {
    // "3 m", "(n 34)" and "a)" are a unit and labels
    if (word === lower) return lower !== 'o' && !/[.)]$/.test(token) && !/\d$/.test(prev) && !/^\d/.test(next);
    return (word !== 'O' && isLikelyHeadlessStem(next)) || isTornOffCapital(prev, word);
  }
  if (word !== trUpper(word) && word.slice(1) !== lower.slice(1)) return false;
  if (/^[IVX]+$/.test(word)) return false;
  if (/^[a-zğüşıöç]{2}$/.test(lower)) {
    return (/[aeıioöuü]/.test(lower) && !VALID_TR_TWO_LETTER_WORDS.has(lower) && !/^(?:no|ed|la|le|du|un)$/.test(lower)) ||
      (/^[^'’]+['’]$/.test(prev) && APOSTROPHE_SUFFIX_RX.test(lower));
  }
  if (/^(?:ned|tep|değ)$/.test(lower) || hasBrokenEnding(lower)) return true;
  // The rest are second halves. Those have no capital, unlike the name "Leryos".
  if (word !== lower && word !== trUpper(word)) return false;
  return !ENDING_LOOKALIKE_RX.test(lower) && (
    BOUND_SUFFIX_OR_TAIL_RX.test(lower) ||
    /^(?:n?d[ae]n|n[ıiuü]n)$/.test(lower) ||
    /^(?:r[kpsştzç]|l[kt]|n[çdkt])[a-zğüşıöç'’]/.test(lower)
  );
}

// "BAŞARILA R", but not "VİTAMİN C", "BÖLÜM I" or "TABLO X"
function isTornOffCapital(prev, letter) {
  return /^[A-ZĞÜŞİÖÇ]*[AEIİOÖUÜ]$/.test(prev) && prev.length > 2 && /^[KLMNPRSŞTYZ]$/.test(letter);
}

// In a long text these come from an English quote or abstract. "to pluluk" and "as ker" leave other traces there.
const ENGLISH_SHORT_WORD_RX = /^(?:a|am|as|be|do|go|he|i[fnst]|of|or|so|to|up|us|we)$/i;

const SHORT_TEXT_WORDS = 30;
const SPLIT_STRETCH_WORDS = 10;
const SPLIT_STRETCH_SHARE = 0.07;

/**
 * Are words torn apart in this text ("si vil", "başarıla r"), as in a PDF with uneven letter spacing?
 * Correct Turkish has almost no loose syllables, so the share of ten-word stretches with one decides.
 * In a longer text only stretches with ğ, ş, ı or İ count, the others are quotes in another language.
 * If those are the larger part, the text is not Turkish.
 */
export function hasSplitWords(text) {
  if (isEnglishDocument(text)) return false;
  // The second half of a word that is hyphenated at the end of a line is no torn syllable
  const tokens = String(text || '').replace(/([a-zğüşıöç])[-‐\u00AD]\s*\n\s*/g, '$1').split(/\s+/).filter(Boolean);
  const isShort = tokens.length < SHORT_TEXT_WORDS;
  const stretches = [];
  let wordCount = 0;
  tokens.forEach((token, i) => {
    if (!/[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(token)) return;
    if (wordCount++ % SPLIT_STRETCH_WORDS === 0) stretches.push({ isTurkish: false, isTorn: false });
    const stretch = stretches[stretches.length - 1];
    if (/[ğşıĞŞİ]/.test(token)) stretch.isTurkish = true;
    if (!isShort && ENGLISH_SHORT_WORD_RX.test(token)) return;
    if (isWordPiece(token, tokens[i - 1], tokens[i + 1])) stretch.isTorn = true;
  });
  if (wordCount === 0) return true;
  const counted = isShort ? stretches : stretches.filter(stretch => stretch.isTurkish);
  if (counted.length < stretches.length / 2) return false;
  const tornCount = counted.filter(stretch => stretch.isTorn).length;
  return tornCount > 0 && tornCount >= counted.length * SPLIT_STRETCH_SHARE;
}

export function repairBrokenTokens(rawText, opts = {}) {
  if (!rawText) return '';
  let s = normalizeTurkishChars(rawText)
    .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])\u00AD\s*([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1$2')
    .replace(/\u00AD/g, '');

  // 1. Rejoin hyphenated line/page breaks
  s = s.replace(/([a-zğüşıöç])[-‐‑‒]\s+\d{1,4}\s+([a-zğüşıöç])/g, '$1$2');
  s = s.replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ])[-‐‑‒]\s+(?!(?:veya|ile|and|or)\s)([a-zğüşıöç])/g, '$1$2');
  s = s.replace(/([A-ZĞÜŞİÖÇ]{2,})[-‐‑‒][\r\n\s]+([A-ZĞÜŞİÖÇ]{1,})/g, '$1$2');

  const isTorn = !opts.isEnglish && (typeof opts.hasSplitWords === 'boolean' ? opts.hasSplitWords : hasSplitWords(s));
  s = tidyText(s);
  return (isTorn ? joinSplitWords(s, opts) : s).split(/\s+/).filter(Boolean).join(' ');
}

// Safe in every text
function tidyText(text) {
  let s = text;

  // Letter-spaced words: "G İ R İ Ş", "A n a h t a r K e l i m e l e r", but not the list "A B C D"
  s = s.replace(/(^|\s)((?:[a-zA-ZğüşıöçĞÜŞİÖÇ] ){3,}[a-zA-ZğüşıöçĞÜŞİÖÇ])(?=\s|[.,;:!?”"')]|$)/g, (m, start, letters) => {
    const word = letters.replace(/ /g, '').replace(/([a-zğüşıöç])([A-ZĞÜŞİÖÇ])/g, '$1 $2');
    const isList = letters.split(' ').every((letter, i, all) => i === 0 || letter > all[i - 1]);
    return !isList && /[aeıioöuü]/.test(trLower(word)) && /[^aeıioöuü]/.test(trLower(word)) ? start + word : m;
  });

  // Split two-digit numbers before a century or a year: "2 0. yüzyıl", "1 1 yıl"
  s = s.replace(/\b(\d) (\d)(\.? )(?=(?:yüzyıl|yıl|asır))/g, '$1$2$3');

  // 5. Heal spaced quotation marks and parentheses
  s = s.replace(/(^|[\s(])"\s+([^"\n]{1,65}?)\s+"(?=[\s.,;:!?)]|$)/g, '$1"$2"');
  s = s.replace(/“\s+([^”\n]{1,65}?)\s+”/g, '“$1”');
  s = s.replace(/\(\s+([^)\n]{1,65}?)\s+\)/g, '($1)');

  // 5b. Collapse spaced ellipses (". . ." / ". .") and strip stray spaces before punctuation
  s = s.replace(/\s*(?:\.\s+){1,2}\.(?=\s|$|[”"»')])/g, '...');
  s = s.replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9”"»')])\s+(\.{3}|…)(?=\s|$|[”"»')])/g, '$1$2');
  s = s.replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9”"»')])\s+([.,;:!?])(?=\s|$|[”"»')])/g, '$1$2');

  // 5c. Separate glued quotes and missing spaces after sentence-ending punctuation
  s = s.replace(/([.,;!?][”"»])([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1 $2');
  s = s.replace(/(:)([“"«])([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1 $2$3');
  s = s.replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9.,;!?])([“«])([a-zA-ZğüşıöçĞÜŞİÖÇ])/g, '$1 $2$3');
  s = separateGluedStraightQuotes(s);
  s = s.replace(/([a-zğüşıöç])'([A-ZĞÜŞİÖÇ][a-zğüşıöç]{1,})'([a-zğüşıöç]+)/g, "$1 '$2' $3");
  s = s.replace(/([:;])([A-ZĞÜŞİÖÇ])\s+([a-zğüşıöç]{2,})/g, '$1 $2$3');
  s = s.replace(/([a-zğüşıöç]{2,}[.!?…])([A-ZĞÜŞİÖÇ][a-zğüşıöç]+)/g, '$1 $2');

  return s;
}

// These steps guess, so they only run on a text whose words are torn apart
function joinSplitWords(text, opts) {
  let s = text;

  // 2. Heal kerned / split 4-digit years
  s = s.replace(/\b([12])\s+(\d)\s+(\d)\s+(\d)\b/g, '$1$2$3$4');
  s = s.replace(/\b([12])\s+(\d{2})\s+(\d)\b/g, '$1$2$3');
  s = s.replace(/\b([12]\d)\s+(\d)\s+(\d)\b/g, '$1$2$3');
  s = s.replace(/\b([12])\s+(\d{3})\b/g, '$1$2');
  s = s.replace(/\b(1[89]|20)\s+(\d{2})\b/g, '$1$2');

  // 3. Heal split 2-digit numbers before ordinals or time/measure nouns
  s = s.replace(/\b(\d)\s+(\d)\./g, '$1$2.');
  s = s.replace(/\b(\d)\s+(\d)\s+(yıl|yılında|yılları|yıllarında|yüzyıl|yüzyılın|asır|ay|gün|saat|dakika|saniye|kez|defa|cilt|baskı|sayfa|madde|kişi|bin|milyon)(?=\s|[.,;:!?”"')]|$)/gi, '$1$2 $3');

  // 4. Heal detached apostrophe suffixes (both before and after apostrophe)
  s = s.replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9])\s+(['’][a-zA-ZğüşıöçĞÜŞİÖÇ]{1,8})(?=\s|[.,;:!?”"')]|$)/g, '$1$2');
  s = s.replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9]['’])\s+([a-zğüşıöç]{1,6})(?=\s|[.,;:!?”"')]|$)/g, (m, left, right) => {
    if (NON_SUFFIX_AFTER_APOS.has(trLower(right))) return m;
    return left + right;
  });

  // 6. Heal trailing detached uppercase letter or uppercase suffix on ALL-CAPS words
  s = s.replace(/(^|\s|[“"'(])([A-ZĞÜŞİÖÇ]{2,})\s+([A-ZĞÜŞİÖÇ])(?=\s|[.,;:!?”"')]|$)/g, (m, start, word, letter) => {
    const isEnding = isTrVowel(letter) ? letter !== 'I' && !isTrVowel(word.slice(-1)) : isTornOffCapital(word, letter);
    return isEnding ? start + word + letter : m;
  });
  s = s.replace(/(^|\s|[“"'(])([A-ZĞÜŞİÖÇ]{3,})\s+(LİZM|LAR|LER|LARI|LERİ|LİK|LIK|LUK|LÜK|ÇİLİK|CİLİK|ÇULUK|CÜLÜK|SİZLİK|SIZLIK|LÜĞÜ|LUĞU|LİĞİ|LIĞI|DAN|DEN|TAN|TEN|NIN|NİN|NUN|NÜN)(?=\s|[.,;:!?”"')]|$)/g, '$1$2$3');

  // 7. Heal kerning-split Turkish bound suffixes
  const TR_LET = '[a-zA-ZğüşıöçĞÜŞİÖÇ]';
  const TR_TAIL = "[a-zA-ZğüşıöçĞÜŞİÖÇ'’]*";
  const END_BOUND = "(?=\\s|[.,;:!?”\"')]|$)";
  const START_BOUND = "(^|\\s|[“\"'(])";

  const boundSuffixPatterns = [
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+(lar${TR_TAIL}|ler${TR_TAIL}|ndan|nden|dan|den|nın|nin|nun|nün|nda|nde|yla|yle|d[ıiüu]r|t[ıiüu]r)${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+(l[ıiüu]ks[ıiüu]z${TR_TAIL}|l[ıiüu]kl[aeıi]${TR_TAIL}|l[ıiüu]k${TR_TAIL}|l[ıiüu][ğg][ıiüu]${TR_TAIL}|s[ıiüu]z${TR_TAIL})${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+(m[ıiüu]şl[ıiüu][ğg][ıiüu]${TR_TAIL}|m[ıiüu]şl[ıiüu]k${TR_TAIL}|m[ıiüu]şt[ıiüu]r${TR_TAIL}|m[ıiüu]ş)${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+(s[ıiüu]ndak[ıi]${TR_TAIL}|s[ıiüu]ndan${TR_TAIL}|s[ıiüu]nden${TR_TAIL}|s[ıiüu]nda|s[ıiüu]nde)${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+([dt][ıiüu][ğg][ıiüu]${TR_TAIL}|[dt][ıiüu]klar[ıi]${TR_TAIL}|[dt][iü]kler[i]${TR_TAIL})${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+([dt][ıiüu]r[ıiüu]c[ıiüu]${TR_TAIL})${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(${TR_LET}{2,})\\s+(maktad[ıi]r${TR_TAIL}|mekted[i]r${TR_TAIL}|acakt[ıi]r${TR_TAIL}|ecekt[i]r${TR_TAIL}|mal[ıi]d[ıi]r${TR_TAIL}|mel[i]d[i]r${TR_TAIL}|yordu${TR_TAIL}|yorlar${TR_TAIL})${END_BOUND}`, 'g'),
    new RegExp(`${START_BOUND}(doğ)\\s+(ru(?:dan|su|ca|luk|luğu|lar)?${TR_TAIL})${END_BOUND}`, 'gi'),
    new RegExp(`${START_BOUND}(son)\\s+(ra(?:ki${TR_TAIL}|dan|ları|sında)?)${END_BOUND}`, 'gi'),
    new RegExp(`${START_BOUND}(baş)\\s+(ar[ıi]${TR_TAIL}|ka(?:sı|ları)?)${END_BOUND}`, 'gi')
  ];
  for (const rx of boundSuffixPatterns) {
    s = s.replace(rx, (m, start, left, right) => (ENDING_LOOKALIKE_RX.test(right) ? m : start + left + right));
  }

  // 8. Broken syllable healer
  s = healBrokenTurkishSyllables(s, opts);
  // 9. Stray single-letter healer
  s = healStraySingleLetters(s, opts);

  return s;
}

export function normalizeForMatch(str) {
  if (!str) return '';
  return trLower(str)
    .replace(/[â]/g, 'a')
    .replace(/[î]/g, 'i')
    .replace(/[û]/g, 'u')
    .replace(/[’'`"“”«».,:;!?()[\]\-—/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanTocTitleText(rawTitle, opts = {}) {
  if (!rawTitle) return '';
  let s = normalizeTurkishChars(rawTitle)
    .replace(/\u00AD/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  s = s.replace(/(\d)\s+(\d)\s+(\d)\s*$/g, '$1$2$3');
  s = s.replace(/(\d)\s+(\d)\s*$/g, '$1$2');

  let strippedLeaderOrLabel = false;

  const leaderRx = /(?:\s*[.\u2026\u00b7•_\u2219\u22c5\u2508\u2509-]\s*){2,}.*$/;
  if (leaderRx.test(s)) {
    s = s.replace(leaderRx, '');
    strippedLeaderOrLabel = true;
  }

  const pageLabelRx = /\s*(?:[-–—(]\s*)?(?:sayfa|syf\.?|s\.|p\.|pg\.?)\s*\d{1,4}\s*[)]?$/i;
  if (pageLabelRx.test(s)) {
    s = s.replace(pageLabelRx, '');
    strippedLeaderOrLabel = true;
  }

  const slashPageRx = /^(.{2,}?)\s*[\/|]\s*\d{1,4}\s*$/;
  if (!strippedLeaderOrLabel && slashPageRx.test(s)) {
    const m = s.match(slashPageRx);
    if (m && !/^\d+$/.test(m[1].trim())) {
      s = m[1].trim();
      strippedLeaderOrLabel = true;
    }
  }

  if (!strippedLeaderOrLabel) {
    const trailingNumMatch = s.match(/^(.+?)\s+(\d{1,4})$/);
    if (trailingNumMatch) {
      const prefix = trailingNumMatch[1].trim();
      if (!/(?:başlık|proje|bölüm|kısım|cilt|kitap|madde|ders|adım|sahne|perde|kıta|kuple|fasıl|ünite|konu|no|sayı)$/i.test(prefix)) {
        s = prefix;
      }
    }
  }

  s = s
    .replace(/^[•\u00b7\-–—.\u2026]+\s*/, '')
    .replace(/[.\u2026\u00b7•_\-–—,:;\s]+$/, '')
    .trim();

  return repairBrokenTokens(s, opts);
}

export function isDecimalOrAbbreviation(word) {
  if (!word) return false;
  const clean = word.replace(/^[“"«(]+|[”"»)]+$/g, '');
  if (/^\d+[.,]\d+$/.test(clean) || /^\d{1,2}\.$/.test(clean)) return true;
  if (/^[IVXLCDM]{1,6}\.$/i.test(clean) || /^[A-ZĞÜŞİÖÇ]\.$/.test(clean)) return true;
  if (/^(dr|av|prof|doç|yd|arş|gör|ist|ank|vs|vb|vd|hz|tc|t\.c|t\.b\.m\.m|tbmm|a\.g\.e|krş|no|nr|tel|faks|bkz|çev|ed|haz|yay|s|sh|ss|c|yy|yüzyıl|m\.ö|m\.s|alb|org|gen|bşk|md|mad)\.?$/i.test(clean)) {
    return true;
  }
  return false;
}

export function tokenizeText(rawText, maxWordLimit = 500000, opts = {}) {
  if (!rawText) return [];
  const clean = repairBrokenTokens(rawText, opts)
    .replace(/([a-zA-ZğüşıöçĞÜŞİÖÇ0-9.,;!?])\*{1,3}(?=\s|$)/g, '$1')
    .replace(/\r\n/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\t/g, ' ')
    .trim();

  const allWords = clean.split(/\s+/).filter(w => w.length > 0 && w !== '*');
  if (allWords.length > maxWordLimit) {
    return allWords.slice(0, maxWordLimit);
  }
  return allWords;
}

// For the counter next to the paste box. tokenizeText also repairs the text, which takes
// more than a second for a whole book and would block every key press.
export function countWords(text) {
  return (String(text || '').match(/\S+/g) || []).length;
}

export function computeQuoteFlags(words) {
  const flags = new Array(words.length).fill(false);
  let inQuote = false;
  let quoteLen = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i] || '';
    let wordHasQuote = inQuote;

    for (let c = 0; c < w.length; c++) {
      const ch = w[c];
      if (ch === '“' || ch === '«') {
        inQuote = true;
        quoteLen = 0;
        wordHasQuote = true;
      } else if (ch === '”' || ch === '»') {
        wordHasQuote = true;
        inQuote = false;
        quoteLen = 0;
      } else if (ch === '"') {
        if (!inQuote) {
          inQuote = true;
          quoteLen = 0;
          wordHasQuote = true;
        } else {
          wordHasQuote = true;
          inQuote = false;
          quoteLen = 0;
        }
      }
    }

    if (wordHasQuote) {
      flags[i] = true;
    }
    if (inQuote) {
      quoteLen++;
      if (quoteLen > 65) {
        inQuote = false;
        quoteLen = 0;
      }
    }
  }
  return flags;
}
