import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import {
  Firestore,
  collection,
  deleteDoc,
  deleteField,
  documentId,
  doc,
  QueryConstraint,
  count,
  getAggregateFromServer,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  sum,
  updateDoc,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import { AppUser } from '../models/user';
import { SubscriptionEvent } from '../models/subscription';
import { TestCategory } from '../models/test-category';
import { TestAttempt } from '../models/test-attempt';
import { Question } from '../models/question';
import { Assignment, ClassProgress, Classroom, GameResult, Payment, Submission } from '../models/activity';
import { DAY_MS } from '../models/subscription';
import { idbClear, idbSet, idbGet } from './idb-cache';
import { Announcement } from '../models/announcement';
import { DuelHistoryEntry, DuelStats } from '../models/duel';
import { MobileActivity, MobileRelease, parseReleases } from '../models/mobile';
import { environment } from '../../environments/environment';

export interface AdminNote {
  text: string;
  updatedAt: number;
  byName: string;
}

export interface ActivityTotals {
  tests: number;
  questions: number;
  correct: number;
  games: number;
}

export interface OverviewActivity {
  now: number;
  cur: ActivityTotals;
  prev: ActivityTotals;
  testsDaily: { day: number; count: number }[];
  gamesDaily: { day: number; count: number }[];
  bySubject: { label: string; value: number }[];
}

export type UserPatch = { [K in keyof AppUser]?: AppUser[K] | null };

export interface CategoryPoolStat {
  categoryId: string;
  approved: number;
  draft: number;
}

interface CacheOptions {
  /** IndexedDB key: the list survives reloads and new tabs until `ttlMs` passes. */
  persist?: { key: string; ttlMs: number };
}

/** One cached collection: data + when it was loaded + loading flag. */
class Cache<T> {
  data;
  at = signal<number | null>(null);
  loading = signal(false);
  error = signal<string | null>(null);
  /** Set when the list came from the browser cache instead of Firestore. */
  fromCache = signal(false);
  private pending: Promise<T> | null = null;

  constructor(
    empty: T,
    private loader: () => Promise<T>,
    private opts: CacheOptions = {},
    private owner: () => string = () => ''
  ) {
    this.data = signal<T>(empty);
    const p = opts.persist;
    if (p) {
      // Local edits (data.update) are written back, so the stored copy stays in step.
      effect(() => {
        const data = this.data();
        const at = this.at();
        const owner = untracked(() => this.owner());
        if (at !== null && owner) idbSet(p.key, { at, owner, data });
      });
    }
  }

  /** Loads once; `force` reloads from Firestore. */
  load(force = false): Promise<T> {
    if (!force && this.at() !== null) return Promise.resolve(this.data());
    if (this.pending) return this.pending;
    this.loading.set(true);
    this.error.set(null);
    this.pending = (async () => {
      const p = this.opts.persist;
      if (!force && p) {
        const hit = await idbGet<T>(p.key);
        if (hit && hit.owner === this.owner() && Date.now() - hit.at < p.ttlMs) {
          this.data.set(hit.data);
          this.at.set(hit.at);
          this.fromCache.set(true);
          return hit.data;
        }
      }
      const d = await this.loader();
      this.data.set(d);
      this.at.set(Date.now());
      this.fromCache.set(false);
      return d;
    })()
      .catch((err) => {
        console.error(err);
        this.error.set(err?.message ?? 'Yüklenemedi');
        return this.data();
      })
      .finally(() => {
        this.loading.set(false);
        this.pending = null;
      });
    return this.pending;
  }
}

/**
 * Every Firestore read/write of the panel. It talks to the same Firebase
 * project as the main app (odivonschool); firestore.rules only let users with
 * role 'admin' read these collections.
 */
@Injectable({ providedIn: 'root' })
export class DataService {
  private fs = inject(Firestore);
  private auth = inject(Auth);

  /**
   * How far back activity (tests, games) is loaded, in days. Kept short by
   * default: every loaded test or game is one Firestore read. Longer windows
   * are loaded only when the admin picks them.
   */
  activityDays = signal(7);
  /** Most documents one activity list loads (cost cap). */
  readonly activityLimit = 2000;

  private uid = () => this.auth.currentUser?.uid ?? '';

  /** Users: one read per user, so the list is kept in the browser for 15 minutes. */
  users = new Cache<AppUser[]>(
    [],
    async () => {
      const snap = await getDocs(collection(this.fs, 'users'));
      return snap.docs.map((d) => ({ ...(d.data() as AppUser), uid: d.id }));
    },
    { persist: { key: 'users', ttlMs: 15 * 60_000 } },
    this.uid
  );

  /** Categories change rarely: kept for 12 hours. */
  categories = new Cache<TestCategory[]>(
    [],
    async () => {
      const snap = await getDocs(collection(this.fs, 'categories'));
      return snap.docs
        .map((d) => ({ ...(d.data() as TestCategory), id: d.id }))
        .sort((a, b) => a.level.localeCompare(b.level) || a.subject.localeCompare(b.subject, 'tr') || (a.order ?? 0) - (b.order ?? 0));
    },
    { persist: { key: 'categories', ttlMs: 12 * 3600_000 } },
    this.uid
  );

  payments = new Cache<Payment[]>(
    [],
    async () => {
      const snap = await getDocs(query(collection(this.fs, 'payments'), orderBy('createdAt', 'desc'), limit(500)));
      return snap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }));
    },
    { persist: { key: 'payments', ttlMs: 15 * 60_000 } },
    this.uid
  );

  /** Son duyurular (Bildirimler sayfası). */
  announcements = new Cache<Announcement[]>([], async () => {
    const snap = await getDocs(query(collection(this.fs, 'announcements'), orderBy('createdAt', 'desc'), limit(50)));
    return snap.docs.map((d) => ({ ...(d.data() as Announcement), id: d.id }));
  });

  /**
   * Duyuru yayınlar: zilde hemen görünür; `push` ise Worker tarayıcı
   * bildirimini de gönderir (ana repo cloudflare/src/push.ts).
   */
  async publishAnnouncement(input: Omit<Announcement, 'id' | 'createdAt' | 'pushStatus'>, push: boolean): Promise<Announcement> {
    const ref = doc(collection(this.fs, 'announcements'));
    const data: Omit<Announcement, 'id'> = {
      title: input.title,
      body: input.body,
      link: input.link || null,
      audience: input.audience,
      level: input.level || null,
      grade: input.grade ?? null,
      createdAt: Date.now(),
      createdBy: input.createdBy ?? '',
      pushStatus: push ? 'pending' : 'off',
    };
    await setDoc(ref, data);
    const saved = { ...data, id: ref.id };
    this.announcements.data.update((list) => [saved, ...list]);
    if (push) this.kickPush();
    return saved;
  }

  async deleteAnnouncement(id: string): Promise<void> {
    await deleteDoc(doc(this.fs, `announcements/${id}`));
    this.announcements.data.update((list) => list.filter((a) => a.id !== id));
  }

  /** Bekleyen bildirimleri hemen göndert; olmazsa Worker cron'u 15 dk içinde alır. */
  kickPush(): void {
    fetch(`${environment.appUrl}/api/bildirimTetikle`, { method: 'POST' }).catch(() => undefined);
  }

  /** Newest events, one page; older pages come with `moreEvents()`. */
  readonly eventsPage = 100;
  eventsDone = signal(false);
  events = new Cache<SubscriptionEvent[]>([], async () => {
    const snap = await getDocs(query(collection(this.fs, 'subscriptionEvents'), orderBy('at', 'desc'), limit(this.eventsPage)));
    this.eventsDone.set(snap.size < this.eventsPage);
    return snap.docs.map((d) => ({ ...(d.data() as SubscriptionEvent), id: d.id }));
  });

  async moreEvents(): Promise<void> {
    const list = this.events.data();
    const last = list[list.length - 1];
    if (!last || this.eventsDone()) return;
    const snap = await getDocs(
      query(collection(this.fs, 'subscriptionEvents'), orderBy('at', 'desc'), startAfter(last.at), limit(this.eventsPage))
    );
    this.eventsDone.set(snap.size < this.eventsPage);
    const have = new Set(list.map((e) => e.id));
    const more = snap.docs.filter((d) => !have.has(d.id)).map((d) => ({ ...(d.data() as SubscriptionEvent), id: d.id }));
    this.events.data.update((l) => [...l, ...more]);
  }

  attempts = new Cache<TestAttempt[]>([], async () => {
    const since = Date.now() - this.activityDays() * DAY_MS;
    const snap = await getDocs(
      query(collection(this.fs, 'testAttempts'), where('startedAt', '>=', since), orderBy('startedAt', 'desc'), limit(this.activityLimit))
    );
    return snap.docs.map((d) => ({ ...(d.data() as TestAttempt), id: d.id }));
  });

  games = new Cache<GameResult[]>([], async () => {
    const since = Date.now() - this.activityDays() * DAY_MS;
    const snap = await getDocs(
      query(collection(this.fs, 'gameResults'), where('createdAt', '>=', since), orderBy('createdAt', 'desc'), limit(this.activityLimit))
    );
    return snap.docs.map((d) => ({ ...(d.data() as GameResult), id: d.id }));
  });

  classes = new Cache<Classroom[]>(
    [],
    async () => {
      const snap = await getDocs(collection(this.fs, 'classes'));
      return snap.docs.map((d) => ({ ...(d.data() as Classroom), id: d.id })).sort((a, b) => b.createdAt - a.createdAt);
    },
    { persist: { key: 'classes', ttlMs: 30 * 60_000 } },
    this.uid
  );

  /**
   * Düello oyuncuları (duelStats, oyuncu başına tek belge; Worker yazar).
   * En çok oynayan 500 oyuncu okunur ve 15 dk tarayıcıda tutulur.
   */
  readonly duelLimit = 500;
  duelStats = new Cache<{ players: DuelStats[]; total: number }>(
    { players: [], total: 0 },
    async () => {
      const ref = collection(this.fs, 'duelStats');
      const [snap, total] = await Promise.all([
        getDocs(query(ref, orderBy('played', 'desc'), limit(this.duelLimit))),
        getCountFromServer(query(ref, where('played', '>', 0))).then((c) => c.data().count).catch(() => 0),
      ]);
      const players = snap.docs.map((d) => ({ ...(d.data() as DuelStats), uid: d.id }));
      return { players, total: Math.max(total, players.length) };
    },
    { persist: { key: 'duelStats', ttlMs: 15 * 60_000 } },
    this.uid
  );

  /** Mobil sayfasının dönemi (gün). Her gün iki sayım sorgusu demektir. */
  mobileDays = signal(7);

  /**
   * Mobil uygulamada biten test ve oyunlar (belgede `client: 'mobile'`).
   * Yalnızca sayım sorguları: belge okunmaz. client+tarih indeksi gerekir.
   */
  mobileActivity = new Cache<MobileActivity | null>(null, async () => {
    const days = this.mobileDays();
    const now = Date.now();
    const mobile = where('client', '==', 'mobile');
    const [tests, games] = await Promise.all([
      this.dailyCounts('testAttempts', days, now, mobile),
      this.dailyCounts('gameResults', days, now, mobile),
    ]);
    const from = tests[0].day;
    const [allTests, allGames] = await Promise.all([
      getCountFromServer(query(collection(this.fs, 'testAttempts'), where('startedAt', '>=', from), where('startedAt', '<=', now))),
      getCountFromServer(query(collection(this.fs, 'gameResults'), where('createdAt', '>=', from), where('createdAt', '<=', now))),
    ]);
    return { tests, games, allTests: allTests.data().count, allGames: allGames.data().count };
  });

  setMobileDays(days: number) {
    this.mobileDays.set(days);
    return this.mobileActivity.load(true);
  }

  /** APK sürümleri ve indirme sayıları (GitHub, Firestore okuması yok). 1 saat saklanır. */
  mobileReleases = new Cache<MobileRelease[]>(
    [],
    async () => {
      const all: unknown[] = [];
      for (let page = 1; page <= 5; page++) {
        const res = await fetch(`https://api.github.com/repos/${environment.mobileRepo}/releases?per_page=100&page=${page}`);
        if (!res.ok) throw new Error(`GitHub ${res.status}`);
        const rows = (await res.json()) as unknown[];
        all.push(...rows);
        if (rows.length < 100) break;
      }
      return parseReleases(all);
    },
    { persist: { key: 'mobileReleases', ttlMs: 3600_000 } },
    this.uid
  );

  /** Changes the activity window; reloads only when it actually changed. */
  setActivityDays(days: number, force = false) {
    if (!force && days === this.activityDays() && this.attempts.at() !== null) return Promise.resolve([this.attempts.data(), this.games.data()]);
    this.activityDays.set(days);
    return Promise.all([this.attempts.load(true), this.games.load(true)]);
  }

  /** True when an activity list hit the cost cap (older items are missing). */
  activityCapped = () => this.attempts.data().length >= this.activityLimit || this.games.data().length >= this.activityLimit;

  /** Forget everything kept in the browser (sign-out). */
  clearLocalCache() {
    return idbClear();
  }

  // ---- Aggregations: a count/sum costs 1 read per 1000 matched index entries ----

  /** Tests (count, questions, correct) and games (count) between `from` and `to`. */
  async activityTotals(from: number, to: number): Promise<ActivityTotals> {
    const [a, g] = await Promise.all([
      getAggregateFromServer(
        query(collection(this.fs, 'testAttempts'), where('startedAt', '>', from), where('startedAt', '<=', to)),
        { n: count(), q: sum('totalCount'), c: sum('correctCount') }
      ),
      getCountFromServer(query(collection(this.fs, 'gameResults'), where('createdAt', '>', from), where('createdAt', '<=', to))),
    ]);
    const d = a.data();
    return { tests: d.n, questions: d.q ?? 0, correct: d.c ?? 0, games: g.data().count };
  }

  /** Count of docs per day for the last `days` days (one count query per day). */
  async dailyCounts(col: 'testAttempts' | 'gameResults', days: number, now = Date.now(), ...extra: QueryConstraint[]): Promise<{ day: number; count: number }[]> {
    const field = col === 'testAttempts' ? 'startedAt' : 'createdAt';
    const end = new Date(now);
    end.setHours(0, 0, 0, 0);
    const starts = Array.from({ length: days }, (_, i) => end.getTime() - (days - 1 - i) * DAY_MS);
    return Promise.all(
      starts.map(async (start) => {
        const c = await getCountFromServer(
          query(collection(this.fs, col), ...extra, where(field, '>=', start), where(field, '<', start + DAY_MS))
        );
        return { day: start, count: c.data().count };
      })
    );
  }

  /** Tests per subject since `from` (needs index testAttempts subject+startedAt). */
  async testsBySubject(subjects: string[], from: number): Promise<{ label: string; value: number }[]> {
    const rows = await Promise.all(
      subjects.map(async (subject) => {
        const c = await getCountFromServer(
          query(collection(this.fs, 'testAttempts'), where('subject', '==', subject), where('startedAt', '>', from))
        );
        return { label: subject, value: c.data().count };
      })
    );
    return rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  }

  /**
   * Genel Bakış activity numbers, all from aggregation queries (~70 reads in
   * total instead of every test and game of 60 days). Kept for 10 minutes.
   */
  overview = new Cache<OverviewActivity | null>(
    null,
    async () => {
      const now = Date.now();
      const cats = await this.categories.load();
      const subjects = [...new Set(cats.map((c) => c.subject).filter(Boolean))];
      const [cur, prev, testsDaily, gamesDaily, bySubject] = await Promise.all([
        this.activityTotals(now - 30 * DAY_MS, now),
        this.activityTotals(now - 60 * DAY_MS, now - 30 * DAY_MS),
        this.dailyCounts('testAttempts', 30, now),
        this.dailyCounts('gameResults', 30, now),
        this.testsBySubject(subjects, now - 30 * DAY_MS).catch((e) => (console.warn('[index eksik] testAttempts subject+startedAt', e), [])),
      ]);
      return { now, cur, prev, testsDaily, gamesDaily, bySubject };
    },
    { persist: { key: 'overview', ttlMs: 10 * 60_000 } },
    this.uid
  );

  /**
   * Tests and games of a set of users (a class or a school) since `since`.
   * Uses `in` (30 uids per query) + date filter, so only their activity is read.
   */
  async activityForUsers(uids: string[], since: number): Promise<{ attempts: TestAttempt[]; games: GameResult[] }> {
    const ids = [...new Set(uids)];
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
    const run = async <T>(col: string, field: string) => {
      const parts = await Promise.all(
        chunks.map(async (chunk) => {
          const snap = await getDocs(
            query(collection(this.fs, col), where('userId', 'in', chunk), where(field, '>=', since), orderBy(field, 'desc'), limit(1000))
          );
          return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
        })
      );
      return parts.flat();
    };
    const [attempts, games] = await Promise.all([run<TestAttempt>('testAttempts', 'startedAt'), run<GameResult>('gameResults', 'createdAt')]);
    return { attempts, games };
  }

  // ---- One user ----

  async user(uid: string): Promise<AppUser | null> {
    const snap = await getDoc(doc(this.fs, `users/${uid}`));
    return snap.exists() ? { ...(snap.data() as AppUser), uid } : null;
  }

  async eventsForUser(uid: string): Promise<SubscriptionEvent[]> {
    const docs = await this.newest('subscriptionEvents', where('uid', '==', uid), 'at', 200);
    return docs.map((d) => ({ ...(d.data() as SubscriptionEvent), id: d.id })).sort((a, b) => b.at - a.at);
  }

  async attemptsForUser(uid: string): Promise<TestAttempt[]> {
    const docs = await this.newest('testAttempts', where('userId', '==', uid), 'startedAt', 300);
    return docs.map((d) => ({ ...(d.data() as TestAttempt), id: d.id })).sort((a, b) => b.startedAt - a.startedAt);
  }

  async gamesForUser(uid: string): Promise<GameResult[]> {
    const docs = await this.newest('gameResults', where('userId', '==', uid), 'createdAt', 300);
    return docs.map((d) => ({ ...(d.data() as GameResult), id: d.id })).sort((a, b) => b.createdAt - a.createdAt);
  }

  async paymentsForUser(uid: string): Promise<Payment[]> {
    const docs = await this.newest('payments', where('uid', '==', uid), 'createdAt', 100);
    return docs.map((d) => ({ ...(d.data() as Payment), id: d.id })).sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Newest `max` docs of one user, via a composite index (field + orderBy).
   * If the index is not deployed yet, falls back to an unordered capped read.
   */
  private async newest(col: string, filter: QueryConstraint, field: string, max: number) {
    const ref = collection(this.fs, col);
    try {
      return (await getDocs(query(ref, filter, orderBy(field, 'desc'), limit(max)))).docs;
    } catch (e: any) {
      if (e?.code !== 'failed-precondition') throw e;
      console.warn(`[index eksik] ${col}: ${field} sıralaması için bileşik indeks deploy edilmeli`, e);
      return (await getDocs(query(ref, filter, limit(max)))).docs;
    }
  }

  async duelStatsFor(uid: string): Promise<DuelStats | null> {
    const snap = await getDoc(doc(this.fs, `duelStats/${uid}`));
    return snap.exists() ? ({ ...(snap.data() as DuelStats), uid }) : null;
  }

  /** Son 50 düello (tek alan sıralaması, bileşik indeks gerekmez). */
  async duelHistoryFor(uid: string): Promise<DuelHistoryEntry[]> {
    const snap = await getDocs(query(collection(this.fs, `users/${uid}/duelHistory`), orderBy('at', 'desc'), limit(50)));
    return snap.docs.map((d) => ({ ...(d.data() as DuelHistoryEntry), matchId: d.id }));
  }

  async noteFor(uid: string): Promise<AdminNote | null> {
    const snap = await getDoc(doc(this.fs, `adminNotes/${uid}`));
    return snap.exists() ? (snap.data() as AdminNote) : null;
  }

  async saveNote(uid: string, text: string): Promise<void> {
    await setDoc(doc(this.fs, `adminNotes/${uid}`), {
      text: text.slice(0, 4000),
      updatedAt: Date.now(),
      byName: this.myName(),
    });
  }

  /** Writes one subscriptionEvents line for an action done elsewhere (e.g. a Cloud Function). */
  async logEvent(user: Pick<AppUser, 'uid' | 'email'>, type: SubscriptionEvent['type'], summary: string): Promise<void> {
    const ev = {
      uid: user.uid,
      email: user.email ?? '',
      type,
      summary: summary.slice(0, 300),
      byUid: this.auth.currentUser?.uid ?? '',
      byName: this.myName(),
      at: Date.now(),
    };
    const evRef = doc(collection(this.fs, 'subscriptionEvents'));
    await setDoc(evRef, ev);
    this.events.data.update((l) => [{ ...ev, id: evRef.id } as SubscriptionEvent, ...l]);
  }

  /** Sets emailConfirmed on many users at once and writes one summary event. */
  async confirmEmails(users: Pick<AppUser, 'uid'>[]): Promise<number> {
    for (let i = 0; i < users.length; i += 450) {
      const batch = writeBatch(this.fs);
      for (const u of users.slice(i, i + 450)) batch.update(doc(this.fs, `users/${u.uid}`), { emailConfirmed: true });
      await batch.commit();
    }
    const ids = new Set(users.map((u) => u.uid));
    this.users.data.update((list) => list.map((u) => (ids.has(u.uid) ? { ...u, emailConfirmed: true } : u)));
    await this.logEvent({ uid: 'all', email: '' }, 'email', `Toplu e-posta onayı: ${users.length} hesap onaylandı`).catch(() => {});
    return users.length;
  }

  /** Updates a user and writes one subscriptionEvents line in the same batch. */
  async updateUser(
    user: Pick<AppUser, 'uid' | 'email'>,
    patch: UserPatch,
    event: { type: SubscriptionEvent['type']; summary: string }
  ): Promise<void> {
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) data[key] = value === null ? deleteField() : value;
    const batch = writeBatch(this.fs);
    batch.update(doc(this.fs, `users/${user.uid}`), data);
    const ev = {
      uid: user.uid,
      email: user.email ?? '',
      type: event.type,
      summary: event.summary.slice(0, 300),
      byUid: this.auth.currentUser?.uid ?? '',
      byName: this.myName(),
      at: Date.now(),
    };
    const evRef = doc(collection(this.fs, 'subscriptionEvents'));
    batch.set(evRef, ev);
    await batch.commit();

    // Keep the cached lists in step without reloading everything.
    this.users.data.update((list) =>
      list.map((u) => {
        if (u.uid !== user.uid) return u;
        const next: any = { ...u };
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) delete next[k];
          else next[k] = v;
        }
        return next;
      })
    );
    this.events.data.update((l) => [{ ...ev, id: evRef.id } as SubscriptionEvent, ...l]);
  }

  /**
   * Kalıcı silme: users/{uid} profili ve yöneticinin silebildiği tüm kişisel
   * kayıtlar (test denemeleri, oyun sonuçları, deneme sınavı sonuçları, okul
   * koltuğu, yönetici notu) geri alınamaz şekilde silinir. Ödemeler muhasebe
   * kaydı olduğu için tutulur; silme işlemi subscriptionEvents'e yazılır.
   * Firebase Authentication hesabı istemciden silinemez (Admin SDK gerekir).
   */
  async deleteUserPermanently(user: Pick<AppUser, 'uid' | 'email' | 'displayName'>): Promise<{ docs: number }> {
    const uid = user.uid;
    const refs = [doc(this.fs, `adminNotes/${uid}`), doc(this.fs, `schoolSeats/${uid}`)];
    const byField = async (col: string, field: string) =>
      (await getDocs(query(collection(this.fs, col), where(field, '==', uid)))).docs.map((d) => d.ref);
    const [attempts, games, mocks] = await Promise.all([
      byField('testAttempts', 'userId'),
      byField('gameResults', 'userId'),
      byField('mockResults', 'uid'),
    ]);
    refs.push(...attempts, ...games, ...mocks);

    // Related records first, profile last: if something fails midway the user is still listed and can be retried.
    for (let i = 0; i < refs.length; i += 450) {
      const batch = writeBatch(this.fs);
      for (const r of refs.slice(i, i + 450)) batch.delete(r);
      await batch.commit();
    }
    const ev = {
      uid,
      email: user.email ?? '',
      type: 'delete' as const,
      summary: `Hesap kalıcı olarak silindi: ${user.displayName || user.email || uid}`.slice(0, 300),
      byUid: this.auth.currentUser?.uid ?? '',
      byName: this.myName(),
      at: Date.now(),
    };
    const evRef = doc(collection(this.fs, 'subscriptionEvents'));
    const batch = writeBatch(this.fs);
    batch.delete(doc(this.fs, `users/${uid}`));
    batch.set(evRef, ev);
    await batch.commit();

    this.users.data.update((list) => list.filter((u) => u.uid !== uid));
    this.attempts.data.update((list) => list.filter((a) => a.userId !== uid));
    this.games.data.update((list) => list.filter((g) => g.userId !== uid));
    this.events.data.update((l) => [{ ...ev, id: evRef.id } as SubscriptionEvent, ...l]);
    return { docs: refs.length + 1 };
  }

  /** Members of one class (count aggregation, 1 read). */
  async memberCount(classId: string): Promise<number> {
    return (await getCountFromServer(collection(this.fs, `classes/${classId}/members`))).data().count;
  }

  async members(classId: string): Promise<{ uid: string; displayName: string; joinedAt: number }[]> {
    const snap = await getDocs(collection(this.fs, `classes/${classId}/members`));
    return snap.docs.map((d) => d.data() as any).sort((a, b) => (a.displayName ?? '').localeCompare(b.displayName ?? '', 'tr'));
  }

  async classProgress(classId: string): Promise<ClassProgress[]> {
    const snap = await getDocs(collection(this.fs, `classes/${classId}/progress`));
    return snap.docs.map((d) => ({ ...(d.data() as ClassProgress), uid: d.id }));
  }

  async assignments(classId: string): Promise<Assignment[]> {
    const snap = await getDocs(collection(this.fs, `classes/${classId}/assignments`));
    return snap.docs.map((d) => ({ ...(d.data() as Assignment), id: d.id })).sort((a, b) => b.createdAt - a.createdAt);
  }

  async submissions(classId: string, assignmentId: string): Promise<Submission[]> {
    const snap = await getDocs(collection(this.fs, `classes/${classId}/assignments/${assignmentId}/submissions`));
    return snap.docs.map((d) => ({ ...(d.data() as Submission), uid: d.id }));
  }

  /** Questions by id (Firestore `in` takes 30 at a time). */
  async questionsByIds(ids: string[]): Promise<Question[]> {
    const out: Question[] = [];
    for (let i = 0; i < ids.length; i += 30) {
      const chunk = ids.slice(i, i + 30);
      const snap = await getDocs(query(collection(this.fs, 'questions'), where(documentId(), 'in', chunk)));
      out.push(...snap.docs.map((d) => ({ ...(d.data() as Question), id: d.id })));
    }
    return out;
  }

  // ---- Question pool ----

  poolStatsCache = signal<{ at: number; stats: CategoryPoolStat[] } | null>(null);

  async poolTotals(): Promise<{ approved: number; draft: number; rejected: number; teacherDrafts: number }> {
    const ref = collection(this.fs, 'questions');
    const c = async (...filters: [string, string][]) =>
      (await getCountFromServer(query(ref, ...filters.map(([f, v]) => where(f, '==', v))))).data().count;
    const [approved, draft, rejected, teacherDrafts] = await Promise.all([
      c(['reviewStatus', 'approved']),
      c(['reviewStatus', 'draft']),
      c(['reviewStatus', 'rejected']),
      c(['reviewStatus', 'draft'], ['source', 'teacher']),
    ]);
    return { approved, draft, rejected, teacherDrafts };
  }

  async poolStats(categories: TestCategory[]): Promise<CategoryPoolStat[]> {
    const ref = collection(this.fs, 'questions');
    const count = async (categoryId: string, status: string) =>
      (await getCountFromServer(query(ref, where('categoryId', '==', categoryId), where('reviewStatus', '==', status)))).data()
        .count;
    const results: CategoryPoolStat[] = [];
    const queue = categories.slice();
    const workers = Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const c = queue.shift()!;
        const [approved, draft] = await Promise.all([count(c.id, 'approved'), count(c.id, 'draft')]);
        results.push({ categoryId: c.id, approved, draft });
      }
    });
    await Promise.all(workers);
    this.poolStatsCache.set({ at: Date.now(), stats: results });
    return results;
  }

  async drafts(opts: { categoryId?: string; source?: string; max?: number } = {}): Promise<Question[]> {
    const filters = [where('reviewStatus', '==', 'draft')];
    if (opts.categoryId) filters.push(where('categoryId', '==', opts.categoryId));
    if (opts.source) filters.push(where('source', '==', opts.source));
    const snap = await getDocs(query(collection(this.fs, 'questions'), ...filters, limit(opts.max ?? 200)));
    return snap.docs.map((d) => ({ ...(d.data() as Question), id: d.id })).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  async questionsInCategory(categoryId: string): Promise<Question[]> {
    const snap = await getDocs(query(collection(this.fs, 'questions'), where('categoryId', '==', categoryId), limit(500)));
    return snap.docs.map((d) => ({ ...(d.data() as Question), id: d.id })).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  setQuestionStatus(id: string, reviewStatus: Question['reviewStatus']) {
    return updateDoc(doc(this.fs, `questions/${id}`), { reviewStatus });
  }

  updateQuestion(id: string, updates: Partial<Question>) {
    return updateDoc(doc(this.fs, `questions/${id}`), updates as any);
  }

  /**
   * Approves questions and writes one "Havuza yeni soru eklendi" notice per
   * konu (poolUpdates), the same way the main app's approval screen does.
   */
  async approve(questions: Question[]): Promise<void> {
    if (!questions.length) return;
    const cats = new Map(this.categories.data().map((c) => [c.id, c]));
    const counts = new Map<string, number>();
    const now = Date.now();
    for (let i = 0; i < questions.length; i += 400) {
      const batch = writeBatch(this.fs);
      for (const q of questions.slice(i, i + 400)) {
        batch.update(doc(this.fs, `questions/${q.id}`), { reviewStatus: 'approved' });
        counts.set(q.categoryId, (counts.get(q.categoryId) ?? 0) + 1);
      }
      await batch.commit();
    }
    const batch = writeBatch(this.fs);
    for (const [categoryId, count] of counts) {
      const cat = cats.get(categoryId);
      if (!cat) continue;
      batch.set(doc(collection(this.fs, 'poolUpdates')), {
        level: cat.level,
        grades: cat.grades ?? [],
        categoryId,
        subject: cat.subject,
        topic: cat.topic,
        count,
        createdAt: now,
        // Öğrencilere tarayıcı bildirimi (Worker gönderir, öğrenci başına tek mesaj).
        pushStatus: 'pending',
      });
    }
    await batch
      .commit()
      .then(() => this.kickPush())
      .catch((e) => console.warn('poolUpdates', e));
  }

  deleteQuestion(id: string) {
    return deleteDoc(doc(this.fs, `questions/${id}`));
  }

  private myName() {
    const me = this.auth.currentUser;
    return me?.displayName || me?.email || 'Yönetici';
  }
}
