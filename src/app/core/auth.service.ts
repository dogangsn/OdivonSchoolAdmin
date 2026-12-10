import { Injectable, inject, signal } from '@angular/core';
import { idbClear } from './idb-cache';
import { Auth, User, onAuthStateChanged, signInWithEmailAndPassword, signOut } from '@angular/fire/auth';
import { Firestore, doc, getDoc, updateDoc } from '@angular/fire/firestore';
import { AppUser } from '../models/user';

export type AuthState = 'loading' | 'signed-out' | 'not-admin' | 'admin';

/**
 * Admin-only sign-in. Anyone can sign in to Firebase Auth, but the panel only
 * opens when users/{uid}.role === 'admin'; firestore.rules enforce the same
 * check on every read and write, so this is only the client gate.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private auth = inject(Auth);
  private firestore = inject(Firestore);

  state = signal<AuthState>('loading');
  me = signal<AppUser | null>(null);
  private ready!: Promise<void>;

  constructor() {
    let resolve!: () => void;
    this.ready = new Promise((r) => (resolve = r));
    onAuthStateChanged(this.auth, async (user) => {
      await this.load(user).catch(() => {});
      resolve();
    });
  }

  whenReady() {
    return this.ready;
  }

  /** Increases on every load; a slower, older load never overwrites a newer result. */
  private loadSeq = 0;
  /** In-flight profile load; signIn() and the auth listener share it instead of racing. */
  private inflight: { uid: string | null; promise: Promise<void> } | null = null;

  private load(user: User | null): Promise<void> {
    const uid = user?.uid ?? null;
    if (this.inflight && this.inflight.uid === uid) return this.inflight.promise;
    const promise = this.doLoad(user).finally(() => {
      if (this.inflight?.promise === promise) this.inflight = null;
    });
    this.inflight = { uid, promise };
    return promise;
  }

  private async doLoad(user: User | null) {
    const seq = ++this.loadSeq;
    if (!user) {
      this.me.set(null);
      this.state.set('signed-out');
      return;
    }
    let data: AppUser | null;
    try {
      data = await this.readProfile(user);
    } catch (e) {
      // Read failed (network, or Firestore not yet using the new sign-in token).
      // Leave a newer load alone; otherwise report the failure.
      if (seq !== this.loadSeq) return;
      console.error('Profil okunamadı', e);
      this.me.set(null);
      this.state.set('not-admin');
      throw e;
    }
    if (seq !== this.loadSeq) return;
    this.me.set(data);
    if (data?.role === 'admin') {
      this.state.set('admin');
      // Keep "son görülme" fresh for the owner too (rules whitelist this field).
      if (!data.lastSeenAt || Date.now() - data.lastSeenAt > 6 * 3600_000) {
        updateDoc(doc(this.firestore, `users/${user.uid}`), { lastSeenAt: Date.now() }).catch(() => {});
      }
    } else {
      this.state.set('not-admin');
    }
  }

  /**
   * users/{uid} read. Right after sign-in Firestore can briefly still send the
   * request without the new ID token and the rules answer permission-denied, so
   * retry once after refreshing the token.
   */
  private async readProfile(user: User): Promise<AppUser | null> {
    const ref = doc(this.firestore, `users/${user.uid}`);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch {
      await user.getIdToken(true).catch(() => {});
      await new Promise((r) => setTimeout(r, 400));
      snap = await getDoc(ref);
    }
    return snap.exists() ? ({ ...(snap.data() as AppUser), uid: user.uid } as AppUser) : null;
  }

  async signIn(email: string, password: string) {
    const cred = await signInWithEmailAndPassword(this.auth, email, password);
    await this.load(cred.user);
    return this.state();
  }

  async signOut() {
    // Cached lists (users, payments…) must not outlive the session on this browser.
    await idbClear();
    return signOut(this.auth);
  }
}
