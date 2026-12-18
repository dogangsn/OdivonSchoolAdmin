// Ana uygulamadaki src/app/models/duel-live.ts ile aynı tutun (Düello 2.0).
// Bu belgeleri yalnız sunucu (Cloudflare Worker) yazar; panel sadece okur.

export type DuelMode = 'kapis' | 'herkes';

export const DUEL_MODE_LABELS: Record<string, string> = {
  kapis: 'Kapış',
  herkes: 'Herkes Cevaplar',
};

export interface DuelAvatar {
  a: string;
  bg: string;
  f: string;
}

/**
 * duelStats/{uid}: oyuncunun toplam düello sayaçları. Alanlar isteğe bağlı:
 * maç başlarken yalnız günlük sayaç (day, dayPlayed) yazılır.
 */
export interface DuelStats {
  uid: string;
  name?: string;
  avatar?: DuelAvatar | null;
  played?: number;
  wins?: number;
  losses?: number;
  draws?: number;
  streak?: number;
  bestStreak?: number;
  answered?: number;
  correct?: number;
  /** Günlük hak sayacı (İstanbul günü, YYYY-MM-DD). */
  day?: string;
  dayPlayed?: number;
  /** Haftalık arkadaş ligi (ISO hafta, ör. 2026-W51). */
  week?: string;
  weekWins?: number;
  weekPoints?: number;
  updatedAt?: number;
}

/** users/{uid}/duelHistory/{matchId}: oyuncunun gözünden bir maç. */
export interface DuelHistoryEntry {
  matchId: string;
  code: string;
  title: string;
  subject: string;
  mode: DuelMode;
  players: { uid: string; name: string; score: number; place: number }[];
  myScore: number;
  myCorrect: number;
  total: number;
  place: number;
  outcome: 'win' | 'loss' | 'draw';
  forfeit: boolean;
  at: number;
}

export const DUEL_OUTCOME_LABELS: Record<DuelHistoryEntry['outcome'], string> = {
  win: 'Galibiyet',
  loss: 'Yenilgi',
  draw: 'Beraberlik',
};

/** Ücretsiz hesapta günlük düello hakkı. */
export const FREE_DAILY_DUELS = 5;

/** İstanbul saatine göre gün (YYYY-MM-DD). */
export function istanbulDay(now: number): string {
  return new Date(now + 3 * 3600_000).toISOString().slice(0, 10);
}

/** ISO hafta (İstanbul), ör. "2026-W51". */
export function istanbulWeek(now: number): string {
  const d = new Date(now + 3 * 3600_000);
  const day = (d.getUTCDay() + 6) % 7;
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((thursday.getTime() - yearStart) / (7 * 86400_000));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
