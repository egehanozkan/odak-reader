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
- **v1.1 Yenilikleri** *(ayrıntılı sürüm notları için [CHANGELOG.md](CHANGELOG.md))*:
  - **Tam Çevrimdışı PWA & Yerel Bağımlılıklar:** `manifest.json`, PNG/SVG ikonlar, `sw.js` Service Worker, yerel derlenmiş `tailwind.css` ile `vendor/` altındaki `PDF.js` (worker dahil) ve `JSZip` sayesinde internetsiz ortamda dahi PDF/EPUB/DOCX okuyabilir.
  - **Kitaplık Yedeği (JSON) & Depolama Koruması:** Tüm kitaplar, ilerleme, alıntılar, notlar ve tercihleri tek JSON dosyasıyla dışa/içe aktarma, çakışma korumalı birleştirme, `navigator.storage.persist()` ve 30+ günlük yedek hatırlatması.
  - **Pacer Modu, Wake Lock & Cümle Başına Dön:** İsteğe bağlı hız antrenmanı (`+15 WPM/dk`, oturum sonunda taban hıza döner), okurken ekranı açık tutan `Screen Wake Lock`, tek dokunuşla (`↺` / `R`) cümle başına dönüş ve isteğe bağlı kenar dokunma (`±5` kelime).
  - **Kitaplık Arama, Filtre, Günlük Hedef & Okuma Serisi:** Türkçe uyumlu arama, `Tümü / Okunuyor / Tamamlananlar` filtreleri, günlük kelime hedefi çubuğu (`500–5.000`), sade `🔥 N gün` okuma serisi ve `Ekle` ekranında `Panodan Yapıştır` kısayolu.
  - **Alıntı Notları, PNG Kartı & Modüler Web Worker Mimarisi:** Alıntılara kişisel not ekleme ve PNG kart indirme; ekran modülleri (`src/ui/`), arka planda PDF temizleyen `pdf-clean-worker.js` ve saat/mobil portları için `tests/core-test-vectors.json`.

---

## Proje Yapısı

```text
Reader/
├── index.html                  # Ana modüler uygulama arayüzü
├── styles.css                  # Tema değişkenleri, ORP düzeni ve özel stiller
├── tailwind.css                # Yerel derlenmiş Tailwind CSS
├── manifest.json               # PWA uygulama bildirimi
├── sw.js                       # Çevrimdışı Service Worker önbellekleme katmanı (v1.1.1)
├── CHANGELOG.md                # Sürüm ve güncelleme notları
├── icon.svg                    # Vektörel uygulama ikonu
├── icons/                      # PWA PNG ikonları (192x192, 512x512)
├── vendor/                     # Yerel PDF.js, PDF worker ve JSZip kopyaları
├── Reader_1.0.html             # Korunan v1.0 tek dosya sürümü
├── Reader_1.1.html             # Güncel v1.1 tek dosya sürümü
├── src/
│   ├── app.js                  # Uygulama orkestratörü, olay yönetimi ve okuma döngüsü
│   ├── core/
│   │   ├── turkish-text.js     # Türkçe normalizasyon, hece onarımı ve tokenizasyon
│   │   ├── toc-detector.js     # İçindekiler (TOC) ve Önsöz algılama kuralları
│   │   ├── pdf-extractor.js    # PDF, DOCX, EPUB, TXT ayrıştırıcı ve sayfa temizleyici
│   │   └── rsvp-engine.js      # ORP hesabı, Pacer, zamanlama eğrisi ve navigasyon
│   ├── storage/
│   │   └── book-store.js       # IndexedDB kalıcılık, seri, filtreleme ve JSON yedekleme
│   ├── workers/
│   │   └── pdf-clean-worker.js # Ana iş parçacığı dışı PDF temizleme Web Worker'ı
│   └── ui/
│       ├── fulltext-virtual.js # 600 kelimelik sanal tam-metin oluşturucu
│       ├── quote-card.js       # İstemci tarafı PNG alıntı kartı oluşturucu
│       ├── library-view.js     # Kitaplık ekranı ve satır içi yeniden adlandırma
│       ├── bookmarks-view.js   # Alıntılar ekranı, not editörü ve kart dışa aktarımı
│       └── calibration-modal.js # 1 dakikalık hız kalibrasyonu mini oynatıcısı
├── tests/
│   ├── test-runner.html        # Tarayıcı tabanlı otomatik test arayüzü
│   ├── suite.js                # 2.183 doğrulama testi (10 kategori)
│   ├── storage-suite.js        # 54 kitaplık kayıt, seri ve tercih testi
│   ├── fulltext-suite.js       # 2 sanal tam-metin pencere testi
│   ├── vectors-suite.js        # 31 çapraz platform JSON vektör testi
│   └── core-test-vectors.json  # Swift / Kotlin portları için referans test vektörleri
└── scripts/
    ├── build-tailwind.ps1      # Node.js olmadan yerel tailwind.css derleyen betik
    └── build-singlefile.ps1    # Modüler kodu tek HTML dosyasına derleyen PowerShell betiği
```

---

## Nasıl Çalıştırılır?

### 1. En Kolay Yol (Tek Dosya)
Doğrudan [Reader_1.1.html](Reader_1.1.html) dosyasını tarayıcıda açarak hiçbir kurulum yapmadan kullanabilirsiniz (eski v1.0 sürümü [Reader_1.0.html](Reader_1.0.html) olarak korunur).

### 2. Geliştirme & Test Ortamı
ES modülleri (`src/*.js`) nedeniyle geliştirme sürümünü yerel bir HTTP sunucusu üzerinden açmanız gerekir:

```powershell
# Örnek: Python veya herhangi bir yerel HTTP sunucusu ile
python -m http.server 8080
```

Ardından tarayıcıdan:
- Uygulama için: `http://localhost:8080/index.html`
- Otomatik test paketi (2.270 test) için: `http://localhost:8080/tests/test-runner.html`

Modüler dosyalarda (`src/`, `index.html`, `styles.css`) değişiklik yaptıktan sonra tek dosya sürümünü güncellemek için:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-singlefile.ps1
```
