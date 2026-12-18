import { EducationLevel } from './test-category';

// Ana uygulamadaki src/app/models/announcement.ts ile aynı tutun.

export type AnnouncementAudience = 'all' | 'student' | 'teacher' | 'parent';

/**
 * Yöneticinin yayınladığı duyuru (yönetim paneli → Bildirimler). Zilde
 * görünür; `pushStatus: 'pending'` ise Worker tarayıcı bildirimi de gönderir
 * (cloudflare/src/push.ts).
 */
export interface Announcement {
  id: string;
  title: string;
  body: string;
  /** Sitede açılacak sayfa ("/deneme"); boşsa yalnız metin. */
  link?: string | null;
  audience: AnnouncementAudience;
  /** Yalnız bu kademe (boş = hepsi). */
  level?: EducationLevel | 'okuloncesi' | null;
  /** Yalnız bu sınıf (boş = hepsi). */
  grade?: number | null;
  createdAt: number;
  createdBy?: string;
  pushStatus?: 'pending' | 'sending' | 'done' | 'off';
  pushSent?: number;
  pushTargets?: number;
}

/** Duyuru bu kullanıcıya mı? (Worker'daki announcementMatches ile aynı kural.) */
export function announcementForUser(
  a: Pick<Announcement, 'audience' | 'level' | 'grade'>,
  user: { role?: string; gradeLevel?: string | null; grade?: number | null },
): boolean {
  const audience = a.audience ?? 'all';
  const student = user.role === 'student' || user.role === 'user';
  if (audience === 'student' && !student) return false;
  if (audience === 'teacher' && user.role !== 'teacher') return false;
  if (audience === 'parent' && user.role !== 'parent') return false;
  if (a.level && user.gradeLevel !== a.level) return false;
  if (a.grade !== null && a.grade !== undefined && user.grade !== a.grade) return false;
  return true;
}
