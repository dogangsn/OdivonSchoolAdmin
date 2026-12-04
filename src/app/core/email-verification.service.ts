import { Injectable, inject, signal } from '@angular/core';
import { AppUser, isStudentAccountEmail } from '../models/user';
import { DataService } from './data.service';

/** Same cutoff as the main app (auth.ts): older accounts never had to verify. */
export const EMAIL_VERIFICATION_CUTOFF = Date.parse('2026-10-25T01:00:00Z');

export type EmailState = 'confirmed' | 'verified' | 'exempt' | 'pending';

/**
 * E-posta doğrulama: Firebase projesi ücretsiz planda olduğu için Auth hesabı
 * değiştirilemiyor. Yönetici onayı users/{uid}.emailConfirmed alanına yazılır;
 * ana uygulama bu alan true ise doğrulama bağlantısı istemez. emailVerified
 * alanını ise ana uygulama, kullanıcı bağlantıya tıkladığında yazar.
 */
@Injectable({ providedIn: 'root' })
export class EmailVerificationService {
  private data = inject(DataService);
  busy = signal<string | null>(null); // uid or 'all'

  state(u: AppUser): EmailState {
    if (u.emailConfirmed) return 'confirmed';
    if (u.emailVerified) return 'verified';
    if (isStudentAccountEmail(u.email) || (u.createdAt && u.createdAt < EMAIL_VERIFICATION_CUTOFF)) return 'exempt';
    return 'pending';
  }

  async setConfirmed(u: AppUser, confirmed: boolean) {
    this.busy.set(u.uid);
    try {
      await this.data.updateUser(u, { emailConfirmed: confirmed ? true : null }, {
        type: 'email',
        summary: confirmed ? 'E-posta yönetici tarafından onaylandı' : 'E-posta yönetici onayı kaldırıldı',
      });
    } finally {
      this.busy.set(null);
    }
  }

  async confirmAll(users: AppUser[]): Promise<number> {
    this.busy.set('all');
    try {
      return await this.data.confirmEmails(users);
    } finally {
      this.busy.set(null);
    }
  }
}
