import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/data.service';
import { ago, countBy, dayKey, perDay } from '../../core/metrics';
import { DAY_MS, effectivePlan } from '../../models/subscription';
import { AppUser, isStudent } from '../../models/user';
import { GAME_LABELS } from '../../models/activity';
import { LEVEL_LABELS } from '../../models/test-category';
import { Icon } from '../../shared/icon';
import { Avatar, Empty, Kpi, PageHeader } from '../../shared/ui';
import { BarChart, HBars, LineChart, StackBar } from '../../shared/charts';

const DAYS_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

@Component({
  selector: 'app-activity',
  imports: [RouterLink, Icon, Avatar, Empty, Kpi, PageHeader, BarChart, LineChart, HBars, StackBar],
  templateUrl: './activity.html',
})
export class Activity {
  data = inject(DataService);
  readonly ago = ago;
  readonly daysTr = DAYS_TR;
  readonly hours = Array.from({ length: 24 }, (_, i) => i);

  days = computed(() => this.data.activityDays());
  loading = computed(() => this.data.attempts.loading() || this.data.games.loading());
  attempts = computed(() => this.data.attempts.data());
  games = computed(() => this.data.games.data());

  userMap = computed(() => new Map(this.data.users.data().map((u) => [u.uid, u])));

  /** Every (user, time) event of tests and games. */
  private events = computed(() => [
    ...this.attempts().map((a) => ({ uid: a.userId, at: a.startedAt })),
    ...this.games().map((g) => ({ uid: g.userId, at: g.createdAt })),
  ]);

  activeLearners = computed(() => new Set(this.events().map((e) => e.uid)).size);
  dau = computed(() => {
    const since = Date.now() - DAY_MS;
    return new Set(this.events().filter((e) => e.at >= since).map((e) => e.uid)).size;
  });
  wau = computed(() => {
    const since = Date.now() - 7 * DAY_MS;
    return new Set(this.events().filter((e) => e.at >= since).map((e) => e.uid)).size;
  });
  /** DAU / MAU style stickiness, from lastSeenAt. */
  stickiness = computed(() => {
    const now = Date.now();
    const users = this.data.users.data();
    const d = users.filter((u) => u.lastSeenAt && now - u.lastSeenAt <= DAY_MS).length;
    const m = users.filter((u) => u.lastSeenAt && now - u.lastSeenAt <= 30 * DAY_MS).length;
    return m ? Math.round((d / m) * 100) : 0;
  });
  questions = computed(() => this.attempts().reduce((s, a) => s + a.totalCount, 0));
  avgSuccess = computed(() => {
    const t = this.questions();
    return t ? Math.round((this.attempts().reduce((s, a) => s + a.correctCount, 0) / t) * 100) : 0;
  });
  studyHours = computed(() => {
    const t = this.attempts().reduce((s, a) => s + (a.answers ?? []).reduce((x, q) => x + (q.timeSpentSeconds || 0), 0), 0);
    const g = this.games().reduce((s, x) => s + (x.durationMs || 0) / 1000, 0);
    return Math.round((t + g) / 3600);
  });
  assignmentsDone = computed(() => this.games().filter((g) => g.assignmentId).length);

  short = (k: string) => k.slice(8, 10) + '.' + k.slice(5, 7);
  daily = computed(() => perDay(this.attempts(), (a) => a.startedAt, this.days()).map((d) => ({ label: this.short(d.day), value: d.count })));
  dailyGames = computed(() => perDay(this.games(), (g) => g.createdAt, this.days()).map((d) => ({ label: this.short(d.day), value: d.count })));
  dailyLearners = computed(() => {
    const out = perDay([] as number[], (x) => x, this.days()).map((d) => ({ key: d.day, set: new Set<string>() }));
    const idx = new Map(out.map((o, i) => [o.key, i]));
    for (const e of this.events()) {
      const i = idx.get(dayKey(e.at));
      if (i !== undefined) out[i].set.add(e.uid);
    }
    return out.map((o) => ({ label: this.short(o.key), value: o.set.size }));
  });

