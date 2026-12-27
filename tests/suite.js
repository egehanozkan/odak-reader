import {
  trLower,
  trUpper,
  escapeHtml,
  isBinaryContent,
  normalizeTurkishChars,
  hasVowelHarmony,
  isEnglishDocument,
  repairBrokenTokens,
  hasSplitWords,
  healBrokenTurkishSyllables,
  healStraySingleLetters,
  cleanTocTitleText,
  isDecimalOrAbbreviation,
  tokenizeText,
  countWords,
  computeQuoteFlags
} from '../src/core/turkish-text.js';

import {
  isPrefaceLine,
  isIntroOrChapterHeadingLine,
  isLikelyYearNotPage,
  parseTocLineEntry,
  isTocPage,
  filterNativePdfOutline,
  extractChaptersFromPlainText
} from '../src/core/toc-detector.js';

import {
  computeAdaptiveSpaceThreshold,
  isPublisherOrBioPage,
  isCoverOrFrontMatterJunkPage,
  isFootnoteStartLine,
  isPhotoCaptionText,
  extractStructuredLinesFromPage,
  assemblePdfDocumentFromRawPages,
  parseTxtString
} from '../src/core/pdf-extractor.js';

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
} from '../src/core/rsvp-engine.js';

import {
  INITIAL_SAMPLE_TEXTS,
  findLastReadBook,
  pickUntitledName,
  sanitizeSavedBook,
  getBookReadingStatus,
  filterLibraryBooks,
  computeDailyGoalProgress,
  serializeLibraryBackup,
  parseLibraryBackup,
  mergeLibraryBackup,
  createUniqueId,
  sanitizeImportedId,
  shouldRemindBackup
} from '../src/storage/book-store.js';

import {
  QUOTE_CARD_PALETTES,
  getQuoteCardPalette,
  wrapCardTextLines
} from '../src/ui/quote-card.js';

