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
- **v1.1 Yenilikleri:**
  - **Çevrimdışı PWA Desteği:** `manifest.json`, PNG/SVG uygulama ikonları ve `sw.js` Service Worker önbelleklemesi sayesinde telefon/bilgisayar ana ekranına kurulup internetsiz çalışır.
  - **Kitaplık Yedeği (JSON):** Gizli belgeler hariç tüm kitaplar, ilerleme, alıntılar, notlar ve tercihleri tek JSON dosyasıyla dışa/içe aktarma ve çakışma korumalı birleştirme.
  - **Pacer Modu & Cümle Başına Dön:** İsteğe bağlı hız antrenmanı (kesintisiz her 1 dakikada `+15 WPM`, maks. `1000 WPM`) ve tek dokunuşla (`R` kısayolu veya buton) cümle başına dönüş.
  - **Kitaplık Arama, Durum Filtresi & Günlük Hedef:** Türkçe uyumlu başlık araması, `Tümü / Okunuyor / Tamamlananlar` filtreleri ve ayarlanabilir günlük kelime hedefi çubuğu (`500 / 1.000 / 2.000 / 5.000`).
  - **Alıntı Notları & PNG Paylaşım Kartı:** Kaydedilen cümlelere kişisel not ekleme ve aktif temayla istemci tarafında `<canvas>` üzerinden PNG alıntı kartı indirme.
- **v1.2 İyileştirmeleri (Güvenilirlik, Çevrimdışı & Erişilebilirlik):**
  - **Tam Çevrimdışı Yerel Bağımlılıklar:** `tailwind.css` yerel olarak derlendi, `PDF.js` (worker dahil) ve `JSZip` dosyaları `vendor/` altına alındı; internet yokken bile PDF/EPUB/DOCX ayrıştırma çalışır.
  - **Screen Wake Lock & Depolama Kalıcılığı:** Okuma akarken telefon ekranının kararmasını önler (`navigator.wakeLock`), `navigator.storage.persist()` ister ve 30+ gün yedek alınmadığında nazik hatırlatma gösterir.
  - **Güvenlik, ID ve Pacer Düzeltmeleri:** Yedek dosyası içe aktarımında ID ve tercih doğrulaması/temizliği, çakışmasız `crypto.randomUUID()` kimlikleri, oturum sonunda eski hıza dönen Pacer modu, erişilebilir yakınlaştırma ve Service Worker güncelleme bildirimi.
- **v1.3 Mimarisi & Ürün Geliştirmeleri:**
  - **Ekran Modülleri & Web Worker:** Kitaplık (`library-view.js`), Alıntılar (`bookmarks-view.js`) ve Hız Kalibrasyonu (`calibration-modal.js`) `src/ui/` altına ayrıldı; ağır Türkçe PDF metin birleştirme/temizleme adımı `src/workers/pdf-clean-worker.js` ile ana iş parçacığından (main thread) çıkarıldı.
  - **Çapraz Platform JSON Test Vektörleri:** İlerideki Swift/WatchKit ve Kotlin saat/mobil sürümleri için `tests/core-test-vectors.json` ve otomatik doğrulama paketi (`vectors-suite.js`) eklendi.
  - **Günlük Okuma Serisi, Panodan Yapıştır & Kenar Dokunma:** İstatistik kartında sade `🔥 N gün` okuma serisi rozeti, Ekle ekranında tek dokunuşla `Panodan Yapıştır` kısayolu ve Ayarlar'da isteğe bağlı (varsayılan kapalı) sol/sağ kenar ±5 kelime dokunma kontrolü.

---

## Proje Yapısı

```text
Reader/
├── index.html                  # Ana modüler uygulama arayüzü
├── styles.css                  # Tema değişkenleri, ORP düzeni ve özel stiller
├── tailwind.css                # Yerel derlenmiş Tailwind CSS
├── manifest.json               # PWA uygulama bildirimi
├── sw.js                       # Çevrimdışı Service Worker önbellekleme katmanı (v1.3.0)
├── icon.svg                    # Vektörel uygulama ikonu
├── icons/                      # PWA PNG ikonları (192x192, 512x512)
├── vendor/                     # Yerel PDF.js, PDF worker ve JSZip kopyaları
├── Reader_1.0.html             # Korunan v1.0 tek dosya sürümü
├── Reader_1.1.html             # Korunan v1.1 tek dosya sürümü
├── Reader_1.2.html             # Korunan v1.2 tek dosya sürümü
├── Reader_1.3.html             # Güncel v1.3 tek dosya sürümü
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
Doğrudan [Reader_1.3.html](Reader_1.3.html) dosyasını tarayıcıda açarak hiçbir kurulum yapmadan kullanabilirsiniz (eski sürümler [Reader_1.0.html](Reader_1.0.html), [Reader_1.1.html](Reader_1.1.html) ve [Reader_1.2.html](Reader_1.2.html) olarak korunur).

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
