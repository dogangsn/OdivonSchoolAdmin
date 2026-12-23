import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/data.service';
import { ago, downloadCsv, fmtDateTime, perDay, toCsv } from '../../core/metrics';
import { PLATFORM_LABELS } from '../../models/mobile';
import { DAY_MS } from '../../models/subscription';
import { LEVEL_LABELS } from '../../models/test-category';
import { AppUser, MobileUsage, roleLabel } from '../../models/user';
import { BarChart, Donut, HBars, LineChart } from '../../shared/charts';
import { Icon } from '../../shared/icon';
import { Avatar, Badge, Empty, Kpi, PageHeader } from '../../shared/ui';

type MobileUser = AppUser & { mobile: MobileUsage };

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const dayLabel = (day: string) => day.slice(8) + '.' + day.slice(5, 7);
const msLabel = (ms: number) => new Date(ms).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });

@Component({
  selector: 'app-mobile',
  imports: [RouterLink, Icon, Avatar, Badge, Empty, Kpi, PageHeader, BarChart, LineChart, HBars, Donut],
  templateUrl: './mobile.html',
})
export class Mobile {
  data = inject(DataService);
  readonly ago = ago;
  readonly fmtDateTime = fmtDateTime;
  readonly platforms = PLATFORM_LABELS;
  readonly roleLabel = roleLabel;
  readonly ranges = [7, 30];
  readonly pageSize = 200;

  search = signal('');
  scope = signal<'all' | 'week' | 'old' | 'lost'>('all');
  private now = signal(Date.now());

  // ---- Kullanıcılar (users.mobile; ek okuma yok) ----
  people = computed(() => this.data.users.data().filter((u) => u.role !== 'admin'));
  users = computed(() =>
    this.people()
      .filter((u): u is MobileUser => !!u.mobile?.lastAt)
      .sort((a, b) => b.mobile.lastAt - a.mobile.lastAt)
  );
  share = computed(() => pct(this.users().length, this.people().length));
  private activeWithin = (days: number) => this.users().filter((u) => this.now() - u.mobile.lastAt <= days * DAY_MS).length;
  activeToday = computed(() => this.activeWithin(1));
  active7 = computed(() => this.activeWithin(7));
  active30 = computed(() => this.activeWithin(30));
  pushOn = computed(() => this.users().filter((u) => u.mobile.push).length);
  pushPct = computed(() => pct(this.pushOn(), this.users().length));

  newDaily = computed(() =>
    perDay(this.users(), (u) => u.mobile.firstAt, 30, this.now()).map((d) => ({ label: dayLabel(d.day), value: d.count }))
  );
  newTotal = computed(() => this.newDaily().reduce((s, d) => s + d.value, 0));

  byPlatform = computed(() => [
    { label: 'Android', value: this.users().filter((u) => u.mobile.platform === 'android').length, color: '#10b981' },
    { label: 'iOS', value: this.users().filter((u) => u.mobile.platform === 'ios').length, color: '#6366f1' },
  ]);
  byVersion = computed(() =>
    this.countBy((u) => u.mobile.version)
      .sort((a, b) => b.label.localeCompare(a.label, 'en', { numeric: true }))
      .slice(0, 8)
  );
  byGrade = computed(() => this.countBy((u) => this.gradeOf(u)).sort((a, b) => b.value - a.value).slice(0, 8));

  // ---- İndirmeler (GitHub) ----
  releases = computed(() => this.data.mobileReleases.data());
  latest = computed(() => this.releases()[0] ?? null);
  downloads = computed(() => this.releases().reduce((s, r) => s + r.downloads, 0));
  onLatest = computed(() => this.users().filter((u) => !this.isOld(u)).length);

  // ---- Test ve oyun (sayım sorguları) ----
  tests = computed(() => (this.data.mobileActivity.data()?.tests ?? []).map((d) => ({ label: msLabel(d.day), value: d.count })));
  games = computed(() => (this.data.mobileActivity.data()?.games ?? []).map((d) => ({ label: msLabel(d.day), value: d.count })));
  testTotal = computed(() => this.tests().reduce((s, d) => s + d.value, 0));
  gameTotal = computed(() => this.games().reduce((s, d) => s + d.value, 0));
  testShare = computed(() => pct(this.testTotal(), this.data.mobileActivity.data()?.allTests ?? 0));
  gameShare = computed(() => pct(this.gameTotal(), this.data.mobileActivity.data()?.allGames ?? 0));

  // ---- Tablo ----
  rows = computed(() => {
    const q = this.search().trim().toLocaleLowerCase('tr');
    const scope = this.scope();
    return this.users()
      .filter((u) => {
        const idle = this.now() - u.mobile.lastAt;
        if (scope === 'week') return idle <= 7 * DAY_MS;
        if (scope === 'old') return this.isOld(u);
        if (scope === 'lost') return idle > 14 * DAY_MS;
        return true;
      })
      .filter((u) => !q || `${u.displayName} ${u.email} ${u.username ?? ''} ${u.school ?? ''}`.toLocaleLowerCase('tr').includes(q));
  });

  constructor() {
    this.data.users.load();
    this.data.mobileReleases.load();
    this.data.mobileActivity.load();
  }

  refresh() {
    this.now.set(Date.now());
    this.data.users.load(true);
    this.data.mobileReleases.load(true);
    this.data.mobileActivity.load(true);
  }

  loading = computed(() => this.data.users.loading() || this.data.mobileReleases.loading() || this.data.mobileActivity.loading());

  /** Yayındaki son sürümden eski mi? (Aynı sürümün ara derlemeleri eski sayılmaz.) */
  isOld(u: MobileUser): boolean {
    const l = this.latest();
    return !!l && u.mobile.version.localeCompare(l.version, 'en', { numeric: true }) < 0;
  }

  gradeOf(u: AppUser): string {
    if (u.role !== 'student' && u.role !== 'user') return roleLabel(u.role);
    if (u.grade) return u.grade + '. sınıf';
    return u.gradeLevel ? ((LEVEL_LABELS as Record<string, string>)[u.gradeLevel] ?? u.gradeLevel) : 'Belirtilmemiş';
  }

  private countBy(key: (u: MobileUser) => string) {
    const m = new Map<string, number>();
    for (const u of this.users()) m.set(key(u), (m.get(key(u)) ?? 0) + 1);
    return [...m.entries()].map(([label, value]) => ({ label, value }));
  }

  exportCsv() {
    const head = ['Ad', 'E-posta', 'Sınıf / rol', 'Platform', 'Sürüm', 'Derleme', 'Bildirim', 'İlk açılış', 'Son açılış'];
    const body = this.rows().map((u) => [
      u.displayName,
      u.email,
      this.gradeOf(u),
      PLATFORM_LABELS[u.mobile.platform] ?? u.mobile.platform,
      u.mobile.version,
      u.mobile.build || '',
      u.mobile.push ? 'Açık' : 'Kapalı',
      fmtDateTime(u.mobile.firstAt),
      fmtDateTime(u.mobile.lastAt),
    ]);
    downloadCsv('mobil-kullanicilar.csv', toCsv([head, ...body]));
  }
}
