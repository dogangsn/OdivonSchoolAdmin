import { Component, computed, inject, signal } from '@angular/core';
import { DataService } from '../../core/data.service';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { ago, fmtDateTime } from '../../core/metrics';
import { Announcement, AnnouncementAudience } from '../../models/announcement';
import { Icon } from '../../shared/icon';
import { Badge, Empty, PageHeader } from '../../shared/ui';

const AUDIENCES: { value: AnnouncementAudience; label: string }[] = [
  { value: 'all', label: 'Herkes' },
  { value: 'student', label: 'Öğrenciler' },
  { value: 'teacher', label: 'Öğretmenler' },
  { value: 'parent', label: 'Veliler' },
];

const LEVELS: { value: string; label: string; grades: number[] }[] = [
  { value: 'okuloncesi', label: 'Okul öncesi (Minik)', grades: [] },
  { value: 'ilkokul', label: 'İlkokul', grades: [1, 2, 3, 4] },
  { value: 'ortaokul', label: 'Ortaokul', grades: [5, 6, 7, 8] },
  { value: 'lise', label: 'Lise', grades: [9, 10, 11, 12] },
  { value: 'kpss', label: 'KPSS', grades: [] },
];

/** Sık kullanılan sayfalar (bildirime tıklayınca açılır). */
const LINKS: { value: string; label: string }[] = [
  { value: '', label: 'Bağlantı yok' },
  { value: '/panel', label: 'Panel' },
  { value: '/kategoriler', label: 'Test çöz (konular)' },
  { value: '/deneme', label: 'Deneme Merkezi' },
  { value: '/lgs', label: 'LGS' },
  { value: '/yks', label: 'YKS' },
  { value: '/kpss', label: 'KPSS' },
  { value: '/oyunlar', label: 'Oyunlar' },
  { value: '/kutuphane', label: 'Kütüphane' },
  { value: '/fiyatlandirma', label: 'Fiyatlandırma' },
  { value: 'custom', label: 'Başka bir sayfa…' },
];

