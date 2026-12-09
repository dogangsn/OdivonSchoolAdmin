import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/data.service';
import { ago, change, countBy, fmtDate, perDay, saasMetrics, tl } from '../../core/metrics';
import { DAY_MS, PAID_PLANS, PLANS, daysLeft, effectivePlan, effectiveStatus, monthlyRevenue } from '../../models/subscription';
import { AppUser, isStudent, roleLabel } from '../../models/user';
import { LEVEL_LABELS } from '../../models/test-category';
import { PAYMENT_STATUS_LABELS } from '../../models/activity';
import { Icon } from '../../shared/icon';
import { Avatar, Badge, Empty, Kpi, PageHeader } from '../../shared/ui';
import { BarChart, Donut, HBars, LineChart, StackBar } from '../../shared/charts';

const short = (key: string) => key.slice(8, 10) + '.' + key.slice(5, 7);

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, Icon, Kpi, Badge, Avatar, Empty, PageHeader, BarChart, LineChart, Donut, HBars, StackBar],
  templateUrl: './dashboard.html',
})
export class Dashboard {
  data = inject(DataService);
  readonly ago = ago;
  readonly fmtDate = fmtDate;
  readonly tl = tl;
  readonly plans = PLANS;
  readonly payLabels = PAYMENT_STATUS_LABELS;
  readonly roleLabel = roleLabel;
  readonly daysLeft = daysLeft;
  readonly abs = Math.abs;

  now = Date.now();
  loading = computed(() => this.data.users.loading() && !this.data.users.at());

  m = computed(() => saasMetrics(this.data.users.data(), this.now));

  newPrev30 = computed(
    () => this.data.users.data().filter((u) => u.createdAt && this.now - u.createdAt > 30 * DAY_MS && this.now - u.createdAt <= 60 * DAY_MS).length
  );
  newDelta = computed(() => change(this.m().newLast30, this.newPrev30()));

  successPayments = computed(() => this.data.payments.data().filter((p) => p.status === 'success' && !p.testMode));
  revenue30 = computed(() =>
    this.successPayments()
      .filter((p) => (p.paidAt ?? p.createdAt) >= this.now - 30 * DAY_MS)
      .reduce((s, p) => s + (p.totalAmount ?? p.amount), 0)
  );
  revenuePrev30 = computed(() =>
    this.successPayments()
      .filter((p) => {
        const t = p.paidAt ?? p.createdAt;
        return t < this.now - 30 * DAY_MS && t >= this.now - 60 * DAY_MS;
      })
      .reduce((s, p) => s + (p.totalAmount ?? p.amount), 0)
  );
  revenueDelta = computed(() => change(this.revenue30(), this.revenuePrev30()));

  signups = computed(() =>
    perDay(this.data.users.data(), (u) => u.createdAt, 30, this.now).map((d) => ({ label: short(d.day), value: d.count }))
  );
  activeDaily = computed(() =>
    perDay(this.data.users.data(), (u) => u.lastSeenAt, 30, this.now).map((d) => ({ label: short(d.day), value: d.count }))
  );
  revenueDaily = computed(() =>
    perDay(this.successPayments(), (p) => p.paidAt ?? p.createdAt, 30, this.now, (p) => p.totalAmount ?? p.amount).map((d) => ({
      label: short(d.day),
      value: d.count,
    }))
  );

  /** Tests and games of the last 30 days (more is loaded for the comparison). */
  attempts30 = computed(() => this.data.attempts.data().filter((a) => a.startedAt >= this.now - 30 * DAY_MS));
  games30 = computed(() => this.data.games.data().filter((g) => g.createdAt >= this.now - 30 * DAY_MS));

  tests = computed(() => perDay(this.data.attempts.data(), (a) => a.startedAt, 30, this.now).map((d) => ({ label: short(d.day), value: d.count })));
  games = computed(() => perDay(this.data.games.data(), (g) => g.createdAt, 30, this.now).map((d) => ({ label: short(d.day), value: d.count })));
  totalTests = computed(() => this.attempts30().length);
  totalGames = computed(() => this.games30().length);
  avgSuccess = computed(() => {
    const a = this.attempts30();
    const total = a.reduce((s, x) => s + x.totalCount, 0);
    return total ? Math.round((a.reduce((s, x) => s + x.correctCount, 0) / total) * 100) : 0;
  });

