# Sürüm Notları (Changelog)

Bu dosya **Odak** uygulamasının tüm önemli sürümlerini ve yapılan değişiklikleri özetler.

---

## [v1.1.0] — 2026-12-27

### Yeni Özellikler
- **Tam Çevrimdışı PWA Desteği:** `manifest.json`, PNG/SVG uygulama ikonları (`icons/`, `icon.svg`) ve `sw.js` Service Worker önbelleklemesi ile iOS Safari ve Android Chrome üzerinden ana ekrana uygulama olarak kurulabilir; internet yokken çalışır.
- **%100 Yerel Bağımlılıklar:** `tailwind.css` yerel olarak derlendi; `PDF.js` (worker dahil) ve `JSZip` dosyaları `vendor/` altına alındı. Uçak modunda / internetsiz ortamda dahi PDF, EPUB ve DOCX ayrıştırma çalışır.
- **Kitaplık Yedeği (JSON):** Gizli belgeler (`🔒`) hariç tüm kitaplar, okuma ilerlemesi, alıntılar, notlar ve tüm tercihleri tek JSON dosyasıyla dışa/içe aktarma ve çakışma korumalı birleştirme; 30+ gün yedek alınmadığında haftada en fazla bir kez nazik hatırlatma.
- **Pacer Modu & Cümle Başına Dön:** İsteğe bağlı hız antrenmanı (kesintisiz her 1 dakikada `+15 WPM`, oturum sonunda seçilen taban hıza otomatik dönüş) ve tek dokunuşla (`↺` veya `R` kısayolu) cümle başına dönüş.
- **Kitaplık Arama, Durum Filtresi, Günlük Hedef & Okuma Serisi:** Türkçe uyumlu başlık araması, `Tümü / Okunuyor / Tamamlananlar` filtreleri, ayarlanabilir günlük kelime hedefi çubuğu (`500 / 1.000 / 2.000 / 5.000`) ve sade `🔥 N gün` okuma serisi rozeti.
- **Alıntı Notları & PNG Paylaşım Kartı:** Kaydedilen cümlelere satır içi kişisel not ekleme ve aktif tema + odak rengiyle `<canvas>` üzerinden `1080×1350` PNG alıntı kartı indirme.
- **Panodan Yapıştır & İsteğe Bağlı Kenar Dokunma:** `Ekle` ekranında tek dokunuşla `Panodan Yapıştır` kısayolu ve Ayarlar'da isteğe bağlı (varsayılan kapalı) sol/sağ kenar `±5` kelime dokunma kontrolü.

### İyileştirmeler & Düzeltmeler
- **Screen Wake Lock & Depolama Kalıcılığı:** Okuma akarken telefon ekranının kararmasını önler (`navigator.wakeLock`), sekme dönüşünde kilidi yeniler ve `navigator.storage.persist()` ister.
- **Web Worker & Modüler Mimari:** Ağır Türkçe PDF metin birleştirme/temizleme adımı `src/workers/pdf-clean-worker.js` ile ana iş parçacığından çıkarıldı; Kitaplık (`library-view.js`), Alıntılar (`bookmarks-view.js`) ve Kalibrasyon (`calibration-modal.js`) ekranları `src/ui/` altına ayrıldı.
- **Güvenlik, Kimlik & Erişilebilirlik:** Yedek içe aktarmada ID ve tercih doğrulaması/temizliği, `data-id` HTML kaçışı, çakışmasız `crypto.randomUUID()` kimlikleri, `viewport` yakınlaştırma erişilebilirliği (`touch-action: manipulation` + iOS 16px input koruması) ve Service Worker güncelleme bildirimi.
- **Çapraz Platform Test Vektörleri:** İlerideki Swift/WatchKit ve Kotlin portları için `tests/core-test-vectors.json` ve otomatik doğrulama paketi (`2.270` toplam test).

---

## [v1.0.0] — 2026-12-25

- Modüler Türkçe RSVP hızlı okuma motoru (`ORP`, akıllı cümle/bölüm sonu yavaşlama eğrisi, kademeli ısınma, göz dinlendirme molası).
- Tamamen tarayıcı içi PDF, EPUB, DOCX ve TXT ayrıştırma; Türkçe hece/OCR onarımı, halüsinasyonsuz İçindekiler (TOC) algılama.
- 600 kelimelik sanal tam-metin ("Metin") görünümü, satır içi sayfa rozetleri, cümle bazlı yer imi ve `IndexedDB` kalıcı depolama (+ RAM tabanlı Gizli Belge Modu).
- 7 tema, 4 yazı tipi, önerilen odak renkleri (`★`), sıcak gece filtresi ve 1 dakikalık hız kalibrasyonu.
