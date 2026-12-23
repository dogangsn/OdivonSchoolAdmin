import type { EducationLevel } from './test-category';
import type { BillingPeriod, PlanId, SubscriptionSource } from './subscription';

/**
 * users/{uid}.mobile: mobil uygulamanın (OdivonSchoolMobile) son açılışı.
 * Uygulama en fazla 6 saatte bir (ya da sürüm değişince) yazar.
 */
export interface MobileUsage {
  platform: 'android' | 'ios';
  version: string; // app.json sürümü, ör. "0.31.0"
  build: number; // APK derleme numarası; geliştirmede 0
  firstAt: number;
  lastAt: number;
  /** Bu cihazda telefon bildirimi açık mı? */
  push: boolean;
}

/** 'user' is the legacy student role (accounts created before roles existed). */
export type UserRole = 'student' | 'teacher' | 'admin' | 'user';

/** Roles a person may pick for themselves at sign-up. */
export type SignupRole = 'student' | 'teacher';

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  gradeLevel?: EducationLevel;
  grade?: number | null; // sınıf 1-12 (null/missing for KPSS)
  createdAt: number; // epoch ms
  subscriptionId?: string;
  subscriptionStatus: 'active' | 'trial' | 'expired' | 'none';
  subscriptionExpiresAt?: number;
  // Written only by admins (or later a payment webhook); see models/subscription.ts
  subscriptionPlan?: PlanId;
  subscriptionPeriod?: BillingPeriod;
  subscriptionStartedAt?: number;
  subscriptionSource?: SubscriptionSource;

  /** Admin-suspended account: the app shows a notice instead of the panel. */
  suspended?: boolean;
  suspendedReason?: string;

  /** Last time the app was opened (epoch ms, written at most every few hours). */
  lastSeenAt?: number;
  /** Mobil uygulamayı hiç açmadıysa yok. */
  mobile?: MobileUsage;

  // Teacher profile
  school?: string;
  branch?: string;
  teacherVerified?: boolean; // set by admins only
  /** Admin marked the e-mail as confirmed: the app no longer asks for the link. */
  emailConfirmed?: boolean;
  /** Written by the app once the user clicked the verification link. */
  emailVerified?: boolean;

  // Notifications: pool updates newer than this are shown as unread.
  lastNotifSeenAt?: number;

  // Gamification
  xp?: number;
  streakDays?: number;
  lastPlayedDate?: string; // YYYY-MM-DD (local)
  badges?: string[];

  // Öğretmen sınıfları the student joined (membership docs are the source of truth)
  classIds?: string[];

  // Notification preferences (missing = on)
  notifyPush?: boolean;
  notifyEmail?: boolean;

  /** Set when a teacher created this account (kullanıcı adı + şifre, no real e-mail). */
  createdByTeacher?: string;
  username?: string;
}

/** Profile chosen on the sign-up form. */
export interface SignupProfile {
  role: SignupRole;
  gradeLevel: EducationLevel;
  grade: number | null;
  school?: string;
  branch?: string;
}

export function isStudent(user: Pick<AppUser, 'role'> | null | undefined): boolean {
  return !!user && (user.role === 'student' || user.role === 'user');
}

export function roleLabel(role: UserRole | undefined): string {
  switch (role) {
    case 'admin':
      return 'Yönetici';
    case 'teacher':
      return 'Öğretmen';
    default:
      return 'Öğrenci';
  }
}

/** Accounts a teacher opened for young students use this fake e-mail domain. */
export const STUDENT_EMAIL_DOMAIN = 'ogrenci.odivonschool.firebaseapp.com';
export function isStudentAccountEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith('@' + STUDENT_EMAIL_DOMAIN);
}
