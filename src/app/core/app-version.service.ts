import { Injectable, inject, signal } from '@angular/core';
import { Auth, signOut } from '@angular/fire/auth';
import { APP_VERSION, BUILD_ID } from '../../environments/build-version';

/** Tarayıcıda en son çalışan build kimliği. */
const STORAGE_KEY = 'odv-admin-build';
/** Temizlikte korunan anahtarlar: tema tercihi ve Gemini API anahtarı. */
const PRESERVED_KEYS = ['odv-admin-theme', 'odivon_gemini_api_key'];
/** Yeni sürümden sonra giriş sayfasında gösterilecek bilgi notu. */
const NOTICE_KEY = 'odv-admin-updated';
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export interface RemoteVersion {
  version: string;
  build: string;
}

/**
 * Sürüm kontrolü.
 * - /version.json açılışta, 5 dakikada bir ve sekme öne geldiğinde okunur. Sunucuda farklı
 *   bir build varsa "Yeni sürüm yayınlandı" modalı açılır.
 * - "Şimdi güncelle": oturum kapatılır, çerezler/yerel depolama/önbellek temizlenir ve yeni
 *   paketle giriş sayfası açılır.
 * - Açılışta tarayıcıdaki build bu paketten farklıysa (ör. kullanıcı sayfayı kendisi yeniledi)
 *   aynı temizlik yapılır ve giriş sayfasına yönlendirilir.
 */
@Injectable({ providedIn: 'root' })
export class AppVersionService {
  private auth = inject(Auth);
  private started = false;
  private dismissedBuild: string | null = null;

  readonly version = APP_VERSION;
  readonly build = BUILD_ID;
  readonly available = signal<RemoteVersion | null>(null);
  readonly updating = signal(false);
  /** Giriş sayfasında "panel güncellendi" notu için. */
  readonly justUpdated = signal<string | null>(null);

  /** provideAppInitializer içinden, uygulama açılmadan önce çalışır. */
  async init(): Promise<void> {
    if (typeof window === 'undefined' || BUILD_ID === 'dev') return;
    const stored = read(STORAGE_KEY);
    if (stored && stored !== BUILD_ID) {
      await this.resetClientState();
      write(STORAGE_KEY, BUILD_ID);
      write(NOTICE_KEY, APP_VERSION);
      if (!location.pathname.startsWith('/giris')) {
        location.replace('/giris');
        await new Promise(() => {}); // yönlendirme bitene kadar uygulamayı başlatma
      }
    }
    write(STORAGE_KEY, BUILD_ID);
    const notice = read(NOTICE_KEY);
    if (notice) {
      this.justUpdated.set(notice);
      remove(NOTICE_KEY);
    }
    this.startPolling();
  }

  /** Sunucudaki sürümü okur; farklıysa modalı açar (force: "Daha sonra" denmiş olsa da). */
  async checkForUpdate(force = false): Promise<boolean> {
    const remote = await fetchRemote();
    if (!remote || remote.build === BUILD_ID) return false;
    if (force || remote.build !== this.dismissedBuild) this.available.set(remote);
    return true;
  }

  /** Oturumu kapatır, tarayıcı verisini temizler, yeni paketle giriş sayfasını açar. */
  async applyUpdate() {
    this.updating.set(true);
    const remote = this.available();
    await this.resetClientState();
    if (remote) {
      write(STORAGE_KEY, remote.build);
      write(NOTICE_KEY, remote.version);
    }
    location.replace(`/giris?v=${encodeURIComponent(remote?.build ?? Date.now().toString())}`);
  }

  postpone() {
    this.dismissedBuild = this.available()?.build ?? null;
    this.available.set(null);
  }

  private startPolling() {
    if (this.started) return;
    this.started = true;
    setInterval(() => void this.checkForUpdate(), CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.checkForUpdate();
    });
    void this.checkForUpdate();
  }

  private async resetClientState() {
    try {
      await this.auth.authStateReady();
      if (this.auth.currentUser) await signOut(this.auth);
    } catch {}

    const preserved = PRESERVED_KEYS.map((k) => [k, read(k)] as const);
    try {
      localStorage.clear();
    } catch {}
    for (const [k, v] of preserved) if (v !== null) write(k, v);
    try {
      sessionStorage.clear();
    } catch {}
    clearCookies();
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {}
  }
}

async function fetchRemote(): Promise<RemoteVersion | null> {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { version?: unknown; build?: unknown };
    const build = typeof body.build === 'string' && body.build ? body.build : null;
    if (!build) return null;
    return { version: typeof body.version === 'string' ? body.version : '', build };
  } catch {
    return null;
  }
}

function clearCookies() {
  const host = location.hostname;
  const domains = ['', host, `.${host}`];
  const parts = host.split('.');
  if (parts.length > 2) domains.push(`.${parts.slice(-2).join('.')}`);
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (!name) continue;
    for (const d of domains) {
      const domain = d ? `; domain=${d}` : '';
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {}
}
