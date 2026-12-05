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

## Yayına alma (tek seferlik kurulum)

1. **Hosting sitesi oluştur** (aynı projede ikinci site):
   ```bash
   npx firebase-tools hosting:sites:create odivon-school-admin --project odivonschool
   ```
2. **İlk deploy** (kendi bilgisayarınızdan):
   ```bash
   npm run build
   npx firebase-tools deploy --only hosting --project odivonschool
   ```
   Panel `https://adminschool.odivon.com` adresinde açılır (Cloudflare Workers; eski `odivon-school-admin.web.app` artık güncellenmiyor).
3. **Auth alan adı:** Firebase Console → Authentication → Settings → Authorized domains:
   `adminschool.odivon.com`.
4. **Özel alan adı (isteğe bağlı):** Hosting → `odivon-school-admin` sitesi → Add custom domain.
5. **Otomatik deploy:** Her `master` push'u build olduktan sonra otomatik yayınlanır
   (GitHub OIDC, anahtar dosyası yok). Bir kerelik olarak bu repo OIDC havuzuna eklenmelidir
   (Google Cloud Shell'de):
   ```bash
   # Mevcut koşulu görün
   gcloud iam workload-identity-pools providers describe github --location=global \
     --workload-identity-pool=github-actions --project=odivonschool --format="value(attributeCondition)"
   # Koşul yalnızca ana repoyu içeriyorsa admin reposunu ekleyin
   gcloud iam workload-identity-pools providers update-oidc github --location=global \
     --workload-identity-pool=github-actions --project=odivonschool \
     --attribute-condition="assertion.repository in ['dogangsn/OdivonSchool','dogangsn/OdivonSchoolAdmin']"
   # Bu reponun deploy servis hesabını kullanmasına izin verin
   gcloud iam service-accounts add-iam-policy-binding github-deploy@odivonschool.iam.gserviceaccount.com \
     --project=odivonschool --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/projects/85105551551/locations/global/workloadIdentityPools/github-actions/attribute.repository/dogangsn/OdivonSchoolAdmin"
   ```

## Notlar

- Kurallar ana repoda (`OdivonSchool/firestore.rules`) yaşar; bu repo kural deploy etmez.
- Ana uygulamadaki eski `/yonetim` ekranı kaldırıldı (2026-11-27); tüm yönetim işleri bu paneldedir.
- Soru üretme istemi `src/app/core/question-prompt.ts`, ana repodaki `scripts/question-prompt.js` ile aynı tutulmalı.
- Aktivite metrikleri `testAttempts` ve `gameResults` koleksiyonlarından, "son görülme"
  metrikleri `users.lastSeenAt` alanından hesaplanır (2026-10-29'dan itibaren tutuluyor).