@Component({
  selector: 'app-notifications',
  imports: [Icon, Badge, Empty, PageHeader],
  template: `
    <app-page-header
      title="Bildirimler"
      subtitle="Üyelere duyuru yayınla. Duyuru sitedeki ve mobil uygulamadaki zilde hemen görünür; bildirime izin veren telefonlara ve tarayıcılara uygulama/site kapalıyken de bildirim olarak gider. Onayladığın yeni sorular da ilgili sınıftaki öğrencilere otomatik bildirilir."
    >
      <button class="btn-ghost" (click)="data.announcements.load(true)" [disabled]="data.announcements.loading()">
        <app-icon name="refresh" size="w-4 h-4" [class.animate-spin]="data.announcements.loading()" /> Yenile
      </button>
    </app-page-header>

    <div class="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-6 items-start">
      <form class="card p-5 space-y-4" (submit)="$event.preventDefault(); publish()">
        <div class="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <app-icon name="send" size="w-4 h-4" /> Yeni duyuru
        </div>

        <div>
          <label class="label">Başlık <span class="text-slate-400 font-medium">({{ title().length }}/80)</span></label>
          <input class="input" maxlength="80" placeholder="Örn. Deneme Merkezi açıldı!" [value]="title()" (input)="title.set($any($event.target).value)" />
        </div>

        <div>
          <label class="label">Mesaj <span class="text-slate-400 font-medium">({{ body().length }}/500)</span></label>
          <textarea class="input" rows="4" maxlength="500" placeholder="Kısa ve net: ne yeni, ne yapmalı?" [value]="body()" (input)="body.set($any($event.target).value)"></textarea>
        </div>

        <div class="grid sm:grid-cols-2 gap-3">
          <div>
            <label class="label">Kime</label>
            <select class="input" [value]="audience()" (change)="audience.set($any($event.target).value)">
              @for (a of audiences; track a.value) {
                <option [value]="a.value">{{ a.label }}</option>
              }
            </select>
          </div>
          <div>
            <label class="label">Tıklayınca açılacak sayfa</label>
            <select class="input" [value]="linkChoice()" (change)="linkChoice.set($any($event.target).value)">
              @for (l of links; track l.value) {
                <option [value]="l.value">{{ l.label }}</option>
              }
            </select>
          </div>
        </div>

        @if (linkChoice() === 'custom') {
          <div>
            <label class="label">Sayfa yolu</label>
            <input class="input" placeholder="/konu/kesir-yarim-ceyrek" [value]="customLink()" (input)="customLink.set($any($event.target).value)" />
            @if (customLink() && !linkOk()) {
              <div class="text-xs text-rose-600 mt-1">Site içinden bir yol yazın; "/" ile başlamalı (ör. /deneme).</div>
            }
          </div>
        }

        @if (audience() === 'all' || audience() === 'student') {
          <div class="grid sm:grid-cols-2 gap-3">
            <div>
              <label class="label">Kademe</label>
              <select class="input" [value]="level()" (change)="level.set($any($event.target).value); grade.set('')">
                <option value="">Tüm kademeler</option>
                @for (l of levels; track l.value) {
                  <option [value]="l.value">{{ l.label }}</option>
                }
              </select>
            </div>
            @if (gradeOptions().length) {
              <div>
                <label class="label">Sınıf</label>
                <select class="input" [value]="grade()" (change)="grade.set($any($event.target).value)">
                  <option value="">Tüm sınıflar</option>
                  @for (g of gradeOptions(); track g) {
                    <option [value]="g">{{ g }}. sınıf</option>
                  }
                </select>
              </div>
            }
          </div>
        }

        <label class="flex items-start gap-2.5 text-sm cursor-pointer select-none">
          <input type="checkbox" class="mt-0.5" [checked]="push()" (change)="push.set($any($event.target).checked)" />
          <span>
            <span class="font-bold text-slate-800 dark:text-slate-100">Telefon ve tarayıcı bildirimi de gönder</span>
            <span class="block text-xs text-slate-500">Kapalıysa yalnızca site ve uygulamadaki zilde görünür.</span>
          </span>
        </label>

        <div class="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 bg-slate-50 dark:bg-white/[0.03]">
          <div class="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Önizleme</div>
          <div class="flex gap-3">
            <div class="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">📣</div>
            <div class="min-w-0">
              <div class="text-sm font-bold text-slate-900 dark:text-white truncate">{{ title() || 'Başlık' }}</div>
              <div class="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line line-clamp-3">{{ body() || 'Mesaj metni' }}</div>
              <div class="text-[11px] text-slate-400 mt-1">school.odivon.com{{ link() || '' }} · {{ targetLabel() }}</div>
            </div>
          </div>
        </div>

        <button type="submit" class="btn-primary w-full justify-center" [disabled]="!canPublish() || busy()">
          <app-icon name="send" size="w-4 h-4" /> {{ busy() ? 'Yayınlanıyor…' : 'Yayınla' }}
        </button>
      </form>

      <div class="card overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 text-sm font-extrabold text-slate-900 dark:text-white">Yayınlanan duyurular</div>
        <ul class="divide-y divide-slate-100 dark:divide-slate-800">
          @for (a of data.announcements.data(); track a.id) {
            <li class="px-5 py-4 flex gap-3">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-bold text-slate-900 dark:text-white">{{ a.title }}</span>
                  <app-badge [tone]="statusTone(a)">{{ statusLabel(a) }}</app-badge>
                </div>
                <div class="text-xs text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-line">{{ a.body }}</div>
                <div class="text-[11px] text-slate-400 mt-1.5">
                  {{ fmtDateTime(a.createdAt) }} ({{ ago(a.createdAt) }}) · {{ describe(a) }}{{ a.link ? ' · ' + a.link : '' }}
                </div>
              </div>
              <button class="btn-ghost btn-sm self-start" title="Sil (zilden de kalkar)" (click)="remove(a)">
                <app-icon name="trash" size="w-4 h-4" />
              </button>
            </li>
          } @empty {
            <li><app-empty icon="bell" title="Henüz duyuru yok" text="İlk duyurunu soldan yayınlayabilirsin." /></li>
          }
        </ul>
      </div>
    </div>
  `,
})
export class Notifications {
  data = inject(DataService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  readonly ago = ago;
  readonly fmtDateTime = fmtDateTime;
  readonly audiences = AUDIENCES;
  readonly levels = LEVELS;
  readonly links = LINKS;

  title = signal('');
  body = signal('');
  audience = signal<AnnouncementAudience>('all');
  level = signal('');
  grade = signal('');
  linkChoice = signal('');
  customLink = signal('');
  push = signal(true);
  busy = signal(false);

  gradeOptions = computed(() => LEVELS.find((l) => l.value === this.level())?.grades ?? []);
  link = computed(() => (this.linkChoice() === 'custom' ? this.customLink().trim() : this.linkChoice()));
  linkOk = computed(() => {
    const l = this.link();
    return !l || (l.startsWith('/') && !l.startsWith('//') && l.length <= 300 && !/\s/.test(l));
  });
  canPublish = computed(() => !!this.title().trim() && !!this.body().trim() && this.linkOk());
  targetLabel = computed(() =>
    this.describe({
      audience: this.audience(),
      level: this.scoped() ? (this.level() as Announcement['level']) || null : null,
      grade: this.scoped() && this.grade() ? Number(this.grade()) : null,
    })
  );

  constructor() {
    this.data.announcements.load();
  }

  private scoped(): boolean {
    return this.audience() === 'all' || this.audience() === 'student';
  }

  describe(a: Pick<Announcement, 'audience' | 'level' | 'grade'>): string {
    const who = AUDIENCES.find((x) => x.value === (a.audience ?? 'all'))?.label ?? 'Herkes';
    const level = a.level ? LEVELS.find((l) => l.value === a.level)?.label ?? a.level : '';
    const grade = a.grade ? `${a.grade}. sınıf` : '';
    return [who, level, grade].filter(Boolean).join(' · ');
  }

  statusLabel(a: Announcement): string {
    switch (a.pushStatus) {
      case 'pending':
        return 'Bildirim sırada';
      case 'sending':
        return 'Gönderiliyor';
      case 'done':
        return a.pushSent ? `${a.pushSent} cihaza gönderildi` : 'Bildirimi açık cihaz yok';
      default:
        return 'Yalnız zil';
    }
  }

  statusTone(a: Announcement) {
    if (a.pushStatus === 'done') return a.pushSent ? ('emerald' as const) : ('slate' as const);
    if (a.pushStatus === 'pending' || a.pushStatus === 'sending') return 'amber' as const;
    return 'slate' as const;
  }

  async publish() {
    if (!this.canPublish() || this.busy()) return;
    const target = this.targetLabel();
    if (!confirm(`"${this.title().trim()}" duyurusu yayınlansın mı?\nKime: ${target}${this.push() ? '\nTelefon/tarayıcı bildirimi de gidecek (geri alınamaz).' : ''}`)) return;
    this.busy.set(true);
    try {
      await this.data.publishAnnouncement(
        {
          title: this.title().trim().slice(0, 80),
          body: this.body().trim().slice(0, 500),
          link: this.link() || null,
          audience: this.audience(),
          level: this.scoped() ? ((this.level() || null) as Announcement['level']) : null,
          grade: this.scoped() && this.grade() ? Number(this.grade()) : null,
          createdBy: this.auth.me()?.displayName ?? '',
        },
        this.push()
      );
      this.toast.success(this.push() ? 'Duyuru yayınlandı, bildirimler gönderiliyor.' : 'Duyuru yayınlandı.');
      this.title.set('');
      this.body.set('');
      // Gönderim sonucu birkaç saniye içinde belgeye yazılır.
      if (this.push()) setTimeout(() => this.data.announcements.load(true), 8000);
    } catch (err) {
      this.toast.error((err as Error)?.message || 'Yayınlanamadı.');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(a: Announcement) {
    if (!confirm(`"${a.title}" silinsin mi? Site ve uygulamadaki zilden kalkar (gönderilmiş bildirimler geri alınamaz).`)) return;
    try {
      await this.data.deleteAnnouncement(a.id);
      this.toast.success('Duyuru silindi.');
    } catch (err) {
      this.toast.error((err as Error)?.message || 'Silinemedi.');
    }
  }
}
