import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AppVersionService } from '../core/app-version.service';
import { ToastService } from '../core/toast.service';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { SupportService } from '../core/support.service';
import { ThemeService } from '../core/theme.service';
import { Icon } from '../shared/icon';
import { Avatar } from '../shared/ui';
import { environment } from '../../environments/environment';
import { AppUser } from '../models/user';

interface NavItem {
  path: string;
  label: string;
  icon: string;
  exact?: boolean;
  badge?: () => number;
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Avatar],
  templateUrl: './shell.html',
  host: { '(document:keydown)': 'onKey($event)' },
})
export class Shell {
  auth = inject(AuthService);
  data = inject(DataService);
  support = inject(SupportService);
  theme = inject(ThemeService);
  private router = inject(Router);
  versions = inject(AppVersionService);
  private toast = inject(ToastService);

  async checkUpdate() {
    if (!(await this.versions.checkForUpdate(true))) this.toast.success('Panel güncel: v' + this.versions.version);
  }
  appUrl = environment.appUrl;

  mobileOpen = signal(false);
  search = signal('');
  searchOpen = signal(false);

  url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => (e as NavigationEnd).urlAfterRedirects)
    ),
    { initialValue: this.router.url }
  );

  unverifiedTeachers = computed(() => this.data.users.data().filter((u) => u.role === 'teacher' && !u.teacherVerified).length);

  groups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Genel',
      items: [
        { path: '/', label: 'Genel Bakış', icon: 'home', exact: true },
        { path: '/destek', label: 'Canlı Destek', icon: 'chat', badge: () => this.support.pending() },
        { path: '/bildirimler', label: 'Bildirimler', icon: 'bell' },
        { path: '/aktivite', label: 'Aktivite ve Kullanım', icon: 'pulse' },
        { path: '/buyume', label: 'Büyüme Analizi', icon: 'chart' },
        { path: '/mobil', label: 'Mobil Uygulama', icon: 'phone' },
        { path: '/duello', label: 'Düello', icon: 'game' },
      ],
    },
    {
      title: 'Müşteriler',
      items: [
        { path: '/kullanicilar', label: 'Kullanıcılar', icon: 'users' },
        { path: '/okullar', label: 'Okullar ve Sınıflar', icon: 'school', badge: () => this.unverifiedTeachers() },
        { path: '/lisanslar', label: 'Okul Lisansları', icon: 'school' },
        { path: '/abonelikler', label: 'Abonelikler', icon: 'card' },
        { path: '/odemeler', label: 'Ödemeler', icon: 'receipt' },
      ],
    },
    {
      title: 'İçerik',
      items: [
        { path: '/icerik', label: 'İçerik Performansı', icon: 'fire' },
        { path: '/soru-havuzu', label: 'Soru Havuzu', icon: 'book' },
        { path: '/onay', label: 'Soru Onayı', icon: 'check' },
      ],
    },
    {
      title: 'Sistem',
      items: [{ path: '/kayitlar', label: 'İşlem Kayıtları', icon: 'history' }],
    },
  ];

  pageTitle = computed(() => {
    const u = this.url().split('?')[0];
    if (u.startsWith('/siniflar')) return 'Okullar ve Sınıflar';
    for (const g of this.groups) for (const i of g.items) if (i.exact ? u === i.path : u.startsWith(i.path) && i.path !== '/') return i.label;
    return u === '/' ? 'Genel Bakış' : 'Yönetim';
  });

  pageGroup = computed(() => {
    const u = this.url().split('?')[0];
    if (u.startsWith('/siniflar') || u.startsWith('/okullar')) return 'Müşteriler';
    for (const g of this.groups) for (const i of g.items) if (i.exact ? u === i.path : u.startsWith(i.path) && i.path !== '/') return g.title;
    return 'Genel';
  });

  private searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  onKey(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.searchBox()?.nativeElement.focus();
    }
  }

  results = computed<AppUser[]>(() => {
    const q = this.search().trim().toLocaleLowerCase('tr');
    if (q.length < 2) return [];
    return this.data.users
      .data()
      .filter((u) => `${u.displayName ?? ''} ${u.email ?? ''} ${u.school ?? ''} ${u.username ?? ''}`.toLocaleLowerCase('tr').includes(q))
      .slice(0, 8);
  });

  constructor() {
    // Users feed the sidebar badge and global search.
    this.data.users.load();
    // Canlı destek: tüm panel sayfalarında yeni mesaj sesi, rozet ve sekme başlığı.
    this.support.start();
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.mobileOpen.set(false);
      setTimeout(() => this.support.updateTitle(), 0);
    });
  }

  open(u: AppUser) {
    this.search.set('');
    this.searchOpen.set(false);
    this.router.navigate(['/kullanicilar', u.uid]);
  }

  async logout() {
    await this.auth.signOut();
    this.router.navigate(['/giris']);
  }
}
