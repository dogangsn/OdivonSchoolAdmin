import { Injectable, computed, inject, signal } from '@angular/core';
import {
  Firestore,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import { AuthService } from './auth.service';

/**
 * Canlı destek gelen kutusu. Kullanıcı mesajlarını ana sitedeki balon
 * Cloudflare Worker üzerinden yazar (OdivonSchool cloudflare/src/support.ts);
 * panel bunları canlı dinler ve cevabı doğrudan Firestore'a yazar.
 */
export interface SupportChat {
  id: string;
  uid: string | null;
  kind: 'guest' | 'member';
  name: string;
  email: string;
  role: string;
  plan: string;
  topic: string;
  status: 'open' | 'waiting' | 'closed';
  lastText: string;
  lastFrom: 'user' | 'admin';
  lastAt: number;
  adminSeenAt: number;
  userSeenAt: number;
  userStreak: number;
  pageUrl: string;
  userAgent: string;
  flagged: boolean;
  createdAt: number;
  closedAt: number | null;
}

export interface SupportMessage {
  id: string;
  from: 'user' | 'admin' | 'system';
  text: string;
  senderName: string;
  createdAt: number;
}

export const TOPIC_LABELS: Record<string, string> = {
  uyelik: 'Üyelik ve ödeme',
  teknik: 'Teknik sorun',
  okul: 'Öğretmen / okul lisansı',
  diger: 'Diğer',
};

const DAY = 24 * 3600 * 1000;
const CLEANUP_KEY = 'odivon-admin.supportCleanup';
const NOTIFY_KEY = 'odivon-admin.supportNotify';

/** Sohbette yönetici okumadığı kullanıcı mesajı var mı. */
export function isUnread(c: Pick<SupportChat, 'lastFrom' | 'lastAt' | 'adminSeenAt'>): boolean {
  return c.lastFrom === 'user' && c.lastAt > (c.adminSeenAt ?? 0);
}

@Injectable({ providedIn: 'root' })
export class SupportService {
  private firestore = inject(Firestore);
  private auth = inject(AuthService);

  readonly chats = signal<SupportChat[]>([]);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly enabled = signal(true);
  /** Şu an ekranda açık olan sohbet (bildirim ve okundu için). */
  readonly activeId = signal<string | null>(null);
  readonly notifyOn = signal(this.readNotify());

  /** Cevap bekleyen (son mesaj kullanıcıdan, kapatılmamış) sohbetler: yan menü rozeti. */
  readonly pending = computed(() => this.chats().filter((c) => c.status === 'open').length);
  readonly unreadCount = computed(() => this.chats().filter((c) => c.status !== 'closed' && isUnread(c)).length);

  private started = false;
  private lastSeen = new Map<string, number>();
  private heartbeat?: ReturnType<typeof setInterval>;
  private typingSent = 0;

  /** Kabuk (shell) açılınca bir kez çağrılır; tüm panel sayfalarında canlı kalır. */
  start(): void {
    if (this.started) return;
    this.started = true;
    const q = query(collection(this.firestore, 'supportChats'), orderBy('lastAt', 'desc'), limit(200));
    onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportChat, 'id'>) }));
        if (this.loaded()) this.announce(list);
        for (const c of list) this.lastSeen.set(c.id, c.lastAt);
        this.chats.set(list);
        this.loaded.set(true);
        this.error.set('');
        this.updateTitle();
      },
      (err) => {
        console.error('[support] dinleme hatası', err);
        this.error.set('Canlı destek kutusu okunamadı. Firestore kuralları yayınlandı mı?');
        this.loaded.set(true);
      },
    );
    onSnapshot(doc(this.firestore, 'supportSettings/public'), (s) => this.enabled.set(s.data()?.['enabled'] !== false), () => {});
    // Balondaki "çevrimiçi" yazısı: panel açık ve görünürken 2 dakikada bir.
    const beat = () => {
      if (document.visibilityState === 'visible') {
        setDoc(doc(this.firestore, 'supportSettings/public'), { adminOnlineAt: Date.now() }, { merge: true }).catch(() => {});
      }
    };
    beat();
    this.heartbeat = setInterval(beat, 2 * 60 * 1000);
    document.addEventListener('visibilitychange', beat);
    void this.cleanup();
  }

  /** Sekme başlığında okunmamış sayısı; sayfa değişince kabuk yeniden çağırır. */
  updateTitle(): void {
    const n = this.unreadCount();
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = n > 0 ? `(${n}) ${base}` : base;
  }

  /** Yeni kullanıcı mesajı geldiyse ses + tarayıcı bildirimi. */
  private announce(list: SupportChat[]): void {
    const fresh = list.filter((c) => c.lastFrom === 'user' && c.lastAt > (this.lastSeen.get(c.id) ?? 0));
    if (!fresh.length) return;
    const visibleChat = document.visibilityState === 'visible' ? this.activeId() : null;
    const others = fresh.filter((c) => c.id !== visibleChat);
    if (fresh.some((c) => c.id === visibleChat)) this.markSeen(visibleChat!);
    if (!others.length) return;
    this.beep();
    if (this.notifyOn() && 'Notification' in window && Notification.permission === 'granted') {
      const c = others[0];
      try {
        const n = new Notification(`💬 ${c.name || 'Ziyaretçi'}`, { body: c.lastText, tag: `support-${c.id}`, icon: '/favicon.ico' });
        n.onclick = () => {
          window.focus();
          location.assign(`/destek/${c.id}`);
        };
      } catch {
        /* bazı tarayıcılar yalnızca service worker ile izin verir */
      }
    }
  }

  private beep(): void {
    try {
      const ctx = new AudioContext();
      const play = (freq: number, at: number) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = freq;
        o.type = 'sine';
        g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + at);
        o.stop(ctx.currentTime + at + 0.3);
      };
      play(880, 0);
      play(1175, 0.16);
      setTimeout(() => ctx.close(), 800);
    } catch {
      /* ses izni yok */
    }
  }

  private readNotify(): boolean {
    try {
      return localStorage.getItem(NOTIFY_KEY) === '1';
    } catch {
      return false;
    }
  }

  async toggleNotify(): Promise<void> {
    if (this.notifyOn()) {
      this.notifyOn.set(false);
      localStorage.setItem(NOTIFY_KEY, '0');
      return;
    }
    if (!('Notification' in window)) throw new Error('Bu tarayıcı bildirimleri desteklemiyor.');
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Tarayıcı bildirim izni verilmedi.');
    this.notifyOn.set(true);
    localStorage.setItem(NOTIFY_KEY, '1');
  }

  /** Bir sohbetin mesajlarını canlı dinler; dönen fonksiyon dinlemeyi bırakır. */
  watchMessages(chatId: string, cb: (m: SupportMessage[]) => void): () => void {
    const q = query(collection(this.firestore, `supportChats/${chatId}/messages`), orderBy('createdAt'));
    return onSnapshot(
      q,
      (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportMessage, 'id'>) }))),
      () => cb([]),
    );
  }

  markSeen(chatId: string): void {
    const c = this.chats().find((x) => x.id === chatId);
    if (!c || !isUnread(c)) return;
    updateDoc(doc(this.firestore, `supportChats/${chatId}`), { adminSeenAt: Date.now() }).catch(() => {});
  }

  /** "Yazıyor…" göstergesi: en çok 4 saniyede bir yazılır. */
  typing(chatId: string): void {
    const now = Date.now();
    if (now - this.typingSent < 4000) return;
    this.typingSent = now;
    updateDoc(doc(this.firestore, `supportChats/${chatId}`), { adminTypingAt: now }).catch(() => {});
  }

  async reply(chatId: string, text: string): Promise<void> {
    const clean = text.trim().slice(0, 2000);
    if (!clean) return;
    const now = Date.now();
    const me = this.auth.me();
    const batch = writeBatch(this.firestore);
    batch.set(doc(collection(this.firestore, `supportChats/${chatId}/messages`)), {
      from: 'admin',
      text: clean,
      senderName: (me?.displayName || 'Odivon Destek').slice(0, 80),
      createdAt: now,
    });
    batch.update(doc(this.firestore, `supportChats/${chatId}`), {
      status: 'waiting',
      closedAt: null,
      lastText: clean.slice(0, 120),
      lastFrom: 'admin',
      lastAt: now,
      userStreak: 0,
      adminSeenAt: now,
      adminTypingAt: 0,
    });
    this.typingSent = 0;
    await batch.commit();
  }

  async setStatus(chatId: string, status: SupportChat['status']): Promise<void> {
    await updateDoc(doc(this.firestore, `supportChats/${chatId}`), {
      status,
      closedAt: status === 'closed' ? Date.now() : null,
      adminSeenAt: Date.now(),
    });
  }

  /** Misafirin IP'sini ya da üyenin hesabını engel listesine ekler ve sohbeti kapatır. */
  async block(chat: SupportChat): Promise<string> {
    const update: Record<string, unknown> = {};
    let what = '';
    if (chat.uid) {
      update['blockedUids'] = arrayUnion(chat.uid);
      what = 'Hesap';
    }
    const priv = await getDoc(doc(this.firestore, `supportPrivate/${chat.id}`));
    const ip = priv.data()?.['ip'];
    if (typeof ip === 'string' && ip) {
      update['blockedIps'] = arrayUnion(ip);
      what = what ? 'Hesap ve IP adresi' : 'IP adresi';
    }
    if (!what) throw new Error('Engellenecek bir bilgi bulunamadı.');
    await setDoc(doc(this.firestore, 'supportSettings/main'), update, { merge: true });
    await this.setStatus(chat.id, 'closed');
    return what;
  }

  async setEnabled(on: boolean): Promise<void> {
    await setDoc(doc(this.firestore, 'supportSettings/public'), { enabled: on }, { merge: true });
  }

  async remove(chatId: string): Promise<void> {
    const msgs = await getDocs(collection(this.firestore, `supportChats/${chatId}/messages`));
    for (let i = 0; i < msgs.docs.length; i += 400) {
      const batch = writeBatch(this.firestore);
      for (const d of msgs.docs.slice(i, i + 400)) batch.delete(d.ref);
      await batch.commit();
    }
    await deleteDoc(doc(this.firestore, `supportPrivate/${chatId}`)).catch(() => {});
    await deleteDoc(doc(this.firestore, `supportChats/${chatId}`));
  }

  /**
   * Saklama süresi (KVKK sayfası): son mesajdan 1 yıl sonra, misafir
   * sohbetleri 90 gün sonra silinir. Panel açıldığında günde bir kez çalışır.
   */
  private async cleanup(): Promise<void> {
    try {
      const last = Number(localStorage.getItem(CLEANUP_KEY) ?? 0);
      if (Date.now() - last < DAY) return;
      localStorage.setItem(CLEANUP_KEY, String(Date.now()));
      const now = Date.now();
      const old = await getDocs(
        query(collection(this.firestore, 'supportChats'), where('lastAt', '<', now - 90 * DAY), orderBy('lastAt'), limit(100)),
      );
      for (const d of old.docs) {
        const c = d.data() as SupportChat;
        if (c.kind === 'guest' || c.lastAt < now - 365 * DAY) await this.remove(d.id);
      }
    } catch (err) {
      console.warn('[support] temizlik atlandı', err);
    }
  }
}
