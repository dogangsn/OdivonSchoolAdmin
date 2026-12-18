import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/data.service';
import { ago, downloadCsv, fmtDateTime, toCsv } from '../../core/metrics';
import { DuelStats, FREE_DAILY_DUELS, istanbulDay, istanbulWeek } from '../../models/duel';
import { LEVEL_LABELS } from '../../models/test-category';
import { AppUser } from '../../models/user';
import { Icon } from '../../shared/icon';
import { Avatar, Empty, Kpi, PageHeader } from '../../shared/ui';
import { Donut, HBars } from '../../shared/charts';

type SortKey = 'played' | 'wins' | 'winRate' | 'accuracy' | 'bestStreak' | 'weekPoints' | 'updatedAt';

interface Row extends DuelStats {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  user: AppUser | undefined;
  winRate: number;
  accuracy: number;
  today: number;
  thisWeek: boolean;
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

@Component({
  selector: 'app-duels',
  imports: [RouterLink, Icon, Avatar, Empty, Kpi, PageHeader, HBars, Donut],
  templateUrl: './duels.html',
})
export class Duels {
  data = inject(DataService);
  readonly ago = ago;
  readonly freeDaily = FREE_DAILY_DUELS;

  search = signal('');
  scope = signal<'all' | 'week' | 'today'>('all');
  sort = signal<SortKey>('played');
  dir = signal<1 | -1>(-1);

  private today = signal(istanbulDay(Date.now()));
  private week = signal(istanbulWeek(Date.now()));
  private userMap = computed(() => new Map(this.data.users.data().map((u) => [u.uid, u])));

  all = computed<Row[]>(() => {
    const users = this.userMap();
    return this.data.duelStats.data().players.map((p) => ({
      ...p,
      played: p.played ?? 0,
      wins: p.wins ?? 0,
      losses: p.losses ?? 0,
      draws: p.draws ?? 0,
      user: users.get(p.uid),
      winRate: pct(p.wins ?? 0, p.played ?? 0),
      accuracy: pct(p.correct ?? 0, p.answered ?? 0),
      today: p.day === this.today() ? p.dayPlayed ?? 0 : 0,
      thisWeek: p.week === this.week(),
    }));
  });

  // ---- Özet ----
  played = computed(() => this.all().reduce((s, p) => s + p.played, 0));
  wins = computed(() => this.all().reduce((s, p) => s + p.wins, 0));
  losses = computed(() => this.all().reduce((s, p) => s + p.losses, 0));
  draws = computed(() => this.all().reduce((s, p) => s + p.draws, 0));
  answered = computed(() => this.all().reduce((s, p) => s + (p.answered ?? 0), 0));
  accuracy = computed(() => pct(this.all().reduce((s, p) => s + (p.correct ?? 0), 0), this.answered()));
  weekActive = computed(() => this.all().filter((p) => p.thisWeek && (p.weekPoints ?? 0) + (p.weekWins ?? 0) > 0).length);
  todayPlayers = computed(() => this.all().filter((p) => p.today > 0).length);
  todayStarts = computed(() => this.all().reduce((s, p) => s + p.today, 0));
  atLimit = computed(() => this.all().filter((p) => p.today >= FREE_DAILY_DUELS).length);
  capped = computed(() => this.data.duelStats.data().total > this.all().length);

  outcomes = computed(() => [
    { label: 'Galibiyet', value: this.wins(), color: '#10b981' },
    { label: 'Beraberlik', value: this.draws(), color: '#f59e0b' },
    { label: 'Yenilgi', value: this.losses(), color: '#f43f5e' },
  ]);

  league = computed(() =>
    this.all()
      .filter((p) => p.thisWeek && (p.weekPoints ?? 0) > 0)
      .sort((a, b) => (b.weekPoints ?? 0) - (a.weekPoints ?? 0))
      .slice(0, 10)
      .map((p) => ({ label: this.nameOf(p), value: p.weekPoints ?? 0 }))
  );

  byGrade = computed(() => {
    const m = new Map<string, number>();
    for (const p of this.all()) {
      const k = this.gradeOf(p.user) || 'Bilinmiyor';
      m.set(k, (m.get(k) ?? 0) + p.played);
    }
    return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10);
  });

  // ---- Tablo ----
  rows = computed(() => {
    const q = this.search().trim().toLocaleLowerCase('tr');
    const sc = this.scope();
    const k = this.sort();
    const d = this.dir();
    return this.all()
      .filter((p) => (sc === 'week' ? p.thisWeek : sc === 'today' ? p.today > 0 : true))
      .filter((p) => !q || `${this.nameOf(p)} ${p.user?.email ?? ''} ${p.user?.username ?? ''} ${p.user?.school ?? ''}`.toLocaleLowerCase('tr').includes(q))
      .sort((a, b) => ((a[k] ?? 0) - (b[k] ?? 0)) * d || b.played - a.played);
  });

  constructor() {
    this.data.duelStats.load();
  }

  refresh() {
    this.today.set(istanbulDay(Date.now()));
    this.week.set(istanbulWeek(Date.now()));
    this.data.duelStats.load(true);
  }

  sortBy(k: SortKey) {
    if (this.sort() === k) this.dir.set(this.dir() === 1 ? -1 : 1);
    else {
      this.sort.set(k);
      this.dir.set(-1);
    }
  }

  arrow(k: SortKey) {
    return this.sort() === k ? (this.dir() === 1 ? '↑' : '↓') : '';
  }

  nameOf(p: DuelStats & { user?: AppUser }) {
    return p.user?.displayName || p.name || p.uid.slice(0, 8);
  }

  gradeOf(u: AppUser | undefined): string {
    if (!u) return '';
    if (u.grade) return u.grade + '. sınıf';
    return u.gradeLevel ? (LEVEL_LABELS as Record<string, string>)[u.gradeLevel] ?? u.gradeLevel : '';
  }

  rateCls(r: number) {
    return r >= 60 ? 'text-emerald-600' : r >= 40 ? 'text-amber-600' : 'text-rose-500';
  }

  exportCsv() {
    const head = ['Oyuncu', 'E-posta', 'Sınıf', 'Oynanan', 'Galibiyet', 'Beraberlik', 'Yenilgi', 'Kazanma %', 'Cevaplanan', 'Doğru', 'Doğruluk %', 'Seri', 'En iyi seri', 'Hafta', 'Haftalık puan', 'Bugün', 'Son düello'];
    const body = this.rows().map((p) => [
      this.nameOf(p),
      p.user?.email ?? '',
      this.gradeOf(p.user),
      p.played,
      p.wins,
      p.draws,
      p.losses,
      p.winRate,
      p.answered ?? 0,
      p.correct ?? 0,
      p.accuracy,
      p.streak ?? 0,
      p.bestStreak ?? 0,
      p.week ?? '',
      p.thisWeek ? p.weekPoints ?? 0 : 0,
      p.today,
      fmtDateTime(p.updatedAt),
    ]);
    downloadCsv('duello-oyunculari.csv', toCsv([head, ...body]));
  }
}
