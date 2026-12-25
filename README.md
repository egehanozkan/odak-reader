# Odak — Minimalist RSVP Hızlı Okuma Uygulaması

**Odak**, PDF, Word (`.docx`), EPUB ve düz metin (`.txt`) dosyalarını **100% tarayıcı içinde (sıfır sunucu)** işleyerek **RSVP (Rapid Serial Visual Presentation)** yöntemiyle hızlı ve odaklanmış şekilde okumanızı sağlayan Türkçe odaklı bir web uygulamasıdır.

---

## Temel Özellikler

- **Çoklu Format Desteği (Tamamen Yerel):** PDF (`PDF.js`), EPUB ve Word `.docx` (`JSZip`) ile `.txt` dosyalarını veya doğrudan yapıştırılan metinleri sunucuya göndermeden tarayıcı belleğinde ayrıştırır.
- **Akıllı Türkçe PDF & OCR Temizliği:**
  - Taranmış/OCR PDF'lerde kopan Türkçe hece ve kelimeleri (`görm ek` → `görmek`, `n den` → `neden`) koruyucu kurallarla onarır.
  - Kapak, künye, yazar biyografisi, tekrarlayan üst/alt sayfa bilgileri, dipnot ve fotoğraf altı yazılarını gövde metninden ayıklar.
- **Halüsinasyonsuz İçindekiler (TOC) Algılama:** Yalnızca belgede gerçekten bulunan noktalı (`..... 13`), eğik çizgili (`Başlık / 9`) veya yerleşik PDF İçindekiler yapılarını bölüm olarak çıkarır; düz metinlere veya şiirlere yapay bölüm eklemez.
- **ORP (Optimal Recognition Point) Odak Motoru:** Kelimelerin görsel odak noktasını ortalayarak hizalar; uzun kelimeleri ekran genişliğine göre taşmadan ölçekler, cümle sonlarında ve uzun kelimelerde akıllı bekleme süreleri uygular.
- **Word Benzeri "Metin" Görünümü:** 600 kelimelik sanal kaydırma (`fulltext-virtual.js`) ile yüz binlerce kelimelik kitapları dahi kasmadan başlıklar, paragraflar ve satır içi sayfa işaretleriyle görüntüler; dokunulan kelimeye duraklatılmış olarak atlar.
- **Kişiselleştirme & Erişilebilirlik:**
  - 7 tema (`Obsidyen`, `Lacivert`, `Zümrüt`, `Espresso`, `OLED`, `Sepya`, `Aydınlık`) ve 4 yazı tipi (`Sans`, `Lexend`, `Serif`, `Mono`).
  - Seçili temaya göre önerilen (`★`) odak harfi renkleri, odak rengini tamamen kapatma seçeneği ve sıcak gece filtresi.
  - 1 dakikalık Hız Kalibrasyonu mini oynatıcısı, `100–1000 WPM` hız ayarı ve masaüstü klavye kısayolları.
- **Kalıcı Depolama & Gizlilik:** Kitaplar, okuma ilerlemesi ve kaydedilen alıntılar tarayıcının `IndexedDB` (`OdakReaderDB`) veritabanında saklanır. Hassas belgeler için yalnızca RAM'de tutulan **Gizli Belge Modu (`🔒`)** bulunur.

---

## Proje Yapısı

```text
Reader/
├── index.html                  # Ana modüler uygulama arayüzü
├── styles.css                  # Tema değişkenleri, ORP düzeni ve özel stiller
├── Reader_1.0.html             # Tek dosya halinde derlenmiş taşınabilir sürüm
├── src/
│   ├── app.js                  # Uygulama akışı, olay yönetimi ve okuma döngüsü
│   ├── core/
│   │   ├── turkish-text.js     # Türkçe normalizasyon, hece onarımı ve tokenizasyon
│   │   ├── toc-detector.js     # İçindekiler (TOC) ve Önsöz algılama kuralları
│   │   ├── pdf-extractor.js    # PDF, DOCX, EPUB, TXT ayrıştırıcı ve sayfa temizleyici
│   │   └── rsvp-engine.js      # ORP hesabı, zamanlama eğrisi ve bölüm navigasyonu
│   ├── storage/
│   │   └── book-store.js       # IndexedDB kalıcılık katmanı ve örnek metinler
│   └── ui/
│       └── fulltext-virtual.js # 600 kelimelik sanal tam-metin oluşturucu
├── tests/
│   ├── test-runner.html        # Tarayıcı tabanlı otomatik test arayüzü
│   ├── suite.js                # 1.904 doğrulama testi (6 kategori)
│   └── storage-suite.js        # 41 kitaplık kayıt testi (IndexedDB hataları, açık sekmeler)
└── scripts/
    └── build-singlefile.ps1    # Modüler kodu tek HTML dosyasına derleyen PowerShell betiği
```

---

## Nasıl Çalıştırılır?

### 1. En Kolay Yol (Tek Dosya)
Doğrudan [Reader_1.0.html](Reader_1.0.html) dosyasını tarayıcıda açarak hiçbir kurulum yapmadan kullanabilirsiniz.

### 2. Geliştirme & Test Ortamı
ES modülleri (`src/*.js`) nedeniyle geliştirme sürümünü yerel bir HTTP sunucusu üzerinden açmanız gerekir:

```powershell
# Örnek: Python veya herhangi bir yerel HTTP sunucusu ile
python -m http.server 8080
```

Ardından tarayıcıdan:
- Uygulama için: `http://localhost:8080/index.html`
- Otomatik test paketi (1.945 test) için: `http://localhost:8080/tests/test-runner.html`

Modüler dosyalarda (`src/`, `index.html`, `styles.css`) değişiklik yaptıktan sonra tek dosya sürümünü güncellemek için:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-singlefile.ps1
```