  subjectSuccess = computed(() => {
    const m = new Map<string, { c: number; t: number }>();
    for (const a of this.attempts()) {
      const r = m.get(a.subject) ?? { c: 0, t: 0 };
      r.c += a.correctCount;
      r.t += a.totalCount;
      m.set(a.subject, r);
    }
    return [...m.entries()]
      .map(([label, r]) => ({ label, value: r.t ? Math.round((r.c / r.t) * 100) : 0, n: r.t }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 10);
  });
  levelTests = computed(() => countBy(this.attempts(), (a) => LEVEL_LABELS[a.level as 'lise'] ?? a.level).map((r) => ({ label: r.key, value: r.count })));
  gameTypes = computed(() => countBy(this.games(), (g) => GAME_LABELS[g.gameType] ?? g.gameType).map((r) => ({ label: r.key, value: r.count })));

  /** 7 × 24 heatmap of activity by weekday and hour. */
  heat = computed(() => {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    for (const e of this.events()) {
      const d = new Date(e.at);
      grid[(d.getDay() + 6) % 7][d.getHours()]++;
    }
    const max = Math.max(1, ...grid.flat());
    return { grid, max };
  });
  heatColor(v: number) {
    if (!v) return 'transparent';
    const a = 0.12 + (v / this.heat().max) * 0.88;
    return `rgba(99, 102, 241, ${a.toFixed(2)})`;
  }
  peakHour = computed(() => {
    const byHour = Array(24).fill(0);
    for (const row of this.heat().grid) row.forEach((v, h) => (byHour[h] += v));
    const max = Math.max(...byHour);
    return max ? byHour.indexOf(max) : null;
  });

  leaders = computed(() => {
    const m = new Map<string, { tests: number; games: number; q: number; c: number }>();
    for (const a of this.attempts()) {
      const r = m.get(a.userId) ?? { tests: 0, games: 0, q: 0, c: 0 };
      r.tests++;
      r.q += a.totalCount;
      r.c += a.correctCount;
      m.set(a.userId, r);
    }
    for (const g of this.games()) {
      const r = m.get(g.userId) ?? { tests: 0, games: 0, q: 0, c: 0 };
      r.games++;
      m.set(g.userId, r);
    }
    return [...m.entries()]
      .map(([uid, r]) => ({ uid, user: this.userMap().get(uid), ...r, rate: r.q ? Math.round((r.c / r.q) * 100) : null }))
      .sort((a, b) => b.tests + b.games - (a.tests + a.games))
      .slice(0, 12);
  });

  // ---- Deeper breakdowns ----

  /** Per-test and per-game averages. */
  depth = computed(() => {
    const a = this.attempts();
    const g = this.games();
    const learners = this.activeLearners();
    const testSec = a.map((x) => (x.answers ?? []).reduce((s, q) => s + (q.timeSpentSeconds || 0), 0)).filter((x) => x > 0);
    let blank = 0;
    let answers = 0;
    for (const x of a)
      for (const q of x.answers ?? []) {
        answers++;
        if (!q.selectedOptionId) blank++;
      }
    const perfect = a.filter((x) => x.totalCount && x.correctCount === x.totalCount).length;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return [
      { label: 'Öğrenen başına test', value: learners ? r1(a.length / learners).toLocaleString('tr-TR') : '0' },
      { label: 'Öğrenen başına oyun', value: learners ? r1(g.length / learners).toLocaleString('tr-TR') : '0' },
      { label: 'Test başına soru', value: a.length ? r1(this.questions() / a.length).toLocaleString('tr-TR') : '0' },
      { label: 'Ortalama test süresi', value: testSec.length ? r1(testSec.reduce((s, x) => s + x, 0) / testSec.length / 60).toLocaleString('tr-TR') + ' dk' : '—' },
      { label: 'Ortalama oyun süresi', value: g.length ? r1(g.reduce((s, x) => s + (x.durationMs || 0), 0) / g.length / 60000).toLocaleString('tr-TR') + ' dk' : '—' },
      { label: 'Boş bırakılan soru', value: '%' + (answers ? Math.round((blank / answers) * 100) : 0) },
      { label: 'Tam puanlı test', value: '%' + (a.length ? Math.round((perfect / a.length) * 100) : 0) },
      { label: 'Ödev olarak oyun', value: '%' + (g.length ? Math.round((this.assignmentsDone() / g.length) * 100) : 0) },
    ];
  });

  /** Daily success rate (correct / answered) of tests. */
  dailySuccess = computed(() => {
    const rows = perDay(this.attempts(), (a) => a.startedAt, this.days(), Date.now(), (a) => a.correctCount);
    const tot = perDay(this.attempts(), (a) => a.startedAt, this.days(), Date.now(), (a) => a.totalCount);
    return rows.map((r, i) => ({ label: this.short(r.day), value: tot[i].count ? Math.round((r.count / tot[i].count) * 100) : 0 }));
  });

  /** How many tests ended in each success band. */
  scoreBands = computed(() => {
    const bands = [
      { label: '%0-19', value: 0 },
      { label: '%20-39', value: 0 },
      { label: '%40-59', value: 0 },
      { label: '%60-79', value: 0 },
      { label: '%80-100', value: 0 },
    ];
    for (const a of this.attempts()) {
      if (!a.totalCount) continue;
      const r = (a.correctCount / a.totalCount) * 100;
      bands[Math.min(4, Math.floor(r / 20))].value++;
    }
    return bands;
  });

  /** Learners grouped by how many different days they were active. */
  activeDays = computed(() => {
    const m = new Map<string, Set<string>>();
    for (const e of this.events()) (m.get(e.uid) ?? m.set(e.uid, new Set()).get(e.uid)!).add(dayKey(e.at));
    const b = [0, 0, 0, 0, 0];
    for (const s of m.values()) {
      const n = s.size;
      b[n === 1 ? 0 : n <= 3 ? 1 : n <= 7 ? 2 : n <= 14 ? 3 : 4]++;
    }
    return [
      { label: '1 gün', value: b[0], color: '#cbd5e1' },
      { label: '2-3 gün', value: b[1], color: '#93c5fd' },
      { label: '4-7 gün', value: b[2], color: '#60a5fa' },
      { label: '8-14 gün', value: b[3], color: '#6366f1' },
      { label: '15+ gün', value: b[4], color: '#4338ca' },
    ];
  });

  /** Usage by the plan the learner is on today. */
  byPlan = computed(() => {
    const um = this.userMap();
    const rows = {
      free: { label: 'Ücretsiz', users: new Set<string>(), tests: 0, games: 0, q: 0, c: 0 },
      pro: { label: 'Pro Öğrenci', users: new Set<string>(), tests: 0, games: 0, q: 0, c: 0 },
      vip: { label: 'VIP Sınav Hazırlık', users: new Set<string>(), tests: 0, games: 0, q: 0, c: 0 },
    };
    for (const a of this.attempts()) {
      const r = rows[effectivePlan(um.get(a.userId))];
      r.users.add(a.userId);
      r.tests++;
      r.q += a.totalCount;
      r.c += a.correctCount;
    }
    for (const g of this.games()) {
      const r = rows[effectivePlan(um.get(g.userId))];
      r.users.add(g.userId);
      r.games++;
    }
    return Object.values(rows).map((r) => ({
      label: r.label,
      learners: r.users.size,
      tests: r.tests,
      games: r.games,
      per: r.users.size ? Math.round(((r.tests + r.games) / r.users.size) * 10) / 10 : 0,
      rate: r.q ? Math.round((r.c / r.q) * 100) : null,
    }));
  });

  /** Success by grade × subject (top subjects only). */
  matrix = computed(() => {
    const um = this.userMap();
    const subjects = countBy(this.attempts(), (a) => a.subject)
      .slice(0, 7)
      .map((r) => r.key);
    const cells = new Map<string, { c: number; t: number }>();
    const grades = new Set<string>();
    for (const a of this.attempts()) {
      if (!subjects.includes(a.subject)) continue;
      const u = um.get(a.userId);
      const g = u?.grade ? String(u.grade) : u?.gradeLevel === 'kpss' ? 'KPSS' : '?';
      grades.add(g);
      const k = g + '|' + a.subject;
      const r = cells.get(k) ?? { c: 0, t: 0 };
      r.c += a.correctCount;
      r.t += a.totalCount;
      cells.set(k, r);
    }
    const order = (g: string) => (g === 'KPSS' ? 13 : g === '?' ? 14 : Number(g));
    const rows = [...grades].sort((a, b) => order(a) - order(b)).map((g) => ({
      label: g === 'KPSS' ? 'KPSS' : g === '?' ? 'Belirsiz' : g + '. sınıf',
      cells: subjects.map((s) => {
        const r = cells.get(g + '|' + s);
        return r && r.t ? { rate: Math.round((r.c / r.t) * 100), n: r.t } : null;
      }),
    }));
    return { subjects, rows };
  });
  rateColor(v: number) {
    // red → amber → green
    const hue = Math.round((v / 100) * 140);
    return `hsl(${hue} 70% 50% / 0.85)`;
  }

  gameDetail = computed(() => {
    const m = new Map<string, { n: number; users: Set<string>; score: number; stars: number; c: number; t: number; ms: number }>();
    for (const g of this.games()) {
      const k = GAME_LABELS[g.gameType] ?? g.gameType;
      const r = m.get(k) ?? { n: 0, users: new Set<string>(), score: 0, stars: 0, c: 0, t: 0, ms: 0 };
      r.n++;
      r.users.add(g.userId);
      r.score += g.score || 0;
      r.stars += g.stars || 0;
      r.c += g.correct || 0;
      r.t += g.total || 0;
      r.ms += g.durationMs || 0;
      m.set(k, r);
    }
    return [...m.entries()]
      .map(([label, r]) => ({
        label,
        n: r.n,
        players: r.users.size,
        score: Math.round(r.score / r.n),
        stars: Math.round((r.stars / r.n) * 10) / 10,
        rate: r.t ? Math.round((r.c / r.t) * 100) : null,
        min: Math.round((r.ms / r.n / 60000) * 10) / 10,
      }))
      .sort((a, b) => b.n - a.n);
  });

  weekdayTotals = computed(() => this.heat().grid.map((row, i) => ({ label: DAYS_TR[i], value: row.reduce((s, v) => s + v, 0) })));
  hourBands = computed(() => {
    const byHour = Array(24).fill(0) as number[];
    for (const row of this.heat().grid) row.forEach((v, h) => (byHour[h] += v));
    const sum = (a: number, b: number) => byHour.slice(a, b).reduce((s, v) => s + v, 0);
    return [
      { label: 'Gece (00-06)', value: sum(0, 6), color: '#334155' },
      { label: 'Sabah (06-12)', value: sum(6, 12), color: '#f59e0b' },
      { label: 'Öğleden sonra (12-18)', value: sum(12, 18), color: '#0ea5e9' },
      { label: 'Akşam (18-24)', value: sum(18, 24), color: '#6366f1' },
    ];
  });

  /** Students who were active before but not in the last 14 days. */
  atRisk = computed(() => {
    const now = Date.now();
    return this.data.users
      .data()
      .filter((u) => isStudent(u) && u.lastSeenAt && now - u.lastSeenAt > 14 * DAY_MS && now - u.lastSeenAt <= 60 * DAY_MS)
      .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))
      .slice(0, 10);
  });

  constructor() {
    this.data.users.load();
    this.data.attempts.load();
    this.data.games.load();
  }

  setDays(d: number) {
    this.data.setActivityDays(d);
  }

  name(u: AppUser | undefined, uid: string) {
    return u?.displayName || u?.email || uid.slice(0, 8);
  }
}