  planSegments = computed(() => [
    { label: 'Ücretsiz', value: this.m().byPlan.free, color: '#94a3b8' },
    { label: 'Pro Öğrenci', value: this.m().byPlan.pro, color: '#6366f1' },
    { label: 'VIP Sınav Hazırlık', value: this.m().byPlan.vip, color: '#a855f7' },
  ]);
  roleSegments = computed(() => [
    { label: 'Öğrenci', value: this.m().students, color: '#0ea5e9' },
    { label: 'Öğretmen', value: this.m().teachers, color: '#10b981' },
    { label: 'Yönetici', value: this.m().admins, color: '#f59e0b' },
  ]);

  levels = computed(() =>
    countBy(this.data.users.data().filter(isStudent), (u) => (u.gradeLevel ? LEVEL_LABELS[u.gradeLevel] : 'Belirtilmemiş')).map((r) => ({
      label: r.key,
      value: r.count,
    }))
  );
  grades = computed(() => {
    const rows = countBy(
      this.data.users.data().filter((u) => isStudent(u) && u.grade),
      (u) => String(u.grade)
    ).sort((a, b) => Number(a.key) - Number(b.key));
    return rows.map((r) => ({ label: r.key + '. sınıf', value: r.count }));
  });
  topSubjects = computed(() =>
    countBy(this.attempts30(), (a) => a.subject)
      .slice(0, 6)
      .map((r) => ({ label: r.key, value: r.count }))
  );

  // ---- Period comparison: last 30 days vs the 30 days before ----

  compare = computed(() => {
    const now = this.now;
    const inCur = (t?: number) => !!t && t > now - 30 * DAY_MS && t <= now;
    const inPrev = (t?: number) => !!t && t > now - 60 * DAY_MS && t <= now - 30 * DAY_MS;
    const users = this.data.users.data().filter((u) => u.role !== 'admin');
    const att = this.data.attempts.data();
    const gms = this.data.games.data();
    const pays = this.successPayments();
    const side = (inP: (t?: number) => boolean) => {
      const a = att.filter((x) => inP(x.startedAt));
      const g = gms.filter((x) => inP(x.createdAt));
      const q = a.reduce((s, x) => s + x.totalCount, 0);
      const c = a.reduce((s, x) => s + x.correctCount, 0);
      const learners = new Set([...a.map((x) => x.userId), ...g.map((x) => x.userId)]).size;
      const p = pays.filter((x) => inP(x.paidAt ?? x.createdAt));
      const rev = p.reduce((s, x) => s + (x.totalAmount ?? x.amount), 0);
      return {
        signups: users.filter((u) => inP(u.createdAt)).length,
        students: users.filter((u) => isStudent(u) && inP(u.createdAt)).length,
        teachers: users.filter((u) => u.role === 'teacher' && inP(u.createdAt)).length,
        learners,
        tests: a.length,
        games: g.length,
        questions: q,
        success: q ? Math.round((c / q) * 100) : 0,
        perLearner: learners ? Math.round(((a.length + g.length) / learners) * 10) / 10 : 0,
        payments: p.length,
        revenue: rev,
        basket: p.length ? Math.round(rev / p.length) : 0,
        newSubs: users.filter((u) => inP(u.subscriptionStartedAt)).length,
      };
    };
    const cur = side(inCur);
    const prev = side(inPrev);
    const row = (label: string, k: keyof typeof cur, fmt: (n: number) => string = (n) => n.toLocaleString('tr-TR'), pts = false) => ({
      label,
      cur: fmt(cur[k]),
      prev: fmt(prev[k]),
      diff: pts ? (prev[k] || cur[k] ? cur[k] - prev[k] : null) : change(cur[k], prev[k]),
      pts,
    });
    const pct = (n: number) => '%' + n;
    return [
      row('Yeni kayıt', 'signups'),
      row('  Öğrenci', 'students'),
      row('  Öğretmen', 'teachers'),
      row('Aktif öğrenen (test/oyun)', 'learners'),
      row('Biten test', 'tests'),
      row('Oynanan oyun', 'games'),
      row('Çözülen soru', 'questions'),
      row('Ortalama başarı', 'success', pct, true),
      row('Öğrenen başına etkinlik', 'perLearner', (n) => n.toLocaleString('tr-TR')),
      row('Yeni abonelik', 'newSubs'),
      row('Başarılı ödeme', 'payments'),
      row('Tahsilat', 'revenue', tl),
      row('Ortalama sepet', 'basket', tl),
    ];
  });

  // ---- Revenue detail ----

