import { Injectable, inject, signal } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { AppUser, isStudentAccountEmail } from '../models/user';
import { DataService } from './data.service';

/** Same cutoff as the main app (auth.ts): older accounts never had to verify. */
export const EMAIL_VERIFICATION_CUTOFF = Date.parse('2026-10-25T01:00:00Z');

export type EmailState = 'verified' | 'pending' | 'exempt' | 'unknown';

/**
 * E-posta doğrulama durumu Firebase Auth hesabında tutulur; panel bunu
 * ana uygulamadaki yönetici Cloud Function'ları (functions/src/adminEmail.ts)
 * üzerinden okur ve değiştirir.
 */
@Injectable({ providedIn: 'root' })
export class EmailVerificationService {
  private fns = inject(Functions);
  private data = inject(DataService);

  verified = signal<Record<string, boolean> | null>(null);
  loading = signal(false);
  error = signal('');
  busy = signal<string | null>(null); // uid or 'all'

  private call<T = any>(name: string, payload: unknown = {}) {
    return httpsCallable<unknown, T>(this.fns, name, { timeout: 540_000 })(payload).then((r) => r.data);
  }

  async load(force = false) {
    if (this.loading() || (this.verified() && !force)) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const res = await this.call<{ verified: Record<string, boolean> }>('adminEmailStatus');
      this.verified.set(res.verified);
    } catch (err) {
      this.error.set(message(err));
    } finally {
      this.loading.set(false);
    }
  }

  state(u: AppUser): EmailState {
    const v = this.verified()?.[u.uid];
    if (v === true) return 'verified';
    if (isStudentAccountEmail(u.email) || (u.createdAt && u.createdAt < EMAIL_VERIFICATION_CUTOFF)) return 'exempt';
    if (v === false) return 'pending';
    return 'unknown';
  }

  async setVerified(u: AppUser, verified: boolean) {
    this.busy.set(u.uid);
    try {
      await this.call('adminSetEmailVerified', { uid: u.uid, verified });
      this.verified.update((m) => ({ ...(m ?? {}), [u.uid]: verified }));
      await this.data.logEvent(u, 'email', verified ? 'E-posta onaylı olarak işaretlendi' : 'E-posta onayı kaldırıldı').catch(() => {});
    } finally {
      this.busy.set(null);
    }
  }

  async sendLink(u: AppUser): Promise<string> {
    this.busy.set(u.uid);
    try {
      const res = await this.call<{ email: string }>('adminSendVerificationEmail', { uid: u.uid });
      await this.data.logEvent(u, 'email', `Doğrulama e-postası gönderildi: ${res.email}`).catch(() => {});
      return res.email;
    } finally {
      this.busy.set(null);
    }
  }

  async verifyAll(): Promise<{ updated: number; failed: number }> {
    this.busy.set('all');
    try {
      const res = await this.call<{ updated: number; failed: number; uids: string[] }>('adminVerifyAllEmails');
      await this.load(true);
      const me = { uid: 'all', email: '' };
      await this.data.logEvent(me, 'email', `Toplu e-posta onayı: ${res.updated} hesap onaylandı${res.failed ? `, ${res.failed} hata` : ''}`).catch(() => {});
      return res;
    } finally {
      this.busy.set(null);
    }
  }
}

export function message(err: unknown): string {
  const e = err as { code?: string; message?: string };
  if (e?.code === 'functions/not-found' || (e?.code === 'functions/internal' && /^internal$|not found/i.test(e.message ?? '')))
    return 'Sunucu fonksiyonu henüz yayında değil (ana uygulamada functions deploy edilmeli).';
  if (e?.code === 'functions/permission-denied') return 'Bu işlem için yönetici yetkisi gerekiyor.';
  return e?.message || 'İşlem başarısız.';
}