export function runAllTests() {
  const results = {
    total: 0,
    passed: 0,
    failed: 0,
    categories: {},
    failures: []
  };

  function assertEq(category, name, actual, expected) {
    results.total++;
    if (!results.categories[category]) {
      results.categories[category] = { total: 0, passed: 0, failed: 0 };
    }
    results.categories[category].total++;
    const ok = Object.is(actual, expected);
    if (ok) {
      results.passed++;
      results.categories[category].passed++;
    } else {
      results.failed++;
      results.categories[category].failed++;
      if (results.failures.length < 60) {
        results.failures.push({ category, name, expected, actual });
      }
    }
  }

  function assertTrue(category, name, cond) {
    assertEq(category, name, Boolean(cond), true);
  }

  /* =====================================================================
     1. TURKISH CHARACTER, MOJIBAKE & ENTITY NORMALIZATION (100+ cases)
     ===================================================================== */
  const C1 = '1. Turkish Normalization & Case';
  const entityPairs = [
    ['&#304;stanbul', 'İstanbul'], ['&#305;s&#305;tma', 'ısıtma'],
    ['&#286;azete', 'Ğazete'], ['da&#287;', 'dağ'],
    ['&#350;ehir', 'Şehir'], ['ya&#351;am', 'yaşam'],
    ['&#199;a&#287;da&#351;', 'Çağdaş'], ['ge&#231;mi&#351;', 'geçmiş'],
    ['&#214;ns&#246;z', 'Önsöz'], ['&#220;lke', 'Ülke'],
    ['g&#252;zel', 'güzel'], ['&Ccedil;ocuk', 'Çocuk'],
    ['&ccedil;ay', 'çay'], ['&Ouml;nem', 'Önem'],
    ['&ouml;rnek', 'örnek'], ['&Uuml;niversite', 'Üniversite'],
    ['&uuml;retken', 'üretken'], ['&quot;Merhaba&quot;', '"Merhaba"'],
    ['Ali&apos;nin', "Ali'nin"], ['A&#39;dan', "A'dan"],
    ['A&amp;B', 'A&B'], ['merhaba&nbsp;dünya', 'merhaba dünya'],
    ['1919&ndash;1923', '1919–1923'], ['söz&mdash;eylem', 'söz—eylem'],
    ['devam&hellip;', 'devam…']
  ];
  entityPairs.forEach(([inp, exp], i) => {
    assertEq(C1, `entity-${i}`, normalizeTurkishChars(inp), exp);
  });

  const mojibakePairs = [
    ['Ã‡aÄŸdaÅŸ', 'Çağdaş'], ['Ä°stanbul', 'İstanbul'],
    ['ÅŸiir', 'şiir'], ['gÃ¼zel', 'güzel'],
    ['Ã¶nsÃ¶z', 'önsöz'], ['TÃ¼rkiye', 'Türkiye'],
    ['Ã–zgÃ¼rlÃ¼k', 'Özgürlük'], ['baÅŸarÄ±', 'başarı'],
    ['Ãœniversite', 'Üniversite'], ['Äžazi', 'Ğazi'],
    ['â€™ye', '’ye'], ['â€œodakâ€\u009d', '“odak”'],
    ['1919â€“1923', '1919–1923'], ['bÃ¶lÃ¼mâ€”1', 'bölüm—1'],
    ['sonâ€¦', 'son…']
  ];
  mojibakePairs.forEach(([inp, exp], i) => {
    assertEq(C1, `mojibake-${i}`, normalizeTurkishChars(inp), exp);
  });

  const win1254Pairs = [
    ['\u00DDstanbul', 'İstanbul'], ['ba\u00FEar\u00FD', 'başarı'],
    ['da\u00F0', 'dağ'], ['\u00D0azi', 'Ğazi'],
    ['\u00DEehir', 'Şehir'], ['k\u00FDsa', 'kısa'],
    ['\uFB01kir', 'fikir'], ['\uFB02ora', 'flora'],
    ['e\uFB00ect', 'effect'], ['o\uFB03ce', 'office'],
    ['ba\uFB04e', 'baffle']
  ];
  win1254Pairs.forEach(([inp, exp], i) => {
    assertEq(C1, `win1254-ligature-${i}`, normalizeTurkishChars(inp), exp);
  });

  const diacriticPairs = [
    ['C\u0327ocuk', 'Çocuk'], ['c\u0327ic\u0327ek', 'çiçek'],
    ['S\u0327ehir', 'Şehir'], ['s\u0327arkı', 'şarkı'],
    ['daG\u0306', 'daĞ'], ['dag\u0306', 'dağ'],
    ['I\u0307stanbul', 'İstanbul'], ['i\u0307lim', 'ilim'],
    ['O\u0308rnek', 'Örnek'], ['o\u0308dev', 'ödev'],
    ['U\u0308lke', 'Ülke'], ['u\u0308züm', 'üzüm'],
    ['C \u0327ağ', 'Çağ'], ['S \u0327imdi', 'Şimdi']
  ];
  diacriticPairs.forEach(([inp, exp], i) => {
    assertEq(C1, `diacritic-${i}`, normalizeTurkishChars(inp), exp);
  });

  const casePairs = [
    ['İSTANBUL', 'istanbul', 'İSTANBUL'],
    ['IŞIK', 'ışık', 'IŞIK'],
    ['ÇAĞDAŞ', 'çağdaş', 'ÇAĞDAŞ'],
    ['ÖĞRENCİ', 'öğrenci', 'ÖĞRENCİ'],
    ['ÜZÜM', 'üzüm', 'ÜZÜM'],
    ['ŞEHİR', 'şehir', 'ŞEHİR'],
    ['ĞAZİ', 'ğazi', 'ĞAZİ'],
    ['BİLGİ', 'bilgi', 'BİLGİ'],
    ['KIRIK', 'kırık', 'KIRIK'],
    ['GÜNEŞ', 'güneş', 'GÜNEŞ']
  ];
  casePairs.forEach(([upper, lower, backUpper], i) => {
    assertEq(C1, `trLower-${i}`, trLower(upper), lower);
    assertEq(C1, `trUpper-${i}`, trUpper(lower), backUpper);
  });

  // 15 more combined Turkish uppercase/lowercase verification checks
  const extraTrWords = [
    'Çanakkale', 'Şanlıurfa', 'Ğümüşhane', 'İzmir', 'Iğdır',
    'Ödemiş', 'Üsküdar', 'İçindekiler', 'Önsöz', 'Giriş',
    'Çağdaşlaşma', 'Geliştirmek', 'Öğretmen', 'Sivil', 'Başarılar'
  ];
  extraTrWords.forEach((w, i) => {
    const norm = normalizeTurkishChars(w);
    assertEq(C1, `roundtrip-nfc-${i}`, norm, w);
    assertTrue(C1, `has-tr-case-${i}`, trUpper(trLower(w)) === trUpper(w));
  });

  /* =====================================================================
     2. BROKEN WORD / SYLLABLE & STRAY SINGLE-LETTER HEALING (500+ cases)
     ===================================================================== */
  const C2 = '2. Broken Word & Syllable Healing';
  const curatedBrokenPairs = [
    ['si vil', 'sivil'],
    ['Si vil', 'Sivil'],
    ['Sİ VİL', 'SİVİL'],
    ['si vil toplum', 'sivil toplum'],
    ['başarıla r', 'başarılar'],
    ['BAŞARILA R', 'BAŞARILAR'],
    ['B aşarılar', 'Başarılar'],
    ['b a ş a r ı', 'başarı'],
    ['G İ R İ Ş', 'GİRİŞ'],
    ['cumhuriye t', 'cumhuriyet'],
    ['hü kümet', 'hükümet'],
    ['ta rih', 'tarih'],
    ['bi lim', 'bilim'],
    ['to plum', 'toplum'],
    ['ka rar', 'karar'],
    ['ge lecek', 'gelecek'],
    ['sa vaş', 'savaş'],
    ['dü zen', 'düzen'],
    ['dev let', 'devlet'],
    ['as ker', 'asker'],
    ['öğ renci', 'öğrenci'],
    ['ül ke', 'ülke'],
    ['ba şarı', 'başarı'],
    ['geliştir mek', 'geliştirmek'],
    ['A tatürk', 'Atatürk'],
    ['Atatürk ’ün', 'Atatürk’ün'],
    ["1933 'te", "1933'te"],
    ['1 9 2 3', '1923'],
    ['1 911', '1911'],
    ['1 93 3', '1933'],
    ['2 0. yüzyıl', '20. yüzyıl'],
    ['1 1 yıl', '11 yıl'],
    ['si-\nvil', 'sivil'],
    ['geliş- 42 tirmek', 'geliştirmek'],
    ['başa-\nrılar', 'başarılar'],
    ['doğ ru', 'doğru'],
    ['son ra', 'sonra'],
    ['“ kelime ”', '“kelime”'],
    ['" odak "', '"odak"'],
    ['( sayfa )', '(sayfa)'],
    ['KEMA LİZM', 'KEMALİZM'],
    ['Sİ VİL', 'SİVİL'],
    ['toplum sal', 'toplumsal'],
    ['gerçek leşme', 'gerçekleşme'],
    ['bilim sel', 'bilimsel'],
    ['öğret men', 'öğretmen'],
    ['araş tırma', 'araştırma'],
    ['yön tem', 'yöntem'],
    ['ge lişim', 'gelişim'],
    ['yü züncü', 'yüzüncü']
  ];

  curatedBrokenPairs.forEach(([broken, fixed], i) => {
    assertEq(C2, `curated-${i}: ${broken}`, repairBrokenTokens(broken), fixed);
  });

  // Programmatic 2-letter broken first syllable matrix (200+ cases)
  const brokenSyllableBank = [
    ['si', 'vil'], ['si', 'yah'], ['si', 'lah'], ['si', 'stem'], ['si', 'yasi'],
    ['bi', 'lim'], ['bi', 'rey'], ['bi', 'lgisayar'], ['bi', 'çim'], ['bi', 'na'],
    ['hü', 'kümet'], ['hü', 'cre'], ['hü', 'rriyet'], ['hü', 'küm'], ['hü', 'ner'],
    ['ka', 'rar'], ['ka', 'nun'], ['ka', 'vram'], ['ka', 'ynak'], ['ka', 'pı'],
    ['ge', 'lecek'], ['ge', 'lişim'], ['ge', 'rek'], ['ge', 'nel'], ['ge', 'ce'],
    ['sa', 'vaş'], ['sa', 'nat'], ['sa', 'vunma'], ['sa', 'ğlık'], ['sa', 'bah'],
    ['dü', 'zen'], ['dü', 'şünce'], ['dü', 'nya'], ['dü', 'zey'], ['dü', 'nem'],
    ['ül', 'ke'], ['ül', 'kü'], ['öğ', 'renci'], ['öğ', 'retmen'], ['öğ', 'retim'],
    ['ba', 'şarı'], ['ba', 'sın'], ['ba', 'ğlantı'], ['ba', 'kış'], ['ba', 'rış'],
    ['ko', 'şul'], ['ko', 'num'], ['ko', 'nuşma'], ['ko', 'ruma'], ['ko', 'lay'],
    ['ça', 'lışma'], ['ça', 'ğdaş'], ['ça', 'tışma'], ['ça', 're'], ['ça', 'ba'],
    ['me', 'tin'], ['me', 'deniyet'], ['me', 'rkez'], ['me', 'saj'], ['me', 'sele'],
    ['ku', 'rum'], ['ku', 'vvet'], ['ku', 'ral'], ['ku', 'llanım'], ['ku', 'şak'],
    ['va', 'tan'], ['va', 'rlık'], ['va', 'kit'], ['va', 'sıta'], ['va', 'zifesi'],
    ['sı', 'nıf'], ['sı', 'nav'], ['sı', 'cak'], ['sı', 'nır'], ['sı', 'ra'],
    ['do', 'ğru'], ['do', 'ğa'], ['do', 'layı'], ['do', 'stluk'], ['do', 'kum'],
    ['to', 'plum'], ['to', 'pluluk'], ['to', 'plantı'], ['to', 'prakta'], ['ta', 'rih'],
    ['dev', 'let'], ['as', 'ker'], ['geliş', 'tirmek'], ['yaz', 'ması'], ['oku', 'mak']
  ];

  // Test lowercase, TitleCase, ALLCAPS, and inside a sentence (85 * 4 = 340 cases)
  brokenSyllableBank.forEach(([a, b], i) => {
    const joined = a + b;
    assertEq(C2, `syl-lower-${i}`, repairBrokenTokens(`${a} ${b}`), joined);

    const capA = trUpper(a[0]) + a.slice(1);
    assertEq(C2, `syl-title-${i}`, repairBrokenTokens(`${capA} ${b}`), trUpper(joined[0]) + joined.slice(1));

    const upA = trUpper(a);
    const upB = trUpper(b);
    assertEq(C2, `syl-caps-${i}`, repairBrokenTokens(`${upA} ${upB}`), trUpper(joined));

    assertEq(C2, `syl-sent-${i}`, repairBrokenTokens(`Bu ${a} ${b} önemlidir.`), `Bu ${joined} önemlidir.`);
  });

  // Programmatic detached trailing single letter & bound suffix cases (150+ cases)
  const trailingSingleRoots = [
    ['başarıla', 'r'], ['cumhuriye', 't'], ['hüküme', 't'], ['kitapla', 'r'], ['insanla', 'r'],
    ['düşünceni', 'n'], ['gelişmeni', 'n'], ['yöntemle', 'r'], ['kütüphane', 'm'], ['öğrencile', 'r'],
    ['tarihi', 'n'], ['toplumu', 'n'], ['devleti', 'n'], ['sistemi', 'n'], ['kurumla', 'r'],
    ['sorunla', 'r'], ['kavramla', 'r'], ['değişimi', 'n'], ['zamanı', 'n'], ['kelimele', 'r'],
    ['cümlele', 'r'], ['sayfala', 'r'], ['bölümle', 'r'], ['metinle', 'r'], ['örnekle', 'r'],
    ['araştırmala', 'r'], ['çalışmala', 'r'], ['stratejile', 'r'], ['kararla', 'r'], ['uygulamala', 'r'],
    ['teknolojini', 'n'], ['mühendislik', ''], ['eğitimi', 'n'], ['felsefeni', 'n'], ['bilimi', 'n']
  ];
  trailingSingleRoots.forEach(([stem, tail], i) => {
    if (!tail) return;
    assertEq(C2, `trail-1-${i}`, healStraySingleLetters(`${stem} ${tail}`), stem + tail);
    assertEq(C2, `trail-punct-${i}`, healStraySingleLetters(`${stem} ${tail}.`), `${stem}${tail}.`);
    assertEq(C2, `trail-sent-${i}`, repairBrokenTokens(`Yeni ${stem} ${tail} geldi.`), `Yeni ${stem}${tail} geldi.`);
  });

  const detachedSuffixPairs = [
    ['kitap', 'lar'], ['kitap', 'lardan'], ['insan', 'ların'], ['bilim', 'ler'], ['yöntem', 'leri'],
    ['toplum', 'sal'], ['gerçek', 'leşen'], ['çağdaş', 'laşma'], ['geliş', 'tirmek'], ['oku', 'maktadır'],
    ['yaz', 'maktadır'], ['gör', 'mektedir'], ['anla', 'şılır'], ['özgür', 'lük'], ['bütün', 'lüğü'],
    ['sürdürüle', 'bilir'], ['araştır', 'malar'], ['düşün', 'celer'], ['karar', 'sız'], ['verim', 'lilik'],
    ['anlam', 'sız'], ['hız', 'lanmak'], ['odak', 'lanmak'], ['bağım', 'sızlık'], ['cumhur', 'iyet']
  ];
  detachedSuffixPairs.forEach(([root, suf], i) => {
    assertEq(C2, `suf-heal-${i}`, healBrokenTurkishSyllables(`${root} ${suf}`), root + suf);
  });

  /* =====================================================================
     3. FALSE-POSITIVE PROTECTION (300+ cases)
     ===================================================================== */
  const C3 = '3. False-Positive Protection';
  const validTwoLetterSentences = [
    'bu ev güzeldir', 've o geldi', 'da var mı', 'ki bu doğru', 'su iç ve dinlen',
    'el al ve git', 'iş bul hemen', 'ne iyi oldu', 'az kaldı ama bitti', 'en güzel gün',
    'ön sıra boştu', 'üç gün sürdü', 'şu an buradayım', 'ya sen ya ben', 'ol ya da öl',
    'at ve it koştu', 'ak ve kara', 'az çok biliyor', 'on yıl geçti', 'un ve tuz ekle',
    'ev çok temizdi', 'ay ve güneş', 'ot ve su vardı', 'ip ve ağ hazır', 'ad ve soyad',
    'iç ve dış politika', 'aç ve tok insan', 'eş ve dost geldi', 'ok ve yay', 'iz ve toz',
    'öz ve söz birliği', 'an ve an izledi', 'il ve ilçe merkezi', 'et ve süt ürünleri', 'ek ve kök yapısı'
  ];

  // Test each valid sentence as-is and with capitalization variations (35 * 3 = 105 cases)
  validTwoLetterSentences.forEach((sent, i) => {
    assertEq(C3, `valid-tr-${i}`, repairBrokenTokens(sent), sent);
    const capSent = trUpper(sent[0]) + sent.slice(1);
    assertEq(C3, `valid-tr-cap-${i}`, repairBrokenTokens(capSent), capSent);
    assertEq(C3, `valid-tr-punct-${i}`, repairBrokenTokens(`${capSent}.`), `${capSent}.`);
  });

  // Standalone 'o' and 'O' pronouns (50 cases)
  const pronounOSentences = [
    'O gün geldi', 'O zaman anladım', 'O kitap çok iyi', 'O kadar hızlı ki', 'O büyük bir adım',
    'O bir mühendis', 'O şehirde yaşadı', 'O yıl savaş bitti', 'O çocuk koştu', 'O gece sessizdi',
    'o gün geldi', 'o zaman bitti', 'o kitap masada', 'o kadar kolay', 'o büyük ev',
    'o bir doktor', 'o şehir uzak', 'o yıl geçti', 'o ses duyuldu', 'o an durdu',
    'O evin önünde durdu', 'O okul çok eski', 'O adam konuştu', 'O kadın güldü', 'O duvar yıkıldı'
  ];
  pronounOSentences.forEach((sent, i) => {
    assertEq(C3, `pronoun-o-${i}`, repairBrokenTokens(sent), sent);
    assertEq(C3, `pronoun-o-dot-${i}`, repairBrokenTokens(`${sent}.`), `${sent}.`);
  });

  // English technical & general phrases must NOT merge (80 cases)
  const validEnglishPhrases = [
    'in the book', 'to be or not to be', 'is an apple', 'of AI systems', 'at 5 km',
    'by the way', 'on the page', 'no one knows', 'so far so good', 'up to you',
    'we are ready', 'he is here', 'if you can', 'do not stop', 'go to work',
    'it is a test', 'this is a book', 'read a page', 'in a new world', 'as a result',
    'or you can wait', 'my new code', 'me to you', 'at home now', 'on a fast track',
    'in the morning', 'to read fast', 'to make it work', 'of the system', 'by all means',
    'is it good', 'an old story', 'no new message', 'so much time', 'up and down',
    'we can read', 'he was right', 'if it works', 'do it now', 'go home early'
  ];
  validEnglishPhrases.forEach((phrase, i) => {
    assertEq(C3, `en-phrase-${i}`, repairBrokenTokens(phrase), phrase);
    assertEq(C3, `en-phrase-cap-${i}`, repairBrokenTokens(phrase[0].toUpperCase() + phrase.slice(1)), phrase[0].toUpperCase() + phrase.slice(1));
  });

  // Numbers, decimals, ordinals, Turkish abbreviations & poems (70+ cases)
  const abbrAndPoemCases = [
    'Dr. Ali geldi.', 'Prof. Dr. Ayşe konuştu.', 'Av. Mehmet bey burada.',
    '20. yüzyıl başında.', '3.14 sayısı önemlidir.', '1.5 kat hızlandı.',
    '1919 yılında başladı.', '1923 tarihinde kuruldu.', 's. 45 içinde yazılı.',
    'bkz. sayfa 12.', 'vs. gibi durumlar.', 'vb. konular işlendi.',
    'T.C. yasalarına göre.', 'M.Ö. 300 yılları.', 'II. Dünya Savaşı.',
    'Sessiz bir akşamüstü başlar yolculuk.', 'Her dize kendi ritmiyle akar zihne.',
    'Ve o an bir yıldız kaydı.', 'Bu da geçer ya hu.', 'Ne var ki zaman kısa.'
  ];
  abbrAndPoemCases.forEach((txt, i) => {
    assertEq(C3, `abbr-poem-${i}`, repairBrokenTokens(txt), txt);
  });

  // Correct text stays as it is: words that look like endings, units, labels, tables, names
  const cleanTexts = [
    'Bu tür sorular bir tür oyundur.', 'Portakalda C vitamini bulunur.', 'O önemli gün geldi.',
    'Direk 3 m uzakta duruyor.', 'Seçenekler a) elma b) armut', 'Seçenekler A B C D şeklindedir.',
    'Düğün üç kere ertelendi.', 'Halep vilayeti sağ kanattaydı.', 'Yeni lüks villa göle bakıyor.',
    'Dağ yolu bağ sahibine kaldı.', 'Satır 1 2 3 4 olarak okunur.', 'Oran 20 40 arasındadır.',
    '"Kelile ve Dimne"nin çevirisi', 'Rodos ve Leryos adaları', 'TABLO C', 'BÖLÜM I',
    'In a Nutshell', 'La Peste', 'Le Petit Prince'
  ];
  cleanTexts.forEach((txt, i) => {
    assertEq(C3, `clean-text-${i}`, repairBrokenTokens(txt), txt);
  });
  const cleanDocument = cleanTexts.slice(0, 13).join(' ');
  assertEq(C3, 'clean-document-not-split', hasSplitWords(cleanDocument), false);
  assertEq(C3, 'clean-document-unchanged', repairBrokenTokens(cleanDocument), cleanDocument);
  assertEq(
    C3,
    'english-abstract-not-split',
    hasSplitWords(`${cleanDocument} In this study we look at the role of a small town as part of a wider network of trade.`),
    false
  );

  // A text with torn words is still healed, whatever its length
  const tornDocument = 'Si vil toplum başarıla r elde etti. Bu tür çalışmalar geliştir mek için do ğru bir yol sunar. ' +
    'Me tin üzerinde düşünen herkes aynı sonuca varır ve değiş imi görür. Yazarın kitap ları okunur, ' +
    'okur da kendi yolunu çizer ve ilerle meye devam eder.';
  assertTrue(C3, 'torn-document-split', hasSplitWords(tornDocument));
  ['Sivil toplum', 'başarılar elde', 'Bu tür çalışmalar', 'geliştirmek', 'doğru', 'Metin üzerinde', 'kitapları'].forEach((part, i) => {
    assertTrue(C3, `torn-document-${i}`, repairBrokenTokens(tornDocument).includes(part));
  });

  // Words hyphenated at the end of a line
  assertEq(C3, 'line-hyphen-ya', repairBrokenTokens('Bütün dün-\nya izledi.'), 'Bütün dünya izledi.');
  assertEq(C3, 'line-hyphen-ve', repairBrokenTokens('Bir kah-\nve içti.'), 'Bir kahve içti.');
  assertEq(C3, 'line-hyphen-tail', repairBrokenTokens('Kitap kitle-\nsi kullanılması için.'), 'Kitap kitlesi kullanılması için.');

  // PDF: the whole document decides, not the single line
  const pdfDocument = lines => assemblePdfDocumentFromRawPages(
    [{ pageNum: 1, width: 500, height: 700, lines: lines.map((text, i) => ({ text, fontSize: 10, x: 50, y: 600 - i * 14, width: 400 })) }],
    [],
    { totalPages: 1 }
  ).words.join(' ');
  const cleanPdf = pdfDocument([
    'Bu çalışma ne tür belgelerin saklandığını ve bunların nasıl kullanıl-', 'dığını ele alır. Belgelerin bir kısmı m harfi',
    'ile işaretlenmiş, kalanı ise yalnızca tarih sırasına göre dizilmiştir ve', 'sağ köşelerinde numaraları vardır.'
  ]);
  assertTrue(C3, 'pdf-clean-kind', cleanPdf.includes('ne tür belgelerin'));
  assertTrue(C3, 'pdf-clean-hyphen', cleanPdf.includes('kullanıldığını ele alır'));
  assertTrue(C3, 'pdf-clean-letter', cleanPdf.includes('m harfi ile'));
  assertTrue(C3, 'pdf-clean-right', cleanPdf.includes('sağ köşelerinde'));
  const tornPdf = pdfDocument([
    'Si vil toplum üzerine yazılan bu met inlerin başarıla rı ortadadır ve', 'geliştir mek için do ğru yöntem seçilmelidir. Bu tür',
    'çalışma lar yıllardır sürüyor ve yeni kuşaklar tarafından oku nuyor.'
  ]);
  assertTrue(C3, 'pdf-torn-start', tornPdf.includes('Sivil toplum'));
  assertTrue(C3, 'pdf-torn-end', tornPdf.includes('geliştirmek') && tornPdf.includes('çalışmalar'));
  assertTrue(C3, 'pdf-torn-word-kept', tornPdf.includes('Bu tür'));

  assertTrue(C3, 'isAbbr-dr', isDecimalOrAbbreviation('Dr.'));
  assertTrue(C3, 'isAbbr-prof', isDecimalOrAbbreviation('Prof.'));
  assertTrue(C3, 'isAbbr-ord', isDecimalOrAbbreviation('20.'));
  assertTrue(C3, 'isAbbr-dec', isDecimalOrAbbreviation('3.14'));
  assertTrue(C3, 'isAbbr-roman', isDecimalOrAbbreviation('II.'));
  assertEq(C3, 'isAbbr-normal', isDecimalOrAbbreviation('kitap.'), false);
  assertTrue(C3, 'binary-detect', isBinaryContent('\x00\x01\x02\x03\x04\x05\x06\x07binary'));
  assertEq(C3, 'binary-clean', isBinaryContent('Normal Türkçe metin'), false);

  /* =====================================================================
     4. STRICT TOC & PREFACE DETECTION (500+ synthetic documents)
     ===================================================================== */
  const C4 = '4. Strict TOC & Preface Detection';

  // 4A. Positive TOC cases (100+ cases)
  for (let i = 0; i < 40; i++) {
    const pages = [
      {
        pdfPageNum: 1,
        lines: [{ text: 'Kısa Kapak Başlığı', y: 700, fontSize: 20 }]
      },
      {
        pdfPageNum: 2,
        lines: [
          { text: 'İÇİNDEKİLER', y: 740, fontSize: 16 },
          { text: `Önsöz .......................... 5`, y: 700, fontSize: 11 },
          { text: `Giriş ve Yöntem ................ ${12 + i}`, y: 680, fontSize: 11 },
          { text: `Bölüm ${i + 1}: Ana Konu ......... ${30 + i}`, y: 660, fontSize: 11 },
          { text: `Sonuç .......................... ${60 + i}`, y: 640, fontSize: 11 }
        ]
      },
      {
        pdfPageNum: 5,
        lines: [
          { text: 'Önsöz', y: 720, fontSize: 14 },
          { text: 'Bu kitabın önsözü okuyucuya temel çerçeveyi sunar ve asla silinmemelidir.', y: 690, fontSize: 11 }
        ]
      },
      {
        pdfPageNum: 12 + i,
        lines: [
          { text: `Giriş ve Yöntem`, y: 720, fontSize: 14 },
          { text: 'Bilimsel araştırma yöntemleri üzerine kapsamlı inceleme burada başlar.', y: 690, fontSize: 11 }
        ]
      },
      {
        pdfPageNum: 30 + i,
        lines: [
          { text: `Bölüm ${i + 1}: Ana Konu`, y: 720, fontSize: 14 },
          { text: 'Ana konunun ayrıntıları bu bölümde ele alınmaktadır.', y: 690, fontSize: 11 }
        ]
      },
      {
        pdfPageNum: 60 + i,
        lines: [
          { text: 'Sonuç', y: 720, fontSize: 14 },
          { text: 'Genel değerlendirme ve sonuç metni burada yer alır.', y: 690, fontSize: 11 }
        ]
      }
    ];
    const doc = assemblePdfDocumentFromRawPages(pages, [], { totalPages: 90 + i });
    assertEq(C4, `pos-toc-len-${i}`, doc.chapters.length, 4);
    assertTrue(C4, `pos-preface-kept-${i}`, doc.finalText.includes('önsözü okuyucuya'));
    assertEq(C4, `pos-toc-first-${i}`, doc.chapters[0].title, 'Önsöz');
  }

  // Dotless geometric right-aligned TOC (40 cases)
  for (let i = 0; i < 40; i++) {
    const tocLines = [
      { text: 'İçindekiler', y: 740, fontSize: 16 },
      { text: 'Önsöz 4', y: 700, fontSize: 11, rightNumber: 4, rightNumberX: 520, leftTitle: 'Önsöz' },
      { text: 'Birinci Kısım 10', y: 680, fontSize: 11, rightNumber: 10, rightNumberX: 521, leftTitle: 'Birinci Kısım' },
      { text: `İkinci Kısım ${22 + i}`, y: 660, fontSize: 11, rightNumber: 22 + i, rightNumberX: 520, leftTitle: 'İkinci Kısım' },
      { text: `Üçüncü Kısım ${40 + i}`, y: 640, fontSize: 11, rightNumber: 40 + i, rightNumberX: 522, leftTitle: 'Üçüncü Kısım' }
    ];
    assertTrue(C4, `geo-toc-detect-${i}`, isTocPage(tocLines, 2, 120, false));
  }

  // Preface BEFORE TOC must NEVER be dropped (20 cases)
  for (let i = 0; i < 20; i++) {
    const pages = [
      {
        pdfPageNum: 1,
        lines: [{ text: 'Kitap Kapağı', y: 700, fontSize: 22 }]
      },
      {
        pdfPageNum: 2,
        lines: [
          { text: 'ISBN 978-605-0000-00-0', y: 700, fontSize: 9 },
          { text: 'Tüm hakları saklıdır. Yayın hakları yayınevine aittir.', y: 680, fontSize: 9 },
          { text: 'Baskı ve cilt: Örnek Matbaa', y: 660, fontSize: 9 }
        ]
      },
      {
        pdfPageNum: 3,
        lines: [
          { text: 'ÖNSÖZ', y: 720, fontSize: 14 },
          { text: `Bu önsöz TOC sayfasından önce gelmektedir ve seri ${i} için mutlaka korunmalıdır.`, y: 690, fontSize: 11 }
        ]
      },
      {
        pdfPageNum: 4,
        lines: [
          { text: 'İÇİNDEKİLER', y: 740, fontSize: 16 },
          { text: 'Önsöz .................. 3', y: 700, fontSize: 11 },
          { text: 'Giriş .................. 5', y: 680, fontSize: 11 }
        ]
      },
      {
        pdfPageNum: 5,
        lines: [
          { text: 'Giriş', y: 720, fontSize: 14 },
          { text: 'Birinci bölüm metni burada başlar ve devam eder.', y: 690, fontSize: 11 }
        ]
      }
    ];
    const doc = assemblePdfDocumentFromRawPages(pages, [], { totalPages: 40 });
    assertTrue(C4, `preface-before-toc-kept-${i}`, doc.finalText.includes(`seri ${i} için mutlaka korunmalıdır`));
    assertEq(C4, `preface-before-toc-chapters-${i}`, doc.chapters.length, 2);
    assertTrue(C4, `pub-page-removed-${i}`, !doc.finalText.includes('978-605'));
  }

  // 4B. Negative TOC cases: MUST produce chapters.length === 0 (400+ synthetic documents!)
  // 100 Poems
  for (let i = 0; i < 100; i++) {
    const poemPages = [
      {
        pdfPageNum: 1,
        lines: [
          { text: `Şiir ${i + 1}: Akşam Rüzgarı`, y: 740, fontSize: 14 },
          { text: 'Sessiz bir akşamüstü başlar yolculuk...', y: 700, fontSize: 11 },
          { text: 'Ufukta kızıl bir çizgi belirdiğinde...', y: 680, fontSize: 11 },
          { text: 'Her dize kendi ritmiyle akar zihne...', y: 660, fontSize: 11 },
          { text: 'Zaman durur gibi olur saat 11', y: 640, fontSize: 11 }
        ]
      }
    ];
    const doc = assemblePdfDocumentFromRawPages(poemPages, [], { totalPages: 2 });
    assertEq(C4, `neg-poem-pdf-${i}`, doc.chapters.length, 0);
  }

  // 100 Chronologies & historical year lists (years 1919, 1923, 2024 must NEVER look like TOC page numbers!)
  for (let i = 0; i < 100; i++) {
    const yr = 1900 + (i % 90);
    const chronoLines = [
      { text: `Cumhuriyetin İlk Yılları Kronolojisi ${yr}`, y: 740, fontSize: 12 },
      { text: `Büyük Millet Meclisi açılışı ......... ${yr}`, y: 700, fontSize: 11 },
      { text: `Yeni eğitim yasası .................. ${yr + 1}`, y: 680, fontSize: 11 },
      { text: `Sanayi hamlesi ...................... ${yr + 2}`, y: 660, fontSize: 11 },
      { text: `Bilimsel reform ..................... ${yr + 3}`, y: 640, fontSize: 11 }
    ];
    assertEq(C4, `neg-chrono-${i}`, isTocPage(chronoLines, 2, 120, false), false);
    assertEq(C4, `neg-year-check-${i}`, isLikelyYearNotPage(yr, 120), true);
  }

  // 100 Prose/Ellipsis/Data-Table pages
  for (let i = 0; i < 100; i++) {
    const tableOrProse = [
      { text: `Üretim miktarı ... ${500 - i * 3}`, y: 700, fontSize: 11, rightNumber: 500 - i * 3, rightNumberX: 400 + (i % 5) * 30, leftTitle: 'Üretim miktarı' },
      { text: `İhracat tutarı ... ${120 + i}`, y: 680, fontSize: 11, rightNumber: 120 + i, rightNumberX: 520, leftTitle: 'İhracat tutarı' },
      { text: `Nüfus yoğunluğu ... ${40}`, y: 660, fontSize: 11, rightNumber: 40, rightNumberX: 450, leftTitle: 'Nüfus yoğunluğu' },
      { text: `Ortalama değer ... ${1950}`, y: 640, fontSize: 11 }
    ];
    assertEq(C4, `neg-table-nonmono-${i}`, isTocPage(tableOrProse, 3, 80, false), false);
  }

  // 50 Plain text poems/essays without TOC header + 50 junk native PDF outlines
  for (let i = 0; i < 50; i++) {
    const plainPoem = `Dize bir burada\nDize iki şu anda\nDize üç ${i + 1}\nSon dize burada biter.`;
    const res = extractChaptersFromPlainText(plainPoem);
    assertEq(C4, `neg-plain-poem-${i}`, res.chapters.length, 0);

    const junkOutline = [
      { title: 'Page 1', pdfPage: 1, page: 1 },
      { title: 'Page 2', pdfPage: 2, page: 2 },
      { title: `Slide ${i + 1}`, pdfPage: 3, page: 3 }
    ];
    assertEq(C4, `neg-junk-outline-${i}`, filterNativePdfOutline(junkOutline, 50).length, 0);
  }

  // Same-page junk outline rejection
  const flatOutline = [
    { title: 'Bölüm A', pdfPage: 1, page: 1 },
    { title: 'Bölüm B', pdfPage: 1, page: 1 },
    { title: 'Bölüm C', pdfPage: 1, page: 1 },
    { title: 'Bölüm D', pdfPage: 1, page: 1 }
  ];
  assertEq(C4, 'neg-flat-outline', filterNativePdfOutline(flatOutline, 50).length, 0);

  // Publisher page protection check
  assertEq(
    C4,
    'pub-protects-preface',
    isPublisherOrBioPage('Önsöz. Bu eserin tüm hakları saklıdır, yayınevine teşekkürler.', [{ text: 'ÖNSÖZ' }], 3),
    false
  );
  assertTrue(
    C4,
    'pub-catches-copyright',
    isPublisherOrBioPage('ISBN 978-975-0000-00-0 Sertifika No 12345 Tüm hakları saklıdır Baskı ve cilt Matbaa', [{ text: 'Künye' }], 2)
  );
  assertTrue(C4, 'preface-detect-tr', isPrefaceLine('ÖN SÖZ'));
  ['Sunuş', 'SUNUŞ', 'Sunuş ve Teşekkür', 'Takdim'].forEach(title => assertTrue(C4, `preface-detect-${title}`, isPrefaceLine(title)));
  ['Giriş', 'GİRİŞ', 'Giriş: Kuram', 'Sunuş', 'Bölüm 2'].forEach(title => assertTrue(C4, `intro-detect-${title}`, isIntroOrChapterHeadingLine(title)));
  ['Sunuşu kendisi yazdı.', 'Girişim Sermayesi', 'Önsözde anlatılır.'].forEach(text => assertEq(C4, `intro-detect-longer-word-${text}`, isIntroOrChapterHeadingLine(text), false));
  ['Önsöz', 'Sunuş', 'Giriş'].forEach(title => {
    const lines = [title, 'Bu kitabın yazarı 1905 yılında Edirne’de doğdu ve ilk ve orta öğrenimini orada tamamladı.', 'Bu yazı onun hayatını anlatır.'];
    const pages = [lines, ['Birinci bölümün metni burada başlar ve uzun süre devam eder.']].map((page, k) => ({
      pdfPageNum: 6 + k * 14,
      lines: page.map((text, i) => ({ text, y: 740 - i * 16, fontSize: 11 }))
    }));
    assertTrue(C4, `preface-page-kept-${title}`, assemblePdfDocumentFromRawPages(pages, [], { totalPages: 100 }).finalText.includes('Bu yazı onun hayatını anlatır.'));
  });

  // Dot leaders can be longer than the title, the length of the line says nothing about prose
  const leaderTitles = ['Denizin Sesi', 'Uzak Kıyılar', 'Rüzgârın Yönü', 'Gece Yolculuğu', 'Son Liman'];
  [40, 95, 150].forEach(dots => {
    const entries = leaderTitles.map((title, k) => ({ text: `${title} ${'.'.repeat(dots)} ${5 + k * 4}` }));
    assertTrue(C4, `toc-leaders-${dots}-with-title`, isTocPage([{ text: 'İçindekiler' }, ...entries], 2, 60, false));
    assertTrue(C4, `toc-leaders-${dots}-without-title`, isTocPage(entries, 2, 60, false));
  });
  assertEq(C4, 'parse-txt-no-toc', parseTxtString('Merhaba dünya.\nBu kısa bir deneme metnidir.').chapters.length, 0);

  /* =====================================================================
     5. ORP, RSVP TIMING, ADAPTIVE PDF GEOMETRY & TIMER (100+ cases)
     ===================================================================== */
  const C5 = '5. ORP, Timing & Adaptive Geometry';

  // ORP verification (35 cases)
  const orpG = calculateOrp('geliştirmek');
  assertEq(C5, 'orp-gelistirmek-left', orpG.left, 'geliş');
  assertEq(C5, 'orp-gelistirmek-center', orpG.center, 't');
  assertEq(C5, 'orp-gelistirmek-right', orpG.right, 'irmek');

  const orpQuoted = calculateOrp('“geliştirmek”,');
  assertEq(C5, 'orp-quoted-left', orpQuoted.left, '“geliş');
  assertEq(C5, 'orp-quoted-center', orpQuoted.center, 't');
  assertEq(C5, 'orp-quoted-right', orpQuoted.right, 'irmek”,');

  const orpParen = calculateOrp('(Türkçe)');
  assertEq(C5, 'orp-paren-center', orpParen.center, 'r');

  for (let len = 1; len <= 20; len++) {
    const w = 'a'.repeat(len);
    const r = calculateOrp(w);
    const expectedMid = len <= 1 ? 0 : Math.floor((len - 1) / 2);
    assertEq(C5, `orp-len-${len}`, r.left.length, expectedMid);
    assertEq(C5, `orp-reconstruct-${len}`, r.left + r.center + r.right, w);

    const wrapped = `"${w}",`;
    const rw = calculateOrp(wrapped);
    assertEq(C5, `orp-wrapped-len-${len}`, rw.left.length, 1 + expectedMid);
    assertEq(C5, `orp-wrapped-reconstruct-${len}`, rw.left + rw.center + rw.right, wrapped);
  }

  // Timing & end-of-sentence / end-of-chapter deceleration floors (30 cases)
  [200, 450, 700, 900].forEach(wpm => {
    const normalDelay = computeWordDelayMs({
      word: 'kelime',
      index: 5,
      totalWords: 50,
      wpm,
      playBurstWordCount: 25,
      chapters: [{ title: 'B2', wordIndex: 30 }],
      settings: { rampUp: true, dynamicLength: true, punctuationPause: true }
    });
    const endSentenceDelay = computeWordDelayMs({
      word: 'bitti.',
      index: 6,
      totalWords: 50,
      wpm,
      playBurstWordCount: 25,
      chapters: [{ title: 'B2', wordIndex: 30 }],
      settings: { rampUp: true, dynamicLength: true, punctuationPause: true }
    });
    const preChapter2 = computeWordDelayMs({
      word: 'önceki',
      index: 27,
      totalWords: 50,
      wpm,
      playBurstWordCount: 25,
      chapters: [{ title: 'B2', wordIndex: 30 }],
      settings: { rampUp: true, dynamicLength: true, punctuationPause: true }
    });
    const preChapter1 = computeWordDelayMs({
      word: 'sonraki',
      index: 28,
      totalWords: 50,
      wpm,
      playBurstWordCount: 25,
      chapters: [{ title: 'B2', wordIndex: 30 }],
      settings: { rampUp: true, dynamicLength: true, punctuationPause: true }
    });
    const lastBeforeChapter = computeWordDelayMs({
      word: 'son',
      index: 29,
      totalWords: 50,
      wpm,
      playBurstWordCount: 25,
      chapters: [{ title: 'B2', wordIndex: 30 }],
      settings: { rampUp: true, dynamicLength: true, punctuationPause: true }
    });

    assertTrue(C5, `delay-sent-floor-${wpm}`, endSentenceDelay >= 380 && endSentenceDelay > normalDelay);
    assertTrue(C5, `delay-chap-2-${wpm}`, preChapter2 >= 220);
    assertTrue(C5, `delay-chap-1-${wpm}`, preChapter1 >= 300);
    assertTrue(C5, `delay-chap-0-${wpm}`, lastBeforeChapter >= 820);
  });

  // Ramp-up check
  const rampStart = computeWordDelayMs({
    word: 'kelime',
    index: 0,
    totalWords: 20,
    wpm: 500,
    playBurstWordCount: 0,
    settings: { rampUp: true, dynamicLength: false, punctuationPause: false }
  });
  const rampFull = computeWordDelayMs({
    word: 'kelime',
    index: 10,
    totalWords: 20,
    wpm: 500,
    playBurstWordCount: 20,
    settings: { rampUp: true, dynamicLength: false, punctuationPause: false }
  });
  assertTrue(C5, 'ramp-up-slower-start', rampStart > rampFull);

  // Sentence start & chapter navigation & Önsöz skip (12 cases)
  const sampleWords = ['Bu', 'ilk', 'cümle.', 'Dr.', 'Ali', 'ikinci', 'cümleye', 'geçti.', 'Üçüncü', 'cümle.'];
  assertEq(C5, 'sent-start-0', findSentenceStartIndex(sampleWords, 0), 0);
  assertEq(C5, 'sent-start-abbr', findSentenceStartIndex(sampleWords, 6), 3);
  assertEq(C5, 'sent-start-third', findSentenceStartIndex(sampleWords, 9), 8);

  const navBook = {
    totalWords: 100,
    chapters: [
      { title: 'Önsöz', group: 'ÖNSÖZ', wordIndex: 0, page: 5 },
      { title: 'Önsöz Alt Başlık', group: 'ÖNSÖZ', wordIndex: 10, page: 7 },
      { title: 'Giriş', group: 'GİRİŞ', wordIndex: 30, page: 12 },
      { title: 'Bölüm 1', group: 'BÖLÜM 1', wordIndex: 70, page: 24 }
    ]
  };
  const navAtOnsoz = getPrevCurrentNextChapter(5, navBook);
  assertEq(C5, 'nav-onsoz-cur', navAtOnsoz.current.title, 'Önsöz');
  assertEq(C5, 'nav-onsoz-skip-to-giris', navAtOnsoz.next.title, 'Giriş');
  const navAtB1 = getPrevCurrentNextChapter(70, navBook);
  assertEq(C5, 'nav-b1-cur', navAtB1.current.title, 'Bölüm 1');
  assertEq(C5, 'nav-b1-prev', navAtB1.prev.title, 'Giriş');

  // Adaptive PDF Space Threshold & Structured Line Reconstruction (10 cases)
  const bimodalRatios = [
    0.05, 0.06, 0.07, 0.08, 0.09, 0.06, 0.07, 0.08,
    0.34, 0.36, 0.38, 0.35, 0.37, 0.39, 0.35, 0.36
  ];
  const learnedThreshold = computeAdaptiveSpaceThreshold(bimodalRatios);
  assertTrue(C5, 'adaptive-thresh-range', learnedThreshold >= 0.18 && learnedThreshold <= 0.28);

  // Simulate PDF items with kerning split ("si" + gap 0.8 + "vil", real space 4.5, "toplum")
  const simItems = [
    { str: 'si', transform: [12, 0, 0, 12, 50, 700], width: 9 },
    { str: 'vil', transform: [12, 0, 0, 12, 59.8, 700], width: 12 },
    { str: 'to', transform: [12, 0, 0, 12, 76.3, 700], width: 10 },
    { str: 'plum', transform: [12, 0, 0, 12, 87.1, 700], width: 22 }
  ];
  const simPage = extractStructuredLinesFromPage({ items: simItems });
  assertEq(C5, 'pdf-geom-repair', simPage.lines[0].text, 'sivil toplum');

  // Active reading timer pause/resume/reset (8 cases)
  let mockNow = 1000;
  const timer = createActiveReadingTimer(() => mockNow);
  assertEq(C5, 'timer-init', timer.getElapsedMs(), 0);
  timer.start();
  mockNow += 5000;
  assertEq(C5, 'timer-running', timer.getElapsedMs(), 5000);
  timer.pause();
  mockNow += 60000; // paused for 60s — must NOT count!
  assertEq(C5, 'timer-paused-ignored', timer.getElapsedMs(), 5000);
  timer.start();
  mockNow += 3000;
  assertEq(C5, 'timer-resumed', timer.getElapsedMs(), 8000);
  timer.reset();
  assertEq(C5, 'timer-reset', timer.getElapsedMs(), 0);

  // Page number & share text consistency
  const pg = getCurrentPageNumber(25, { pageCount: 40, pageBreakIndices: [{ wordIndex: 0, pageNumber: 5 }, { wordIndex: 20, pageNumber: 12 }] });
  assertEq(C5, 'page-break-lookup', pg.current, 12);
  const share = buildShareText('Deneme', 500, 90);
  assertTrue(C5, 'share-text-url', share.includes('https://odak.app/davet') && share.includes('500 WPM'));

  /* =====================================================================
     6. FB_1 REGRESSION SUITE (Sample Migration, Quotes, EN Guard, ORP, TOC)
     ===================================================================== */
  const C6 = '6. FB_1 Regression Suite';

  // 6A. Sample books & sanitizeSavedBook migration
  const sampleModern = INITIAL_SAMPLE_TEXTS.find(s => s.id === 'sample-modern-bilim');
  const sampleSiir = INITIAL_SAMPLE_TEXTS.find(s => s.id === 'sample-siir-ritim');
  assertTrue(C6, 'sample-modern-exists', Boolean(sampleModern));
  assertTrue(C6, 'sample-siir-exists', Boolean(sampleSiir));

  const modernWords = tokenizeText(sampleModern.content);
  const siirWords = tokenizeText(sampleSiir.content);
  assertEq(C6, 'sample-modern-totalWords', sampleModern.totalWords, 68);
  assertEq(C6, 'sample-modern-wordCount-match', modernWords.length, sampleModern.totalWords);
  assertEq(C6, 'sample-siir-totalWords', sampleSiir.totalWords, 35);
  assertEq(C6, 'sample-siir-wordCount-match', siirWords.length, sampleSiir.totalWords);

  const expectedModernIndices = [0, 17, 42];
  assertEq(C6, 'sample-modern-chap-count', sampleModern.chapters.length, 3);
  sampleModern.chapters.forEach((ch, idx) => {
    assertEq(C6, `sample-modern-chap-idx-${idx}`, ch.wordIndex, expectedModernIndices[idx]);
    if (ch.wordIndex > 0) {
      const prevW = modernWords[ch.wordIndex - 1];
      const endsSentence = /[.!?…][”"’')]*$/.test(prevW) && !isDecimalOrAbbreviation(prevW);
      assertTrue(C6, `sample-modern-chap-sentence-boundary-${idx}`, endsSentence);
    }
  });
  sampleModern.pageBreakIndices.forEach((pb, idx) => {
    assertEq(C6, `sample-modern-pagebreak-idx-${idx}`, pb.wordIndex, expectedModernIndices[idx]);
  });

  // Stale cached sample-modern-bilim migration with wrong indices (20, 48) and out-of-range progressIndex
  const staleCachedHigh = sanitizeSavedBook({
    id: 'sample-modern-bilim',
    title: 'Bilim ve Modern Düşünce Rehberi',
    content: 'eski icerik',
    totalWords: 99,
    progressIndex: 120,
    pageCount: 10,
    pageBreakIndices: [{ wordIndex: 0, pageNumber: 1 }, { wordIndex: 20, pageNumber: 2 }, { wordIndex: 48, pageNumber: 3 }],
    chapters: [
      { title: 'Önsöz', group: '', wordIndex: 0, page: 5 },
      { title: 'Eski 1', group: 'GİRİŞ', wordIndex: 20, page: 12 },
      { title: 'Eski 2', group: 'BÖLÜM 1', wordIndex: 48, page: 24 }
    ]
  });
  assertEq(C6, 'migrate-modern-totalWords', staleCachedHigh.totalWords, 68);
  assertEq(C6, 'migrate-modern-chap0', staleCachedHigh.chapters[0].wordIndex, 0);
  assertEq(C6, 'migrate-modern-chap1', staleCachedHigh.chapters[1].wordIndex, 17);
  assertEq(C6, 'migrate-modern-chap2', staleCachedHigh.chapters[2].wordIndex, 42);
  assertEq(C6, 'migrate-modern-progress-clamped-high', staleCachedHigh.progressIndex, 67);

  const staleCachedValid = sanitizeSavedBook({
    id: 'sample-modern-bilim',
    progressIndex: 25,
    chapters: [{ title: 'Stale', wordIndex: 20 }, { title: 'Stale2', wordIndex: 48 }]
  });
  assertEq(C6, 'migrate-modern-progress-preserved', staleCachedValid.progressIndex, 25);

  const staleCachedNeg = sanitizeSavedBook({
    id: 'sample-modern-bilim',
    progressIndex: -10,
    chapters: []
  });
  assertEq(C6, 'migrate-modern-progress-clamped-low', staleCachedNeg.progressIndex, 0);

  // 6B. Straight quotes, colon+quote separation & computeQuoteFlags leak prevention
  assertEq(C6, 'straight-quote-open-word', repairBrokenTokens('anlatan"Kemalizm'), 'anlatan "Kemalizm');
  assertEq(C6, 'straight-quote-colon', repairBrokenTokens('etmiştir:"Kemalist'), 'etmiştir: "Kemalist');
  assertEq(C6, 'straight-quote-apos', repairBrokenTokens("Devrimi'nden\"Kemalist"), 'Devrimi\'nden "Kemalist');
  assertEq(C6, 'straight-quote-close-word', repairBrokenTokens('devrim"diye'), 'devrim" diye');
  assertEq(C6, 'straight-quote-close-comma', repairBrokenTokens('rekir,"diyerek'), 'rekir," diyerek');

  const gluedQuotePara =
    'Yazar şöyle etmiştir:"Kemalist devrim"diye özetledi. ' +
    'Sonrasında bu cümle alıntı dışında normal şekilde uzun uzun devam eder ve asla altmış beş kelime boyunca alıntı sızıntısı yapmaz.';
  const gluedQuoteWords = tokenizeText(gluedQuotePara);
  const gluedQuoteFlags = computeQuoteFlags(gluedQuoteWords);
  const idxKemalist = gluedQuoteWords.indexOf('"Kemalist');
  const idxDevrim = gluedQuoteWords.indexOf('devrim"');
  const idxDiye = gluedQuoteWords.indexOf('diye');
  assertTrue(C6, 'quote-flags-token-split-ok', idxKemalist >= 0 && idxDevrim === idxKemalist + 1 && idxDiye === idxDevrim + 1);
  assertEq(C6, 'quote-flags-open-true', gluedQuoteFlags[idxKemalist], true);
  assertEq(C6, 'quote-flags-close-true', gluedQuoteFlags[idxDevrim], true);
  assertEq(C6, 'quote-flags-after-close-false', gluedQuoteFlags[idxDiye], false);
  assertTrue(C6, 'quote-flags-no-leak-tail', gluedQuoteFlags.slice(idxDiye).every(f => f === false));

  // Direct mid-token closing quote test for computeQuoteFlags
  const midTokenFlags = computeQuoteFlags(['“Merhaba', 'dünya”diye', 'konuştu', 'sonra']);
  assertEq(C6, 'quote-flags-mid-open', midTokenFlags[0], true);
  assertEq(C6, 'quote-flags-mid-close', midTokenFlags[1], true);
  assertEq(C6, 'quote-flags-mid-after-1', midTokenFlags[2], false);
  assertEq(C6, 'quote-flags-mid-after-2', midTokenFlags[3], false);

  // 6C. Sentence period split vs URL/decimal/abbreviation preservation
  assertEq(C6, 'period-split-en', repairBrokenTokens('blue.Ad'), 'blue. Ad');
  assertEq(C6, 'period-split-tr', repairBrokenTokens('bitti.Yeni'), 'bitti. Yeni');
  assertEq(C6, 'period-keep-url', repairBrokenTokens('www.press.chicago.edu'), 'www.press.chicago.edu');
  assertEq(C6, 'period-keep-decimal', repairBrokenTokens('3.14'), '3.14');
  assertEq(C6, 'period-keep-tc', repairBrokenTokens('T.C.'), 'T.C.');
  assertEq(C6, 'period-keep-phd', repairBrokenTokens('Ph.D.'), 'Ph.D.');

  // 6D. English document protection without breaking Turkish healing
  const enSample = 'To put it so much to the point, we can read the book in the morning and see how it works.';
  const trSample = 'Bilimsel düşüncenin günlük hayata uygulanması bu sürecin en önemli yapı taşlarıdır.';
  assertEq(C6, 'isEnglishDoc-en-true', isEnglishDocument(enSample), true);
  assertEq(C6, 'isEnglishDoc-tr-false', isEnglishDocument(trSample), false);
  assertEq(C6, 'en-protect-sentence-auto', repairBrokenTokens('To put it so much to the point'), 'To put it so much to the point');
  assertEq(C6, 'en-protect-sentence-opt', repairBrokenTokens('To put it so much to the point', { isEnglish: true }), 'To put it so much to the point');
  assertEq(C6, 'en-protect-so-much', repairBrokenTokens('so much'), 'so much');
  assertEq(C6, 'en-protect-to-the', repairBrokenTokens('to the'), 'to the');
  assertEq(C6, 'en-protect-single-A-I', repairBrokenTokens('A good book. I read a page.', { isEnglish: true }), 'A good book. I read a page.');
  // Turkish healing remains intact
  assertEq(C6, 'tr-heal-still-works-sivil', repairBrokenTokens('si vil toplum'), 'sivil toplum');
  assertEq(C6, 'tr-heal-still-works-toplum', repairBrokenTokens('to plum'), 'toplum');

  // 6E. Detached 2-letter suffix, apostrophe-after space, spaced ellipses, space-before-punct, birleş tirici, Atarü rk'ün, OCR ÇA<".İDAŞ
  assertEq(C6, 'tr-detached-2let-suffix', repairBrokenTokens('Proje si'), 'Projesi');
  assertEq(C6, 'tr-apos-after-space-ascii', repairBrokenTokens("Atatürk' ün"), "Atatürk'ün");
  assertEq(C6, 'tr-apos-after-space-curly', repairBrokenTokens('Atatürk’ ün'), 'Atatürk’ün');
  assertEq(C6, 'tr-spaced-ellipsis', repairBrokenTokens('devam etti . . .'), 'devam etti...');
  assertEq(C6, 'tr-space-before-comma', repairBrokenTokens('özellikleri ,'), 'özellikleri,');
  assertEq(C6, 'tr-space-before-dot', repairBrokenTokens('6 .'), '6.');
  assertEq(C6, 'tr-birles-tirici', repairBrokenTokens('birleş tirici'), 'birleştirici');
  assertEq(C6, 'tr-ataru-rkun', repairBrokenTokens("Atarü rk'ün"), "Atarürk'ün");
  assertEq(C6, 'tr-ocr-cagdas-norm', normalizeTurkishChars('ÇA<".İDAŞ'), 'ÇAĞDAŞ');
  assertEq(C6, 'tr-ocr-cagdas-repair', repairBrokenTokens('ÇA<".İDAŞ TÜRKİYE'), 'ÇAĞDAŞ TÜRKİYE');

  // 6F. isDecimalOrAbbreviation updates
  assertEq(C6, 'abbr-ordinal-20', isDecimalOrAbbreviation('20.'), true);
  assertEq(C6, 'abbr-year-1923-false', isDecimalOrAbbreviation('1923.'), false);
  assertEq(C6, 'abbr-year-2024-false', isDecimalOrAbbreviation('2024.'), false);
  assertEq(C6, 'abbr-age-true', isDecimalOrAbbreviation('a.g.e.'), true);
  assertEq(C6, 'abbr-krs-true', isDecimalOrAbbreviation('krş.'), true);
  assertEq(C6, 'abbr-tbmm-true', isDecimalOrAbbreviation('T.B.M.M.'), true);

  // 6G. calculateOrp internal punctuation guard
  const orpInternalCases = ['"a-b"', 'etmiştir:"Kemalist', '1911-1922', 'a/b', 'foo:bar', 'söz—eylem', '“1911-1922”,'];
  orpInternalCases.forEach((w, idx) => {
    const r = calculateOrp(w);
    assertTrue(C6, `orp-internal-alnum-${idx}: ${w}`, /^[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]$/.test(r.center));
    assertEq(C6, `orp-internal-reconstruct-${idx}: ${w}`, r.left + r.center + r.right, w);
  });

  // 6H. getPrevCurrentNextChapter unsorted chapters & wordIndex < chaps[0].wordIndex + OOB delay guard
  const unsortedChapters = [
    { title: 'Bölüm 2', group: '', wordIndex: 60, page: 30 },
    { title: 'Giriş', group: '', wordIndex: 15, page: 10 },
    { title: 'Bölüm 1', group: '', wordIndex: 35, page: 20 }
  ];
  const unsortedBook = { totalWords: 100, chapters: unsortedChapters };
  const navBeforeFirst = getPrevCurrentNextChapter(5, unsortedBook);
  assertEq(C6, 'nav-before-first-prev', navBeforeFirst.prev, null);
  assertEq(C6, 'nav-before-first-cur', navBeforeFirst.current, null);
  assertEq(C6, 'nav-before-first-next', navBeforeFirst.next.title, 'Giriş');

  const navUnsortedMid = getPrevCurrentNextChapter(20, unsortedBook);
  assertEq(C6, 'nav-unsorted-cur', navUnsortedMid.current.title, 'Giriş');
  assertEq(C6, 'nav-unsorted-next', navUnsortedMid.next.title, 'Bölüm 1');
  // Original array order must remain unmutated
  assertEq(C6, 'nav-unsorted-nonmutating', unsortedChapters[0].title, 'Bölüm 2');

  const delayWithOobChap = computeWordDelayMs({
    word: 'bitti.',
    index: 49,
    totalWords: 50,
    wpm: 500,
    playBurstWordCount: 25,
    chapters: [{ title: 'BadOOB', wordIndex: 999 }],
    settings: { rampUp: true, dynamicLength: true, punctuationPause: true }
  });
  assertTrue(C6, 'delay-oob-chap-preserves-book-end-decel', delayWithOobChap >= 820);

  // 6I. PDF TOC INDEX back-matter protection (prose "index" on page 15 must NOT hijack INDEX ... 600)
  const indexBackMatterPages = [
    {
      pdfPageNum: 2,
      lines: [
        { text: 'İÇİNDEKİLER', y: 740, fontSize: 16 },
        { text: 'Önsöz .......................... 5', y: 700, fontSize: 11 },
        { text: 'Giriş .......................... 12', y: 680, fontSize: 11 },
        { text: 'Bölüm 1: Yöntem ................ 20', y: 660, fontSize: 11 },
        { text: 'INDEX .......................... 600', y: 640, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 5,
      lines: [
        { text: 'Önsöz', y: 720, fontSize: 14 },
        { text: 'Bu kitabın önsözü burada yer alır ve temel bilgileri sunar.', y: 690, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 12,
      lines: [
        { text: 'Giriş', y: 720, fontSize: 14 },
        { text: 'Giriş bölümünde temel kavramlar açıklanır ve okuyucu hazırlanır.', y: 690, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 15,
      lines: [
        { text: 'Bu sayfada index kavramı anlatılır ve dizin örnekleri verilir.', y: 700, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 20,
      lines: [
        { text: 'Bölüm 1: Yöntem', y: 720, fontSize: 14 },
        { text: 'Yöntem bölümünde analiz basamakları ayrıntılı olarak anlatılmaktadır.', y: 690, fontSize: 11 }
      ]
    }
  ];
  const indexDoc = assemblePdfDocumentFromRawPages(indexBackMatterPages, [], { totalPages: 610 });
  const indexChap = indexDoc.chapters.find(c => trLower(c.title) === 'index');
  assertEq(C6, 'index-backmatter-not-hijacked-to-p15', indexChap, undefined);
  const girisChap = indexDoc.chapters.find(c => c.title === 'Giriş');
  assertTrue(C6, 'index-backmatter-giris-exists', Boolean(girisChap));
  const navAtGiris = getPrevCurrentNextChapter(girisChap.wordIndex, {
    totalWords: indexDoc.words.length,
    chapters: indexDoc.chapters
  });
  assertTrue(C6, 'index-backmatter-next-not-hidden', Boolean(navAtGiris.next) && navAtGiris.next.title === 'Bölüm 1: Yöntem');

  // Same check when page 600 actually exists: INDEX resolves to page 600 (after Bölüm 1), NEVER page 15
  const indexWithP600 = assemblePdfDocumentFromRawPages(
    [
      ...indexBackMatterPages,
      {
        pdfPageNum: 600,
        lines: [
          { text: 'INDEX', y: 720, fontSize: 14 },
          { text: 'Akademik kavram dizini burada listelenmektedir.', y: 690, fontSize: 11 }
        ]
      }
    ],
    [],
    { totalPages: 610 }
  );
  const resolvedIndexP600 = indexWithP600.chapters.find(c => c.title === 'INDEX');
  const resolvedB1P600 = indexWithP600.chapters.find(c => c.title === 'Bölüm 1: Yöntem');
  assertTrue(C6, 'index-p600-exists', Boolean(resolvedIndexP600) && Boolean(resolvedB1P600));
  assertTrue(C6, 'index-p600-after-bolum1', resolvedIndexP600.wordIndex > resolvedB1P600.wordIndex);

  // 6J. ALL-CAPS group prefix + Title-Case split on a TOC line (with OCR ÇA<".İDAŞ)
  const splitPrefixPages = [
    {
      pdfPageNum: 2,
      lines: [
        { text: 'İÇİNDEKİLER', y: 740, fontSize: 16 },
        { text: 'PROJE 1', y: 710, fontSize: 12 },
        { text: 'ÇA<".İDAŞ TÜRKİYE PROJESİ Bir Ömür Boyu Planlanan Devrim ........ 25', y: 690, fontSize: 11 },
        { text: 'İkinci Adım ..................................................... 40', y: 670, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 25,
      lines: [
        { text: 'Bir Ömür Boyu Planlanan Devrim', y: 720, fontSize: 14 },
        { text: 'Çağdaş Türkiye projesi uzun soluklu bir vizyonun sonucudur.', y: 690, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 40,
      lines: [
        { text: 'İkinci Adım', y: 720, fontSize: 14 },
        { text: 'İkinci aşamada kurumsal dönüşüm hız kazanmıştır.', y: 690, fontSize: 11 }
      ]
    }
  ];
  const splitPrefixDoc = assemblePdfDocumentFromRawPages(splitPrefixPages, [], { totalPages: 80 });
  const splitChap = splitPrefixDoc.chapters.find(c => c.title === 'Bir Ömür Boyu Planlanan Devrim');
  assertTrue(C6, 'toc-allcaps-prefix-split-title', Boolean(splitChap));
  assertEq(C6, 'toc-allcaps-prefix-split-group', splitChap ? splitChap.group : '', 'PROJE 1 · ÇAĞDAŞ TÜRKİYE PROJESİ');

  // 6K. Real-PDF OCR split repairs, valid-pair preservation ("bir su"), PRO JE TOC guard, page-locked Pass 2
  assertEq(C6, 'ocr-ned-en', repairBrokenTokens('Ned en AKL-I KEMAL?'), 'Neden AKL-I KEMAL?');
  assertEq(C6, 'ocr-n-den', repairBrokenTokens('Bu n den böyle oldu?'), 'Bu neden böyle oldu?');
  assertEq(C6, 'ocr-gorm-ek', repairBrokenTokens('Yalnız ufku görm ek yetm ez.'), 'Yalnız ufku görmek yetmez.');
  assertEq(C6, 'ocr-deg-il', repairBrokenTokens('O rapor Atatürk’ün Değ il.'), 'O rapor Atatürk’ün Değil.');
  assertEq(C6, 'ocr-pro-je', repairBrokenTokens('PRO JE 1'), 'PROJE 1');
  assertEq(C6, 'ocr-kem-alizm', repairBrokenTokens('Kem alizm ve Kem alist devrim'), 'Kemalizm ve Kemalist devrim');
  assertEq(C6, 'ocr-tep-ki', repairBrokenTokens('Mondros’a Tep ki'), 'Mondros’a Tepki');
  assertEq(C6, 'ocr-am-aci', repairBrokenTokens('Örnek Çiftliklerin Am acı ve am acına'), 'Örnek Çiftliklerin Amacı ve amacına');
  assertEq(C6, 'ocr-on-ce', repairBrokenTokens('Kurtuluş Savaşı’ndan Ön ce'), 'Kurtuluş Savaşı’ndan Önce');
  // Valid standalone word pairs MUST NEVER be merged!
  assertEq(C6, 'no-merge-bir-su', repairBrokenTokens('Bana bir su verir misin?'), 'Bana bir su verir misin?');
  assertEq(C6, 'no-merge-bu-gun', repairBrokenTokens('Bu gün çok güzel geçti.'), 'Bu gün çok güzel geçti.');
  assertEq(C6, 'no-merge-bir-de', repairBrokenTokens('Bir de bunu deneyelim.'), 'Bir de bunu deneyelim.');
  assertEq(C6, 'no-merge-film', repairBrokenTokens('Güzel bir film izledik.'), 'Güzel bir film izledik.');
  assertEq(C6, 'no-merge-en-guzel', repairBrokenTokens('Bu en güzel kitap.'), 'Bu en güzel kitap.');

  // Dotted TOC page with "PRO JE 1" must NOT create a fake page-1 chapter, and Önsöz summary must NOT hijack p.192 chapter
  const pageLockPages = [
    {
      pdfPageNum: 4,
      lines: [
        { text: 'Sinan Meydan', y: 740, fontSize: 9 },
        { text: '1975 yılında Artvin\'de doğdu. İlk ve orta öğrenimini Şavşat\'ta tamamladı.', y: 720, fontSize: 9 },
        { text: 'Yayımlanmış eserleri şunlardır:', y: 700, fontSize: 9 },
        { text: '1. Atatürk ve Kayıp Kıta Mu, İstanbul, 2005.', y: 680, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 9,
      lines: [
        { text: 'İçindekiler', y: 740, fontSize: 12 },
        { text: 'Ön söz ............................................ 13', y: 720, fontSize: 10 },
        { text: 'GİRİŞ', y: 700, fontSize: 10 },
        { text: 'Atatürk’ün Çılgınlığı ............................. 53', y: 680, fontSize: 10 },
        { text: 'PRO JE 1', y: 660, fontSize: 10 },
        { text: 'ÇAĞDAŞ TÜRKİYE PROJESİ', y: 640, fontSize: 10 },
        { text: 'Bir Ömür Boyu Planlanan Devrim .................... 103', y: 620, fontSize: 10 },
        { text: 'PRO JE 2', y: 600, fontSize: 10 },
        { text: 'TÜRK ULUS DEVLET PROJESİ', y: 580, fontSize: 10 },
        { text: 'Türk Ulus Devlet Projesi’nden Büyük Ortadoğu Projesi’ne .... 192', y: 560, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 13,
      lines: [
        { text: 'Ön söz', y: 740, fontSize: 12 },
        { text: 'Bu kitabın önsözünde projeler kısaca tanıtılmaktadır.', y: 710, fontSize: 10 },
        { text: '13', y: 50, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 24,
      lines: [
        { text: 'Kitapta yer alan projeler şunlardır:', y: 720, fontSize: 10 },
        { text: '1. ÇAĞDAŞ TÜRKİYE PROJESİ', y: 700, fontSize: 10 },
        { text: 'Türk Ulus Devlet Projesi’nden Büyük Ortadoğu Projesi’ne', y: 680, fontSize: 10 },
        { text: 'Önsöz burada devam etmektedir.', y: 660, fontSize: 10 },
        { text: '24', y: 50, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 53,
      lines: [
        { text: 'Atatürk’ün Çılgınlığı', y: 740, fontSize: 12 },
        { text: 'Yalnız ufku görmek yetmez, ufkun ötesini de görmek gerekir.', y: 710, fontSize: 10 },
        { text: '53', y: 50, fontSize: 9 }
      ]
    }
  ];
  const pageLockDoc = assemblePdfDocumentFromRawPages(pageLockPages, [], { totalPages: 378 });
  assertEq(C6, 'page-lock-no-fake-proje-chap', pageLockDoc.chapters.some(c => /^pro\s*je$/i.test(c.title)), false);
  assertEq(C6, 'page-lock-bio-page-filtered', pageLockDoc.finalText.includes('Yayımlanmış eserleri'), false);
  assertEq(C6, 'page-lock-p192-not-hijacked-in-onsoz', pageLockDoc.chapters.some(c => c.page === 192), false);
  assertTrue(C6, 'page-lock-onsoz-first', pageLockDoc.chapters.length >= 2 && pageLockDoc.chapters[0].title === 'Ön söz');

  // 6L. Running header removal, divider cleanup (no Projei/PRO/JE), glued footnotes, colon-capital split, splitPreTokenizedWords
  const runningHeaderPages = [
    {
      pdfPageNum: 2,
      lines: [
        { text: 'İÇİNDEKİLER', y: 740, fontSize: 16 },
        { text: 'Önsöz ........................................ 4', y: 710, fontSize: 11 },
        { text: 'Birinci Kısım ................................. 7', y: 690, fontSize: 11 }
      ]
    },
    {
      pdfPageNum: 4,
      lines: [
        { text: 'Önsöz', y: 740, fontSize: 13 },
        { text: 'Burada önsözün birinci paragrafı başlamaktadır ve devam eder.', y: 700, fontSize: 11 },
        { text: '4', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 5,
      lines: [
        { text: 'AKL-I KEMAL / SİNAN MEYDAN', y: 760, fontSize: 9 },
        { text: 'Sayfa beş gövde metni normal şekilde ilerlemektedir.', y: 700, fontSize: 11 },
        { text: '5', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 6,
      lines: [
        { text: 'AKL-I KEMAL / SİNAN MEYDAN', y: 760, fontSize: 9 },
        { text: 'Sayfa altı gövde metni burada akmaya devam etmektedir.', y: 700, fontSize: 11 },
        { text: '6', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 7,
      lines: [
        { text: 'AKL-I KEMAL / SİNAN MEYDAN', y: 760, fontSize: 9 },
        { text: 'Birinci Kısım', y: 730, fontSize: 13 },
        { text: 'Birinci kısım cümlesi buradan temizce başlamaktadır.', y: 690, fontSize: 11 },
        { text: '7', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 8,
      lines: [
        { text: 'AKL-I KEMAL / SİNAN MEYDAN', y: 760, fontSize: 9 },
        { text: 'Sayfa sekiz gövde metni düzenli bir şekilde sürer.', y: 700, fontSize: 11 },
        { text: '8', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 9,
      lines: [
        { text: 'AKL-I KEMAL / SİNAN MEYDAN', y: 760, fontSize: 9 },
        { text: 'Sayfa dokuz gövde metni çalışmayı güzelce tamamlar.', y: 700, fontSize: 11 },
        { text: '9', y: 40, fontSize: 9 }
      ]
    }
  ];
  const runningDoc = assemblePdfDocumentFromRawPages(runningHeaderPages, [], { totalPages: 12 });
  assertEq(C6, 'running-header-removed', runningDoc.finalText.includes('SİNAN MEYDAN'), false);
  assertTrue(C6, 'running-header-body-kept', runningDoc.finalText.includes('Sayfa dokuz gövde metni'));
  const rhChap1 = runningDoc.chapters.find(c => c.title === 'Birinci Kısım');
  assertTrue(C6, 'running-header-toc-heading-preserved', Boolean(rhChap1) && runningDoc.words[rhChap1.wordIndex] === 'Birinci');

  // Divider page: PRO JE / 1 / ÇAĞDAŞ TÜRKİYE PROJESİ + body -> no Projei, no PRO/JE, group starts at body's first word
  const dividerPages = [
    {
      pdfPageNum: 2,
      lines: [
        { text: 'İÇİNDEKİLER', y: 740, fontSize: 16 },
        { text: 'Ön söz ............................................ 4', y: 710, fontSize: 10 },
        { text: 'PRO JE 1', y: 690, fontSize: 10 },
        { text: 'ÇAĞDAŞ TÜRKİYE PROJESİ', y: 675, fontSize: 10 },
        { text: 'Bir Ömür Boyu Planlanan Devrim .................... 7', y: 660, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 4,
      lines: [
        { text: 'Ön söz', y: 740, fontSize: 12 },
        { text: 'Önsöz metni temiz bir cümle ile sona erer.', y: 700, fontSize: 10 },
        { text: '4', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 5,
      lines: [
        { text: 'Projei', y: 400, fontSize: 32 },
        { text: 'ÇAĞDAŞ TÜRKİYE PROJESİ', y: 340, fontSize: 15 }
      ]
    },
    {
      pdfPageNum: 6,
      lines: [
        { text: 'Çağdaşlaşma süreci köklü bir devrim atılımıyla başlamıştır.', y: 700, fontSize: 10 },
        { text: '6', y: 40, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 7,
      lines: [
        { text: 'Bir Ömür Boyu Planlanan Devrim', y: 730, fontSize: 12 },
        { text: 'Atatürk Türkiye Cumhuriyetini bir gecede kurmamıştır.', y: 700, fontSize: 10 },
        { text: '7', y: 40, fontSize: 9 }
      ]
    }
  ];
  const divDoc = assemblePdfDocumentFromRawPages(dividerPages, [], { totalPages: 10 });
  assertEq(C6, 'divider-no-projei-token', divDoc.words.some(w => /^projei$/i.test(w)), false);
  assertEq(C6, 'divider-no-pro-or-je-token', divDoc.words.some(w => /^(?:pro|je)$/i.test(w)), false);
  const divGroupChap = divDoc.chapters.find(c => c.title === 'PROJE 1 · ÇAĞDAŞ TÜRKİYE PROJESİ');
  assertTrue(C6, 'divider-group-starts-at-body-first-word', Boolean(divGroupChap) && divDoc.words[divGroupChap.wordIndex] === 'Çağdaşlaşma');

  // Glued footnote filtering (same fontSize in lower half)
  assertEq(C6, 'footnote-glued-22let-filtered', isFootnoteStartLine({ text: '218 Selçukludönemindehiçbirzamanlaiklikdiyebirkavramyoktur.', fontSize: 10 }, 10, true), true);
  assertEq(C6, 'footnote-age-filtered', isFootnoteStartLine({ text: '102 age.,s.64.', fontSize: 10 }, 10, true), true);
  assertEq(C6, 'footnote-normal-body-kept', isFootnoteStartLine({ text: '218 öğrenci okuldan başarıyla mezun olmuştur.', fontSize: 10 }, 10, true), false);

  // 6M. Footnotes leave the text, but a citation, a note number or a quote does not take the rest of the page with it.
  // One line is [text, fontSize = 11, gapAbove = 14].
  const bodyLines = n => Array.from({ length: n }, (_, k) => [`Kasabanın ${k + 1}. sokağında dükkânlar sabah erkenden açılır ve akşama kadar kapanmazdı.`]);
  const readPages = (...pages) => {
    const rawPages = [bodyLines(30), bodyLines(30), ...pages].map((items, pageIdx) => {
      let y = 760;
      const lines = items.map(([text, fontSize = 11, gapAbove = 14], k) => {
        y -= k ? gapAbove : 0;
        return { text, y, minX: 60, maxX: 420, fontSize, gapAbove: k ? gapAbove : 0 };
      });
      return { pdfPageNum: 10 + pageIdx, lines, medianFontSize: 11, minY: y, maxY: 760, bodyLeftX: 60, bodyWidth: 400 };
    });
    return assemblePdfDocumentFromRawPages(rawPages, [], { totalPages: 60 }).finalText;
  };
  const lastLine = ['Kervan ertesi gün yola çıktı.'];
  const quote = [['“Şehrin balıkhanesinde balık o kadar bol ve ucuzdur ki bazen yüz tanesini', 9.5, 20], ['bir akçeye almak bile mümkün olur” (s. 48)', 9.5, 11]];
  const smallPage = n => Array.from({ length: n }, (_, k) => [`${k % 4 ? '' : `${k + 1} `}Bayezid sancağının mutasarrıfı bu belgeyi divana arz etmiştir`, 9.9]);

  [
    ['citation-at-line-start', [...bodyLines(20), ['[16] numaralı çalışma da aynı sonuca varır.'], ...bodyLines(12), lastLine]],
    ['two-citations-at-line-start', [...bodyLines(14), ['[5] ile ölçülen değerler birbirine yakındır.'], ...bodyLines(8), ['[6], [7] ve sonraki çalışmalar bunu doğrular.'], ...bodyLines(8), lastLine], ['sonraki çalışmalar']],
    ['note-number-on-its-own-line', [...bodyLines(20), ['4', 7, 10], ['Pazar o yıl kurulmadı.', 11, 4], ...bodyLines(12), lastLine]],
    ['quote-in-the-middle', [...bodyLines(20), ...quote, ...bodyLines(12), lastLine], ['bir akçeye almak']],
    ['quote-at-the-bottom', [lastLine, ...bodyLines(28), ...quote], ['bazen yüz tanesini', 'bir akçeye almak']],
    ['century-in-a-quote', [lastLine, ...bodyLines(28), ['“Kasabanın nüfusu hızla artmış ve çarşı büyümüştür.', 9.5, 20], ['20. yüzyılın ikinci yarısında köyden göç alır.', 9.5, 11], ['100 akçe vergi verilir.”', 9.5, 11]], ['yüzyılın ikinci yarısında', '100 akçe vergi']],
    ['note-number-in-a-quote', [...bodyLines(10), quote[0], ['12', 6, 7], quote[1], ...bodyLines(20), lastLine], ['bazen yüz tanesini', 'bir akçeye almak']],
    ['bullets', [...bodyLines(18), ['* Birinci madde pazarın gününü anlatır.', 11, 20], ['* İkinci madde dükkânların saatini anlatır.'], ...bodyLines(10), lastLine], ['İkinci madde']],
    ['number-of-pages', [...bodyLines(20), ['250 sayfalık kitap 1928 yılında yayımlandı.'], ...bodyLines(10), lastLine], ['250 sayfalık']],
    ['date', [...bodyLines(20), ['19 Mayıs 1919 tarihli gazete yayınları bunu yazar.'], ...bodyLines(10), lastLine], ['19 Mayıs']],
    ['section-number', [...bodyLines(20), ['6.3 Yayın Dünyası'], ...bodyLines(10), lastLine], ['Yayın Dünyası']],
    ['page-in-small-type', [...smallPage(40), ['Belge burada sona erer.', 9.9], [...lastLine, 9.9]], ['Belge burada sona erer.']],
    ['page-in-small-type-below-a-heading', [['Ek 1'], ...smallPage(40), [...lastLine, 9.9]]],
    ['text-below-a-list-of-notes', [...bodyLines(10), ['[1] Halil İnalcık, Devlet-i Aliyye, 2009.', 9, 20], ['[2] İlber Ortaylı, Türklerin Tarihi, 2015.', 9, 11], ...bodyLines(12), lastLine]]
  ].forEach(([name, page, kept = []]) => {
    const text = readPages(page);
    [...lastLine, ...kept].forEach(part => assertTrue(C6, `footnote-text-kept-${name}`, text.includes(part)));
  });

  const note = 'Halil İnalcık, Devlet-i Aliyye, İstanbul 2009, s. 45.';
  [
    ['number-above-the-line', [...bodyLines(30), ['3', 6, 26], [note, 9, 4], ['4', 6, 10], [note, 9, 4]]],
    ['number-on-the-line', [...bodyLines(30), [`3 ${note}`, 9, 26]]],
    ['number-with-a-dot', [...bodyLines(30), [`3. ${note}`, 9, 26]]],
    ['abbreviation', [...bodyLines(30), ['3 a.g.e., s. 64 (Halil İnalcık).', 9, 26]]],
    ['page-number-below', [...bodyLines(30), [`3 ${note}`, 9, 26], ['118', 11, 20]]],
    ['page-number-beside', [...bodyLines(30), ['2', 6, 26], [note, 9, 4], ['3 118', 11, 6], [note, 9, 5], ['4', 6, 10], [note, 9, 4]]],
    ['asterisk', [...bodyLines(30), ['*', 6, 26], [note, 9, 4]]],
    ['operator-asterisk', [...bodyLines(30), ['\u2217', 6, 26], [note, 9, 4]]],
    ['symbol-font-asterisk', [...bodyLines(30), ['\uF02A', 6, 26], [note, 9, 4]]],
    ['below-a-quote', [...bodyLines(22), ...quote, [`7 ${note}`, 9, 24]], ['bir akçeye almak']],
    ['below-short-lines', [['— Geldin mi?'], ['— Geldim.'], ['Oturdu.'], ['— Çay ister misin?'], [`* ${note}`, 9, 400]], ['Oturdu.']],
    ['on-a-page-in-small-type', [...smallPage(40), [`5 ${note}`, 8.7, 20]], ['bu belgeyi divana']],
    ['size-of-the-text', [...bodyLines(30), ['102 age., s. 64.', 11, 26], ['103 Sinan Meydan, Akl-ı Kemal, İnkılap Kitabevi, Halil İnalcık']]],
    ['size-of-the-text-asterisk', [...bodyLines(20), ['Bu sözcük* yörede başka anlamda kullanılır.'], ...bodyLines(8), [`* ${note}`, 11, 26]], ['yörede başka anlamda']],
    ['numbered-list', [...bodyLines(10), [`[1] ${note}`, 11, 20], [`[2] ${note}`]]]
  ].forEach(([name, page, kept = []]) => {
    const text = readPages(page);
    assertEq(C6, `footnote-removed-${name}`, text.includes('Halil İnalcık'), false);
    kept.forEach(part => assertTrue(C6, `footnote-removed-text-kept-${name}`, text.includes(part)));
  });

  const longNote = readPages(
    [...bodyLines(30), ['3 Bu konuda uzun bir açıklama yapmak gerekir, çünkü eldeki', 9, 26]],
    [...bodyLines(30), ['belgeler birbirini tutmaz.', 9, 26]]
  );
  assertEq(C6, 'footnote-removed-continued-on-next-page', longNote.includes('birbirini tutmaz'), false);

  // 6N. Captions: a label is one, a sentence that starts with the same word is not
  const isCaption = (text, fontSize = 11, gapAbove = 14) => isPhotoCaptionText({ text, fontSize, gapAbove }, 11, 60, 400, false);
  [
    'Resim 5', 'Resim 5. Atatürk ve arkadaşları', 'Resim 5 Atatürk Ankara’da', 'Tablo 3.5: Nüfus artışı', 'Tablo I: Gelirler', 'TABLO 4: GELİRLER',
    'Levha XII', 'Fotoğraf: Ali Veli', 'Kaynak: TÜİK, 2019', 'Soldan sağa: Ali, Veli, Ayşe', 'Üstte: Eski köprü', 'Oturanlar: Ali, Veli'
  ].forEach(text => assertTrue(C6, `caption-label-${text}`, isCaption(text)));
  [
    'Tabloya uzun uzun baktı.', 'Tablo 3.5’te görüldüğü gibi nüfus artmıştır.', 'Tablo 3.5. incelendiğinde artış görülür.', 'tablo 3 (s. 12) bunu gösterir.', 'tablolar seti olarak dönem sonu finansal durum tablosu',
    'Resim ve Heykel Müzesi’ne gittik.', 'Belge 1923 tarihlidir.', 'şekilde anlatılmıştır.', 'Ortada kimse yoktu.', 'yandan da yeni devlet yapılanmasına karşı', 'Yazı soldan sağa yazılır.'
  ].forEach(text => assertEq(C6, `caption-sentence-${text}`, isCaption(text), false));
  assertEq(C6, 'caption-sentence-below-heading', isCaption('Ailesiyle birlikte köye döndü.', 11, 60), false);
  assertTrue(C6, 'caption-small-type', isCaption('Ortada Mustafa Kemal Paşa', 9.5));
  assertTrue(C6, 'caption-small-type-below-picture', isCaption('Ankara Garı’nda İsmet Paşa ile birlikte', 9.5, 60));

  // Colon + split uppercase OCR repair
  assertEq(C6, 'colon-split-capital', repairBrokenTokens('Tuğrul Bey’den Atatürk’e Uzanan Çizgi:L aiklik'), 'Tuğrul Bey’den Atatürk’e Uzanan Çizgi: Laiklik');

  // splitPreTokenizedWords exact identity
  const sampleTokens = ['Neden', 'AKL-I', 'KEMAL?', '1911-1922', 'yılları', 'Kemalizm', 've', 'devrim.'];
  const joinedBack = sampleTokens.join(' ');
  const splitBack = splitPreTokenizedWords(joinedBack);
  assertEq(C6, 'splitPreTokenizedWords-len', splitBack.length, sampleTokens.length);
  assertEq(C6, 'splitPreTokenizedWords-exact', JSON.stringify(splitBack), JSON.stringify(sampleTokens));

  // Stray OCR junk line/page removal while preserving 've' and '1923.'
  const strayOcrPages = [
    {
      pdfPageNum: 1,
      lines: [
        { text: 'I', y: 400, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 2,
      lines: [
        { text: '_ 9', y: 450, fontSize: 10 },
        { text: 'M', y: 435, fontSize: 20 },
        { text: '___ 1', y: 420, fontSize: 12 }
      ]
    },
    {
      pdfPageNum: 3,
      lines: [
        { text: 'r ./', y: 740, fontSize: 10 },
        { text: 'Bir askeri strateji dehası olan komutan.', y: 710, fontSize: 10 },
        { text: 've', y: 690, fontSize: 10 },
        { text: '1923.', y: 670, fontSize: 10 }
      ]
    }
  ];
  const strayDoc = assemblePdfDocumentFromRawPages(strayOcrPages, [], { totalPages: 3 });
  assertEq(C6, 'stray-ocr-first-word-body', strayDoc.words[0], 'Bir');
  assertEq(C6, 'stray-ocr-no-r', strayDoc.words.includes('r'), false);
  assertEq(C6, 'stray-ocr-no-I', strayDoc.words.includes('I'), false);
  assertEq(C6, 'stray-ocr-no-M', strayDoc.words.includes('M'), false);
  assertTrue(C6, 'stray-ocr-keeps-ve-and-1923', strayDoc.words.includes('ve') && strayDoc.words.includes('1923.'));

  // Small-font translator/subtitle line must NEVER pop title or skip first body sentence
  const satrancOpeningPages = [
    {
      pdfPageNum: 1,
      medianFontSize: 14.4,
      lines: [
        { text: 'Stefan Zweig', y: 753, fontSize: 18 },
        { text: 'SATRANÇ', y: 678, fontSize: 24 },
        { text: 'Almanca Aslından Çeviren: Ayça Sabuncuoğlu', y: 606, fontSize: 12 },
        { text: 'Başlangıç', y: 567, fontSize: 24 },
        { text: "Geceyarısı New York'tan kalkıp Buenos Aires'e gidecek olan", y: 425, fontSize: 14.4 },
        { text: 'büyük yolcu vapurunda, son saatin alışılmış telaşı yaşanıyordu.', y: 404, fontSize: 14.4 }
      ]
    },
    {
      pdfPageNum: 2,
      medianFontSize: 14.4,
      lines: [
        { text: 'Bu genç dünya şampiyonunu anımsadım o an ve çevreme baktım.', y: 750, fontSize: 14.4 },
        { text: 'Bir yıl kadar önce beklenmedik bir çıkış yapan Czentovic konuşuluyordu.', y: 720, fontSize: 14.4 }
      ]
    }
  ];
  const satrancDoc = assemblePdfDocumentFromRawPages(satrancOpeningPages, [], { totalPages: 59 });
  assertTrue(C6, 'opening-title-kept', satrancDoc.finalText.includes('SATRANÇ'));
  assertTrue(C6, 'opening-first-line-kept', satrancDoc.finalText.includes("Geceyarısı New York'tan kalkıp Buenos Aires'e gidecek olan"));
  assertEq(C6, 'opening-translator-filtered', satrancDoc.finalText.includes('Ayça Sabuncuoğlu'), false);
  assertTrue(C6, 'opening-baslangic-heading-detected', satrancDoc.chapters.length === 1 && satrancDoc.chapters[0].title === 'Başlangıç');
  assertEq(C6, 'opening-baslangic-points-to-first-story-word', satrancDoc.words[satrancDoc.chapters[0].wordIndex], 'Geceyarısı');

  // Slash-separated TOC + bulleted running headers + single-quote separation
  assertEq(C6, 'single-quote-split-tamamdir', repairBrokenTokens("gücendirici'Tamamdır'sözünü"), "gücendirici 'Tamamdır' sözünü");
  const slashTocPages = [
    {
      pdfPageNum: 4,
      lines: [
        { text: 'İÇİNDEKİLER', y: 520, fontSize: 12 },
        { text: 'Önsöz / 9', y: 493, fontSize: 9 },
        { text: '·', y: 467, fontSize: 15 },
        { text: 'Kuzey’in Ormanlarında / 13', y: 441, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 5,
      lines: [
        { text: 'ÖN SÖZ', y: 510, fontSize: 10 },
        { text: 'Asıl adı John Griffith Chaney olan yazar burada tanıtılır.', y: 486, fontSize: 9 }
      ]
    },
    {
      pdfPageNum: 8,
      lines: [
        { text: 'KUZEY’İN ORMANLARINDA', y: 310, fontSize: 20 }
      ]
    },
    {
      pdfPageNum: 9,
      lines: [
        { text: '16 • Jack London\'dan Seçme Hikâyeler', y: 548, fontSize: 8 },
        { text: 'Kuzeyin soğuk tundralarına doğru yolculuk başlamıştı.', y: 496, fontSize: 10 },
        { text: 'Ormanın derinliklerinde sessizlik hakimdi.', y: 470, fontSize: 10 }
      ]
    }
  ];
  const slashDoc = assemblePdfDocumentFromRawPages(slashTocPages, [], { totalPages: 20 });
  assertEq(C6, 'slash-toc-chap-count', slashDoc.chapters.length, 2);
  assertEq(C6, 'slash-toc-chap1-title', slashDoc.chapters[1].title, 'Kuzey’in Ormanlarında');
  assertEq(C6, 'slash-toc-bulleted-header-removed', slashDoc.finalText.includes('Seçme Hikâyeler'), false);

  // Opening preface ("Satranç" Üzerine), main title (Satranç), and back-matter endnotes (Kapanış · Notlar)
  const satranc2Pages = [
    { pdfPageNum: 2, lines: [{ text: 'MODERN KLASİKLER', y: 700, fontSize: 12 }, { text: 'STEFAN ZWEIG', y: 650, fontSize: 18 }] },
    { pdfPageNum: 3, lines: [{ text: 'Ahmet Cemal', y: 500, fontSize: 12 }] },
    {
      pdfPageNum: 5,
      medianFontSize: 10,
      lines: [
        { text: '"Satranç" Üzerine', y: 720, fontSize: 12 },
        { text: 'Satranç Avusturyalı yazar Zweig tarafından yazılmış önemli bir eserdir.', y: 690, fontSize: 10 },
        { text: 'Bu metin psikolojik analiz gücünü temel alarak ilerler ve derinleşir.', y: 670, fontSize: 10 },
        { text: 'Avrupa edebiyatında çok özel bir yere sahip olduğu kabul edilmektedir.', y: 650, fontSize: 10 },
        { text: 'Yazarın son dönem eserleri arasında en çok okunanlardan biridir.', y: 630, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 9,
      medianFontSize: 10,
      lines: [
        { text: 'Satranç', y: 720, fontSize: 14 },
        { text: "Gece yarısı New York'tan Buenos Aires'e hareket edecek olan gemi hazırdı.", y: 690, fontSize: 10 },
        { text: 'Yolcular güvertede kalabalık oluşturmuş, orkestra ise durmadan çalıyordu.', y: 670, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 81,
      medianFontSize: 10,
      lines: [
        { text: 'Bir acemiye göre bu bey, aslında alışılmadık ölçüde yetenekli.', y: 690, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 82,
      medianFontSize: 10,
      lines: [
        { text: '[1]', y: 720, fontSize: 10 },
        { text: 'Fizyonomi: Yüz özelliklerinden kişiliği okuyabilme sanatı. (ç.n.)', y: 700, fontSize: 10 },
        { text: '18. ve 19. yüzyıllarda Avrupa çevresinde çok yaygındı.', y: 680, fontSize: 10 }
      ]
    },
    {
      pdfPageNum: 83,
      medianFontSize: 10,
      lines: [
        { text: '[2]', y: 720, fontSize: 10 },
        { text: 'Franz Josef Gall: Alman doktor ve araştırmacı. (ç.n.)', y: 700, fontSize: 10 },
        { text: 'Kafatası öğretisi üzerine çalışmalar yürütmüştür.', y: 680, fontSize: 10 }
      ]
    }
  ];
  const s2Doc = assemblePdfDocumentFromRawPages(satranc2Pages, [], { totalPages: 88 });
  assertEq(C6, 'satranc2-chap-count', s2Doc.chapters.length, 3);
  assertEq(C6, 'satranc2-chap0', s2Doc.chapters[0].title, '"Satranç" Üzerine');
  assertEq(C6, 'satranc2-chap1', s2Doc.chapters[1].title, 'Satranç');
  assertEq(C6, 'satranc2-chap2', s2Doc.chapters[2].title, 'Kapanış · Notlar');
  assertEq(C6, 'satranc2-chap1-starts-gece', s2Doc.words[s2Doc.chapters[1].wordIndex], 'Gece');

  /* =====================================================================
     7. HTML ESCAPING (book titles come from imported files)
     ===================================================================== */
  const C7 = '7. HTML Escaping';
  assertEq(C7, 'escape-tags', escapeHtml('<b>Kitap</b>'), '&lt;b&gt;Kitap&lt;/b&gt;');
  assertEq(C7, 'escape-ampersand-once', escapeHtml('A & B &lt;'), 'A &amp; B &amp;lt;');
  assertEq(C7, 'escape-double-quote', escapeHtml('Kitap" onfocus="x'), 'Kitap&quot; onfocus=&quot;x');
  assertEq(C7, 'escape-single-quote', escapeHtml("Kitap' onfocus='x"), 'Kitap&#39; onfocus=&#39;x');
  assertEq(C7, 'escape-keeps-turkish', escapeHtml('Şiir ve “Ritim” – 1'), 'Şiir ve “Ritim” – 1');
  assertEq(C7, 'escape-empty', escapeHtml(null), '');

  /* =====================================================================
     9. LIBRARY & READER HELPERS (category 8 is in storage-suite.js)
     ===================================================================== */
  const C9 = '9. Library & Reader Helpers';

  // The resume card opens the book that was read last, not the one that was added last
  const lastRead = books => (findLastReadBook(books) || {}).id;
  assertEq(C9, 'resume-older-book-that-was-read', lastRead([{ id: 'new' }, { id: 'read', lastReadAt: 5 }]), 'read');
  assertEq(C9, 'resume-most-recent-reading', lastRead([{ id: 'a', lastReadAt: 5 }, { id: 'b', lastReadAt: 9 }, { id: 'c', lastReadAt: 7 }]), 'b');
  assertEq(C9, 'resume-without-reading-times', lastRead([{ id: 'new' }, { id: 'old' }]), 'new');
  assertEq(C9, 'resume-empty-library', lastRead([]), undefined);

  assertEq(C9, 'untitled-first', pickUntitledName(['Kitap']), 'Adsız metin');
  assertEq(C9, 'untitled-second', pickUntitledName(['Adsız metin']), 'Adsız metin 2');
  assertEq(C9, 'untitled-ignores-case-and-spaces', pickUntitledName([' ADSIZ METİN ', 'adsız metin 2', null]), 'Adsız metin 3');
  assertEq(C9, 'untitled-free-number', pickUntitledName(['Adsız metin', 'Adsız metin 3']), 'Adsız metin 2');

  assertEq(C9, 'count-words', countWords('  Bir\n iki\tüç,  dört beş. '), 5);
  assertEq(C9, 'count-words-empty', [countWords(''), countWords('  \n '), countWords(null)].join(), '0,0,0');

  // Keys work in the reader, but not together with Ctrl, Cmd or Alt and not behind a dialog
  const isAllowed = (code, dialog = '', modifiers = {}) => isReaderShortcutAllowed({ code, ...modifiers }, dialog);
  ['Space', 'ArrowLeft', 'ArrowUp', 'KeyB', 'KeyR', 'KeyT', 'KeyF', 'Escape'].forEach(code => {
    assertEq(C9, `shortcut-in-reader-${code}`, isAllowed(code), true);
    ['ctrlKey', 'metaKey', 'altKey'].forEach(key => assertEq(C9, `shortcut-with-${key}-${code}`, isAllowed(code, '', { [key]: true }), false));
  });
  assertEq(C9, 'shortcut-with-shift', isAllowed('ArrowRight', '', { shiftKey: true }), true);
  ['toc', 'fulltext', 'completion', 'settings'].forEach(dialog => {
    assertEq(C9, `shortcut-escape-closes-${dialog}`, isAllowed('Escape', dialog), true);
    ['Space', 'ArrowLeft', 'ArrowUp', 'KeyB'].forEach(code => assertEq(C9, `shortcut-behind-${dialog}-${code}`, isAllowed(code, dialog), false));
  });
  assertEq(C9, 'shortcut-f-closes-full-text', [isAllowed('KeyF', 'fulltext'), isAllowed('KeyF', 'toc')].join(), 'true,false');
  assertEq(C9, 'shortcut-t-closes-contents', [isAllowed('KeyT', 'toc'), isAllowed('KeyT', 'fulltext')].join(), 'true,false');

  // Completion screen: [totalWords, sessionWords, activeMs, wpm] -> averageWpm, elapsedSec, savedSec
  [
    ['whole-book-in-one-session', [900, 900, 120000, 500], [450, 120, 150]],
    ['only-the-last-word-again', [30000, 1, 700, 450], [450, 4000, 5000]],
    ['second-of-two-sessions', [1000, 400, 60000, 450], [400, 150, 150]],
    ['slower-than-normal-reading', [900, 900, 600000, 450], [100, 600, 0]],
    ['very-short-text', [5, 5, 400, 450], [450, 1, 0.5]]
  ].forEach(([name, [totalWords, sessionWords, activeMs, wpm], expected]) => {
    const { averageWpm, elapsedSec, savedSec } = computeCompletionStats({ totalWords, sessionWords, activeMs, wpm });
    assertEq(C9, `completion-${name}`, [averageWpm, elapsedSec, savedSec].join(), expected.join());
  });

  /* =====================================================================
     10. v1.1 FEATURES (Pacer, Filter, Daily Goal, Backup, Quote Card)
     ===================================================================== */
  const C10 = '10. v1.1 Features';

  // Pacer gradual speed-training curve
  const pacerWait = computePacerNextWpm({ currentWpm: 450, activeElapsedMs: 59999, lastStepIndex: 0 });
  assertEq(C10, 'pacer-before-interval-no-bump', [pacerWait.shouldBump, pacerWait.nextWpm, pacerWait.nextStepIndex].join(), 'false,450,0');
  const pacerStep1 = computePacerNextWpm({ currentWpm: 450, activeElapsedMs: 60000, lastStepIndex: 0 });
  assertEq(C10, 'pacer-first-minute-bump', [pacerStep1.shouldBump, pacerStep1.nextWpm, pacerStep1.nextStepIndex].join(), 'true,465,1');
  const pacerSame = computePacerNextWpm({ currentWpm: 465, activeElapsedMs: 90000, lastStepIndex: 1 });
  assertEq(C10, 'pacer-idempotent-same-step', [pacerSame.shouldBump, pacerSame.nextWpm, pacerSame.nextStepIndex].join(), 'false,465,1');
  const pacerMulti = computePacerNextWpm({ currentWpm: 450, activeElapsedMs: 185000, lastStepIndex: 0 });
  assertEq(C10, 'pacer-multi-step-jump', [pacerMulti.shouldBump, pacerMulti.nextWpm, pacerMulti.nextStepIndex].join(), 'true,495,3');
  const pacerCap = computePacerNextWpm({ currentWpm: 990, activeElapsedMs: 120000, lastStepIndex: 0 });
  assertEq(C10, 'pacer-capped-at-max', [pacerCap.shouldBump, pacerCap.nextWpm, pacerCap.nextStepIndex].join(), 'true,1000,2');
  const pacerAtCap = computePacerNextWpm({ currentWpm: 1000, activeElapsedMs: 120000, lastStepIndex: 1 });
  assertEq(C10, 'pacer-already-at-max-no-bump', [pacerAtCap.shouldBump, pacerAtCap.nextWpm, pacerAtCap.nextStepIndex].join(), 'false,1000,2');

  // Book status & library search/filter (Turkish case-insensitive)
  const sampleFilterBooks = [
    { id: 'b1', title: 'İstanbul Hatırası', totalWords: 100, progressIndex: 20 },
    { id: 'b2', title: 'Şiir ve Ritim', totalWords: 50, progressIndex: 49 },
    { id: 'b3', title: 'Çiçeklerin Dili', totalWords: 80, progressIndex: 0 }
  ];
  assertEq(C10, 'status-reading', getBookReadingStatus(sampleFilterBooks[0]), 'reading');
  assertEq(C10, 'status-completed', getBookReadingStatus(sampleFilterBooks[1]), 'completed');
  assertEq(C10, 'status-new-is-reading', getBookReadingStatus(sampleFilterBooks[2]), 'reading');
  assertEq(C10, 'filter-all', filterLibraryBooks(sampleFilterBooks, { status: 'all' }).map(b => b.id).join(), 'b1,b2,b3');
  assertEq(C10, 'filter-reading', filterLibraryBooks(sampleFilterBooks, { status: 'reading' }).map(b => b.id).join(), 'b1,b3');
  assertEq(C10, 'filter-completed', filterLibraryBooks(sampleFilterBooks, { status: 'completed' }).map(b => b.id).join(), 'b2');
  assertEq(C10, 'filter-query-tr-i', filterLibraryBooks(sampleFilterBooks, { query: 'istanbul' }).map(b => b.id).join(), 'b1');
  assertEq(C10, 'filter-query-tr-sh', filterLibraryBooks(sampleFilterBooks, { query: 'ŞİİR' }).map(b => b.id).join(), 'b2');
  assertEq(C10, 'filter-query-combined', filterLibraryBooks(sampleFilterBooks, { query: 'çiçek', status: 'reading' }).map(b => b.id).join(), 'b3');
  assertEq(C10, 'filter-query-combined-empty', filterLibraryBooks(sampleFilterBooks, { query: 'çiçek', status: 'completed' }).length, 0);

  // Daily goal progress helper
  const g0 = computeDailyGoalProgress(0, 1000);
  assertEq(C10, 'goal-zero', [g0.percent, g0.remaining, g0.reached].join(), '0,1000,false');
  const gHalf = computeDailyGoalProgress(450, 1000);
  assertEq(C10, 'goal-partial', [gHalf.percent, gHalf.remaining, gHalf.reached].join(), '45,550,false');
  const gDone = computeDailyGoalProgress(1000, 1000);
  assertEq(C10, 'goal-exact', [gDone.percent, gDone.remaining, gDone.reached].join(), '100,0,true');
  const gOver = computeDailyGoalProgress(1850, 1000);
  assertEq(C10, 'goal-over-clamped', [gOver.percent, gOver.remaining, gOver.reached].join(), '100,0,true');
  const gBad = computeDailyGoalProgress(250, 0);
  assertEq(C10, 'goal-invalid-fallback', [gBad.goalWords, gBad.percent].join(), '1000,25');

  // Backup serialize / parse / merge
  const bkBooks = [
    { id: 'pub-1', title: 'Deneme Kitabı', content: 'Bir iki üç dört beş.', progressIndex: 2, totalWords: 5, lastReadAt: 100, isEphemeral: false },
    { id: 'sec-1', title: 'Gizli', content: 'Çok gizli metin.', progressIndex: 0, totalWords: 3, isEphemeral: true }
  ];
  const bkBookmarks = [
    { id: 'bm-pub', bookId: 'pub-1', bookTitle: 'Deneme Kitabı', page: 1, wordIndex: 0, sentence: 'Bir iki üç.', note: 'Önemli not' },
    { id: 'bm-sec', bookId: 'sec-1', bookTitle: 'Gizli', page: 1, wordIndex: 0, sentence: 'Çok gizli.' }
  ];
  const serialized = serializeLibraryBackup(bkBooks, bkBookmarks, { wpm: 500, dailyWordGoal: 2000, pacerMode: true });
  assertEq(C10, 'backup-strips-ephemeral-book', serialized.books.map(b => b.id).join(), 'pub-1');
  assertEq(C10, 'backup-strips-ephemeral-bookmark', serialized.bookmarks.map(b => b.id).join(), 'bm-pub');
  assertEq(C10, 'backup-preserves-note', serialized.bookmarks[0].note, 'Önemli not');
  assertEq(C10, 'backup-preserves-prefs', [serialized.preferences.wpm, serialized.preferences.dailyWordGoal, serialized.preferences.pacerMode].join(), '500,2000,true');

  const badJson = parseLibraryBackup('{not-valid-json');
  assertEq(C10, 'backup-parse-bad-json', badJson.ok, false);
  const badShape = parseLibraryBackup(JSON.stringify({ hello: 'world' }));
  assertEq(C10, 'backup-parse-bad-shape', badShape.ok, false);

  const parsedBackup = parseLibraryBackup(JSON.stringify(serialized));
  assertEq(C10, 'backup-parse-ok', parsedBackup.ok, true);
  assertEq(C10, 'backup-parse-note', parsedBackup.bookmarks[0].note, 'Önemli not');
  assertEq(C10, 'backup-parse-goal', parsedBackup.preferences.dailyWordGoal, 2000);

  const mergeRes = mergeLibraryBackup(
    [{ id: 'pub-1', title: 'Deneme Kitabı', content: 'Bir iki üç dört beş.', progressIndex: 1, totalWords: 5, lastReadAt: 50 }],
    [{ id: 'bm-pub', bookId: 'pub-1', bookTitle: 'Deneme Kitabı', page: 1, wordIndex: 0, sentence: 'Bir iki üç.', note: '' }],
    {
      books: [
        { id: 'pub-1', title: 'Deneme Kitabı', content: 'Bir iki üç dört beş.', progressIndex: 4, totalWords: 5, lastReadAt: 200 },
        { id: 'new-dup-title', title: 'Deneme Kitabı', content: 'Tamamen farklı ikinci kitap içeriği burada.', progressIndex: 0, totalWords: 6 },
        { id: 'alias-same', title: 'Aynı Kitap', content: 'Kısa.', progressIndex: 0, totalWords: 1 }
      ],
      bookmarks: [
        { id: 'bm-pub', bookId: 'pub-1', bookTitle: 'Deneme Kitabı', page: 1, wordIndex: 0, sentence: 'Bir iki üç.', note: 'Yedekten gelen not' },
        { id: 'bm-new', bookId: 'new-dup-title', bookTitle: 'Deneme Kitabı', page: 1, wordIndex: 0, sentence: 'Farklı cümle.', note: 'Yeni not' }
      ]
    }
  );
  assertEq(C10, 'backup-merge-keeps-higher-progress', mergeRes.books[0].progressIndex, 4);
  assertEq(C10, 'backup-merge-counts', [mergeRes.addedBooks, mergeRes.updatedBooks, mergeRes.addedBookmarks].join(), '2,1,1');
  assertEq(C10, 'backup-merge-disambiguates-title', mergeRes.books[1].title, 'Deneme Kitabı (Yedek)');
  assertEq(C10, 'backup-merge-fills-missing-note', mergeRes.bookmarks[0].note, 'Yedekten gelen not');

  // Same-title + same-word-count bookmark ID remapping
  const remapRes = mergeLibraryBackup(
    [{ id: 'local-id', title: 'Satranç', content: 'Bir iki üç.', progressIndex: 0, totalWords: 3 }],
    [],
    {
      books: [{ id: 'other-id', title: 'Satranç', content: 'Bir iki üç.', progressIndex: 2, totalWords: 3 }],
      bookmarks: [{ id: 'bm-remap', bookId: 'other-id', bookTitle: 'Satranç', page: 1, wordIndex: 0, sentence: 'Bir iki üç.' }]
    }
  );
  assertEq(C10, 'backup-merge-remaps-book-id', [remapRes.books.length, remapRes.books[0].progressIndex, remapRes.bookmarks[0].bookId].join(), '1,2,local-id');

  // Quote card palette & text wrapper
  assertEq(C10, 'quote-card-all-7-themes', Object.keys(QUOTE_CARD_PALETTES).length, 7);
  assertEq(C10, 'quote-card-monochrome-fallback', getQuoteCardPalette('light', 'monochrome').accent, '#0f172a');
  assertEq(C10, 'quote-card-custom-accent', getQuoteCardPalette('slate', '#10b981').accent, '#10b981');
  const wrappedSimple = wrapCardTextLines('Bir iki üç dört beş altı', 100, (s) => s.length * 10, 5);
  assertEq(C10, 'quote-card-wrap-lines', wrappedSimple.join('|'), 'Bir iki üç|dört beş|altı');
  const wrappedLongWord = wrapCardTextLines('uzunkelimedizisi', 60, (s) => s.length * 10, 4);
  assertEq(C10, 'quote-card-wrap-breaks-long-word', wrappedLongWord.join('|'), 'uzunke|limedi|zisi');
  const wrappedTrunc = wrapCardTextLines('Bir iki üç dört beş altı yedi sekiz dokuz on', 100, (s) => s.length * 10, 2);
  assertEq(C10, 'quote-card-wrap-ellipsis', wrappedTrunc.length, 2);
  assertEq(C10, 'quote-card-wrap-ends-ellipsis', wrappedTrunc[1].endsWith('…'), true);

  // v1.2: ids that never collide
  const manyIds = new Set(Array.from({ length: 2000 }, () => createUniqueId('bm')));
  assertEq(C10, 'unique-ids-never-collide', manyIds.size, 2000);
  assertEq(C10, 'unique-id-keeps-prefix', createUniqueId('book').startsWith('book-'), true);

  // v1.2: ids from a backup file are untrusted
  assertEq(C10, 'import-id-keeps-safe-chars', sanitizeImportedId('book-123_a.b:c'), 'book-123_a.b:c');
  assertEq(C10, 'import-id-strips-markup', sanitizeImportedId('x" onmouseover="alert(1)'), 'x__onmouseover__alert_1_');
  assertEq(C10, 'import-id-empty-uses-fallback', sanitizeImportedId('   ', 'fb'), 'fb');
  assertEq(C10, 'import-id-non-string-uses-fallback', sanitizeImportedId(42, 'fb'), 'fb');
  assertEq(C10, 'import-id-is-truncated', sanitizeImportedId('a'.repeat(200)).length, 80);

  const hostileId = 'a"><img src=x onerror=alert(1)>';
  const hostile = parseLibraryBackup(JSON.stringify({
    books: [{ id: hostileId, title: 'Kötü', content: 'Bir iki üç dört.', totalWords: 4 }],
    bookmarks: [{ id: 'bm"x', bookId: hostileId, sentence: 'Bir iki.', note: 'n'.repeat(900) }],
    preferences: { theme: '<script>', font: 'comic', fontSize: '99px', orpColor: 'red', wpm: 50000, dailyWordGoal: 2500 }
  }));
  assertEq(C10, 'hostile-backup-parses', hostile.ok, true);
  assertEq(C10, 'hostile-book-id-is-safe', /^[A-Za-z0-9_.:-]+$/.test(hostile.books[0].id), true);
  assertEq(C10, 'hostile-bookmark-id-is-safe', /^[A-Za-z0-9_.:-]+$/.test(hostile.bookmarks[0].id), true);
  assertEq(C10, 'hostile-bookmark-still-finds-its-book', hostile.bookmarks[0].bookId === hostile.books[0].id, true);
  assertEq(C10, 'hostile-note-is-capped', hostile.bookmarks[0].note.length, 400);
  assertEq(
    C10,
    'hostile-preferences-are-dropped',
    [hostile.preferences.theme, hostile.preferences.font, hostile.preferences.fontSize, hostile.preferences.orpColor].join('|'),
    '|||'
  );
  assertEq(C10, 'hostile-wpm-is-clamped', hostile.preferences.wpm, 1000);
  assertEq(C10, 'valid-goal-is-kept', hostile.preferences.dailyWordGoal, 2500);

  const goodPrefs = parseLibraryBackup(JSON.stringify({
    books: [],
    preferences: { theme: 'sepia', font: 'lexend', fontSize: '56px', orpColor: '#10b981' }
  }));
  assertEq(C10, 'valid-preferences-are-kept', [goodPrefs.preferences.theme, goodPrefs.preferences.font, goodPrefs.preferences.fontSize, goodPrefs.preferences.orpColor].join('|'), 'sepia|lexend|56px|#10b981');
  const monoPref = parseLibraryBackup(JSON.stringify({ books: [], preferences: { orpColor: 'monochrome' } }));
  assertEq(C10, 'monochrome-preference-is-kept', monoPref.preferences.orpColor, 'monochrome');

  // v1.2: a speed only the Pacer raised is not exported as the reader's speed
  assertEq(C10, 'backup-exports-chosen-speed-not-pacer-speed', serializeLibraryBackup([], [], { wpm: 600, pacerBaseWpm: 450 }).preferences.wpm, 450);
  assertEq(C10, 'backup-exports-speed-without-pacer', serializeLibraryBackup([], [], { wpm: 600, pacerBaseWpm: null }).preferences.wpm, 600);

  // v1.2: gentle backup reminder
  const DAY_MS = 24 * 60 * 60 * 1000;
  const T0 = 1700000000000;
  const remind = (extra) => shouldRemindBackup({ now: T0, userBookCount: 2, ...extra });
  assertEq(C10, 'remind-not-without-own-books', remind({ userBookCount: 0, lastBackupAt: T0 - 40 * DAY_MS }), false);
  assertEq(C10, 'remind-not-after-recent-backup', remind({ lastBackupAt: T0 - 5 * DAY_MS }), false);
  assertEq(C10, 'remind-after-old-backup', remind({ lastBackupAt: T0 - 31 * DAY_MS }), true);
  assertEq(C10, 'remind-not-for-new-install', remind({ installedAt: T0 - 3 * DAY_MS }), false);
  assertEq(C10, 'remind-never-backed-up-old-install', remind({ installedAt: T0 - 45 * DAY_MS }), true);
  assertEq(C10, 'remind-not-twice-in-a-week', remind({ lastBackupAt: T0 - 60 * DAY_MS, lastReminderAt: T0 - 2 * DAY_MS }), false);
  assertEq(C10, 'remind-again-after-a-week', remind({ lastBackupAt: T0 - 60 * DAY_MS, lastReminderAt: T0 - 8 * DAY_MS }), true);
  assertEq(C10, 'remind-without-any-baseline', remind({}), false);

  return results;
}