  revenue = computed(() => {
    const now = this.now;
    const users = this.data.users.data();
    const mrr = { proM: 0, proY: 0, vipM: 0, vipY: 0 };
    let renewDue = 0;
    let renewMrr = 0;
    let churned = 0;
    let churnedMrr = 0;
    let everPaid = 0;
    for (const u of users) {
      const r = monthlyRevenue(u, now);
      const plan = effectivePlan(u, now);
      const yearly = u.subscriptionPeriod === 'yearly';
      if (r) {
        if (plan === 'vip') yearly ? (mrr.vipY += r) : (mrr.vipM += r);
        else yearly ? (mrr.proY += r) : (mrr.proM += r);
        if (u.subscriptionExpiresAt && u.subscriptionExpiresAt - now <= 30 * DAY_MS) {
          renewDue++;
          renewMrr += r;
        }
      }
      if (u.subscriptionStartedAt || u.subscriptionStatus === 'active') everPaid++;
      // Lost in the last 30 days: a paid plan whose end date passed then.
      const p = u.subscriptionPlan;
      if (
        effectiveStatus(u, now) === 'expired' &&
        p && PAID_PLANS.includes(p) &&
        u.subscriptionExpiresAt && u.subscriptionExpiresAt > now - 30 * DAY_MS
      ) {
        churned++;
        churnedMrr += u.subscriptionPeriod === 'yearly' ? PLANS[p].yearlyPrice / 12 : PLANS[p].monthlyPrice;
      }
    }
    const m = this.m();
    const base = m.paying + churned;
    const all = this.data.payments.data().filter((p) => !p.testMode);
    const ok = all.filter((p) => p.status === 'success').length;
    const done = all.filter((p) => p.status !== 'pending').length;
    return {
      segments: [
        { label: 'Pro · aylık', value: Math.round(mrr.proM), color: '#6366f1' },
        { label: 'Pro · yıllık', value: Math.round(mrr.proY), color: '#818cf8' },
        { label: 'VIP · aylık', value: Math.round(mrr.vipM), color: '#a855f7' },
        { label: 'VIP · yıllık', value: Math.round(mrr.vipY), color: '#d8b4fe' },
      ],
      arr: m.mrr * 12,
      arpu: m.paying ? Math.round(m.mrr / m.paying) : 0,
      renewDue,
      renewMrr: Math.round(renewMrr),
      churned,
      churnedMrr: Math.round(churnedMrr),
      churnRate: base ? Math.round((churned / base) * 1000) / 10 : 0,
      everPaid,
      paySuccess: done ? Math.round((ok / done) * 100) : null,
      payCount: all.length,
      lifetime: this.successPayments().reduce((s, p) => s + (p.totalAmount ?? p.amount), 0),
    };
  });

  payStatus = computed(() => {
    const all = this.data.payments.data().filter((p) => !p.testMode);
    const n = (f: (s: string) => boolean) => all.filter((p) => f(p.status)).length;
    return [
      { label: 'Başarılı', value: n((s) => s === 'success'), color: '#10b981' },
      { label: 'Bekliyor', value: n((s) => s === 'pending'), color: '#f59e0b' },
      { label: 'Başarısız', value: n((s) => s === 'failed' || s === 'failed_final'), color: '#f43f5e' },
      { label: 'Tutar uyuşmadı', value: n((s) => s === 'amount_mismatch'), color: '#94a3b8' },
    ];
  });

  // ---- Audience health ----

  recency = computed(() => {
    const now = this.now;
    const b = [0, 0, 0, 0, 0];
    for (const u of this.data.users.data()) {
      if (u.role === 'admin') continue;
      const t = u.lastSeenAt;
      if (!t) b[4]++;
      else if (now - t <= DAY_MS) b[0]++;
      else if (now - t <= 7 * DAY_MS) b[1]++;
      else if (now - t <= 30 * DAY_MS) b[2]++;
      else b[3]++;
    }
    return [
      { label: 'Son 24 saat', value: b[0], color: '#10b981' },
      { label: '2-7 gün', value: b[1], color: '#0ea5e9' },
      { label: '8-30 gün', value: b[2], color: '#f59e0b' },
      { label: '30+ gün', value: b[3], color: '#f43f5e' },
      { label: 'Hiç görülmedi', value: b[4], color: '#94a3b8' },
    ];
  });

