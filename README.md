# Odivon School · Admin Console

Odivon School'un sahibi için ayrı yönetim paneli. Ana uygulamayla **aynı Firebase
projesini** (`odivonschool`) kullanır; ayrı bir backend yoktur. Tüm okuma/yazma
yetkisi ana repodaki `firestore.rules` ile korunur: yalnızca `users/{uid}.role == 'admin'`
olan hesaplar giriş yapabilir ve veri görebilir.

Angular 20 (standalone + signals) · Tailwind CSS 4 · @angular/fire · Odivon tasarım sistemi.

## Ekranlar

| Sayfa | İçerik |
| --- | --- |
| Genel Bakış | Kullanıcı, aktif kullanıcı, MRR, 30 günlük tahsilat; büyüme grafiği, plan/rol dağılımı, kullanım, uyarılar (deneme bitiyor, süresi geçmiş, onay bekleyen öğretmen), son kayıt/ödeme/işlemler |
| Aktivite ve Kullanım | 7/30/90 gün: günlük aktif öğrenen, test ve oyun grafikleri, derse göre başarı, kademe, oyun türleri, gün × saat ısı haritası, en aktif kullanıcılar, kaybedilme riski |
| Mobil Uygulama | Uygulamayı açan kullanıcılar (`users.mobile`), sürüm ve platform dağılımı, mobilde çözülen test/oyun (`client: 'mobile'`, yalnızca sayım sorgusu), GitHub'dan APK indirmeleri, CSV |
| Kullanıcılar | Arama, rol/durum/plan/kademe/aktivite filtreleri, sıralama, sayfalama, CSV |
| Kullanıcı detayı | Profil, test/oyun/ödeme/geçmiş sekmeleri, derse göre başarı, abonelik yönetimi (plan, uzatma, deneme, iptal), rol, öğretmen onayı, askıya alma, yönetici notu |
| Okullar ve Sınıflar | Öğretmen okullarına göre gruplama, öğretmen onayı, sınıflar ve üye sayıları, sınıf üyeleri |
| Abonelikler | MRR/ARR, ARPU, kayıp oranı, plan/dönem/kaynak dağılımı, yenileme takvimi |
| Ödemeler | PayTR siparişleri, günlük/aylık tahsilat, başarı oranı, paket ve durum dağılımı, CSV |
| Soru Havuzu | Kademe bazında kapsam, konu başına onaylı/taslak sayısı (hedef 10), konudaki soruları düzenleme, benzer soru uyarısı |
| Soru Onayı | Gemini ile soru üretme (API anahtarı tarayıcıda), taslakları onaylama/reddetme/düzenleme, seçili ya da tüm taslakları onaylama (öğrencilere "yeni soru" bildirimi yazılır) |
| İşlem Kayıtları | `subscriptionEvents` akışı, filtre ve CSV |

## Geliştirme

```bash
npm install
npm start          # http://localhost:4200
npm run build      # dist/OdivonSchoolAdmin/browser
```

`localhost` Firebase Auth'ta varsayılan olarak izinlidir; yönetici hesabınızla giriş yapın.

## Yayına alma (Cloudflare Workers)

Panel `https://adminschool.odivon.com` adresinde, Cloudflare Workers'ta (yalnızca statik
dosyalar, `wrangler.jsonc`) yayınlanır. Her `master` push'u build olduktan sonra
`.github/workflows/ci.yml` tarafından `wrangler deploy` ile otomatik yayınlanır.

- GitHub secret'ları: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
- Alan adı `wrangler.jsonc` içindeki `routes` ile bağlıdır (DNS Cloudflare'de).
- Firebase Console → Authentication → Settings → Authorized domains: `adminschool.odivon.com`.
- Elle yayın: `npm run build && npx wrangler deploy`.

## Notlar

- Kurallar ana repoda (`OdivonSchool/firestore.rules`) yaşar; bu repo kural deploy etmez.
- Ana uygulamadaki eski `/yonetim` ekranı kaldırıldı (2026-11-27); tüm yönetim işleri bu paneldedir.
- Soru üretme istemi `src/app/core/question-prompt.ts`, ana repodaki `scripts/question-prompt.js` ile aynı tutulmalı.
- Aktivite metrikleri `testAttempts` ve `gameResults` koleksiyonlarından, "son görülme"
  metrikleri `users.lastSeenAt` alanından hesaplanır (2026-10-29'dan itibaren tutuluyor).