  health = computed(() => {
    const users = this.data.users.data().filter((u) => u.role !== 'admin');
    const students = users.filter(isStudent);
    const teachers = users.filter((u) => u.role === 'teacher');
    const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
    const emailOk = users.filter((u) => u.emailVerified || u.emailConfirmed || u.createdByTeacher).length;
    const xp = students.map((u) => u.xp ?? 0);
    const streak3 = students.filter((u) => (u.streakDays ?? 0) >= 3).length;
    const inClass = students.filter((u) => (u.classIds?.length ?? 0) > 0).length;
    const byTeacher = students.filter((u) => u.createdByTeacher).length;
    const pushOn = users.filter((u) => u.notifyPush !== false).length;
    return [
      { label: 'E-postası doğrulanmış', value: pct(emailOk, users.length), sub: `${emailOk} / ${users.length} hesap` },
      { label: 'Onaylı öğretmen', value: pct(teachers.length - this.m().unverifiedTeachers.length, teachers.length), sub: `${teachers.length - this.m().unverifiedTeachers.length} / ${teachers.length} öğretmen` },
      { label: 'Bir sınıfa katılmış', value: pct(inClass, students.length), sub: `${inClass} öğrenci · ${byTeacher} hesabı öğretmen açtı` },
      { label: 'En az 3 günlük seri', value: pct(streak3, students.length), sub: `${streak3} öğrenci` },
      { label: 'XP kazanmış', value: pct(xp.filter((x) => x > 0).length, students.length), sub: `Ortalama ${students.length ? Math.round(xp.reduce((s, x) => s + x, 0) / students.length) : 0} XP` },
      { label: 'Anlık bildirim açık', value: pct(pushOn, users.length), sub: `${pushOn} hesap` },
    ];
  });

  topSchools = computed(() =>
    countBy(
      this.data.users.data().filter((u) => u.role !== 'admin' && u.school),
      (u) => (u.school || '').trim()
    )
      .slice(0, 8)
      .map((r) => ({ label: r.key, value: r.count }))
  );

  weeklySignups = computed(() => {
    const out: { label: string; value: number; start: number }[] = [];
    const d = new Date(this.now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    for (let i = 11; i >= 0; i--) {
      const start = d.getTime() - i * 7 * DAY_MS;
      const s = new Date(start);
      out.push({ start, value: 0, label: String(s.getDate()).padStart(2, '0') + '.' + String(s.getMonth() + 1).padStart(2, '0') });
    }
    for (const u of this.data.users.data()) {
      if (!u.createdAt || u.role === 'admin') continue;
      for (let i = out.length - 1; i >= 0; i--) {
        if (u.createdAt >= out[i].start) {
          if (i < out.length - 1 || u.createdAt <= this.now) out[i].value++;
          break;
        }
      }
    }
    return out;
  });

  recentUsers = computed(() =>
    [...this.data.users.data()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 6)
  );
  recentPayments = computed(() => this.data.payments.data().slice(0, 6));
  recentEvents = computed(() => this.data.events.data().slice(0, 8));

  alerts = computed(() => {
    const m = this.m();
    return [
      { key: 'trial', title: 'Denemesi bitmek üzere', hint: '3 gün veya daha az', tone: 'amber' as const, users: m.trialsEndingSoon },
      { key: 'lapsed', title: 'Süresi geçmiş abonelik', hint: 'Yenileme bekleniyor', tone: 'rose' as const, users: m.lapsed },
      { key: 'teacher', title: 'Onay bekleyen öğretmen', hint: 'Doğrulanmamış', tone: 'sky' as const, users: m.unverifiedTeachers },
    ];
  });

  constructor() {
    this.data.users.load();
    this.data.payments.load();
    this.data.events.load();
    // The period comparison needs 60 days of activity.
    if (this.data.activityDays() < 60) this.data.setActivityDays(60);
    else {
      this.data.attempts.load();
      this.data.games.load();
    }
  }

  refresh() {
    this.now = Date.now();
    this.data.users.load(true);
    this.data.payments.load(true);
    this.data.events.load(true);
    this.data.attempts.load(true);
    this.data.games.load(true);
  }

  name(u: AppUser) {
    return u.displayName || u.email || u.uid;
  }

  eventTone(type: string): 'emerald' | 'amber' | 'indigo' | 'rose' | 'purple' | 'sky' | 'slate' {
    return ({ plan: 'emerald', trial: 'amber', extend: 'indigo', cancel: 'rose', suspend: 'rose', unsuspend: 'emerald', role: 'purple', verify: 'sky' } as const)[
      type as 'plan'
    ] ?? 'slate';
  }
  payTone(s: string) {
    return s === 'success' ? 'emerald' : s === 'pending' ? 'amber' : 'rose';
  }
}
