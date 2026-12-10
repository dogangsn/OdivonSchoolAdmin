import { Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { UpperCasePipe } from '@angular/common';
import { SupportChat, SupportMessage, SupportService, TOPIC_LABELS, isUnread } from '../../core/support.service';
import { ToastService } from '../../core/toast.service';
import { ago, fmtDateTime } from '../../core/metrics';
import { Icon } from '../../shared/icon';
import { Avatar, Badge, Empty, PageHeader } from '../../shared/ui';

type Tab = 'open' | 'waiting' | 'closed' | 'all';

const ROLE_LABELS: Record<string, string> = {
  student: 'Öğrenci',
  teacher: 'Öğretmen',
  parent: 'Veli',
  admin: 'Yönetici',
  guest: 'Misafir',
};

const QUICK_REPLIES = [
  'Merhaba, hemen yardımcı oluyorum.',
  'Konuyu inceliyorum, birkaç dakika içinde dönüş yapacağım.',
  'Okul lisansı için okul adınızı ve öğretmen sayısını yazar mısınız? Size özel teklif hazırlayalım.',
  'Sorun çözüldü mü? Başka bir konuda yardımcı olabilir miyim?',
  'Teşekkür ederiz, iyi çalışmalar dileriz! 🌟',
];

function device(ua: string): string {
  if (!ua) return '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' · ');
}

@Component({
  selector: 'app-support',
  imports: [RouterLink, UpperCasePipe, Icon, Avatar, Badge, Empty, PageHeader],
  // Sayfa, üst çubuk (68px) ve <main> dikey boşlukları dışındaki ekran yüksekliğini doldurur;
  // sohbet kartı kalan alanı alır, liste ve mesajlar kendi içinde kayar.
  host: { class: 'flex flex-col h-[calc(100dvh-68px-48px)] lg:h-[calc(100dvh-68px-64px)] min-h-[560px]' },
  template: `
    <app-page-header title="Canlı Destek" subtitle="Sitedeki sohbet balonundan gelen mesajlar anlık düşer; cevabınız kullanıcının ekranında hemen görünür.">
      <button class="btn-ghost" (click)="toggleNotify()">
        <app-icon name="bell" size="w-4 h-4" /> {{ support.notifyOn() ? 'Bildirimler açık' : 'Tarayıcı bildirimi aç' }}
      </button>
      <button class="btn-ghost" (click)="toggleEnabled()" [title]="support.enabled() ? 'Balonu sitede gizle' : 'Balonu sitede göster'">
        <span class="w-2.5 h-2.5 rounded-full" [class]="support.enabled() ? 'bg-emerald-500' : 'bg-slate-400'"></span>
        {{ support.enabled() ? 'Balon açık' : 'Balon kapalı' }}
      </button>
    </app-page-header>

    @if (support.error()) {
      <div class="card p-4 mb-4 text-sm text-rose-600 shrink-0">{{ support.error() }}</div>
    }

    <div class="card overflow-hidden grid grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)] flex-1 min-h-0">
      <!-- Sohbet listesi -->
      <aside class="flex-col min-h-0 min-w-0 border-r border-slate-100 dark:border-slate-800" [class]="current() ? 'hidden lg:flex' : 'flex'">
        <div class="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2">
          <div class="flex flex-wrap gap-1">
            @for (t of tabs; track t.key) {
              <button class="btn-sm flex-auto !px-2 !gap-1 !text-[11px]" [class]="tab() === t.key ? 'btn-primary' : 'btn-ghost'" (click)="tab.set(t.key)">
                {{ t.label }} <span class="opacity-70">{{ count(t.key) }}</span>
              </button>
            }
          </div>
          <div class="relative">
            <app-icon name="search" size="w-4 h-4" class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input class="input !pl-9 !py-2 text-sm" placeholder="Ad, e-posta, mesaj" [value]="q()" (input)="q.set($any($event.target).value)" />
          </div>
        </div>
        <ul class="flex-1 overflow-y-auto custom-scroll">
          @for (c of list(); track c.id) {
            <li>
              <a [routerLink]="['/destek', c.id]"
                class="flex gap-3 px-3 py-3 border-b border-slate-50 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                [class]="c.id === id() ? 'bg-indigo-50 dark:bg-indigo-500/10' : ''">
                <app-avatar [name]="c.name" [size]="36" />
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="text-sm text-slate-900 dark:text-white truncate" [class]="unread(c) ? 'font-extrabold' : 'font-bold'">{{ c.name || 'Ziyaretçi' }}</span>
                    @if (c.kind === 'guest') { <app-badge tone="slate">Misafir</app-badge> }
                    @if (c.flagged) { <app-badge tone="amber">Şüpheli</app-badge> }
                    <span class="ml-auto text-[11px] text-slate-400 whitespace-nowrap">{{ ago(c.lastAt) }}</span>
                  </div>
                  <div class="flex items-center gap-2 mt-0.5">
                    <span class="text-xs truncate flex-1" [class]="unread(c) ? 'text-slate-900 dark:text-white font-semibold' : 'text-slate-500'">
                      {{ c.lastFrom === 'admin' ? 'Siz: ' : '' }}{{ c.lastText }}
                    </span>
                    @if (unread(c)) { <span class="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0"></span> }
                  </div>
                </div>
              </a>
            </li>
          } @empty {
            <li><app-empty icon="chat" [title]="support.loaded() ? 'Sohbet yok' : 'Yükleniyor…'" [text]="support.loaded() ? 'Sitedeki balondan yeni mesaj gelince burada görünür.' : ''" /></li>
          }
        </ul>
      </aside>

      <!-- Sohbet -->
      <section class="flex-col min-h-0 min-w-0" [class]="current() ? 'flex' : 'hidden lg:flex'">
        @if (current(); as c) {
          <header class="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <button class="lg:hidden btn-ghost btn-sm !px-2" (click)="back()" aria-label="Listeye dön"><app-icon name="chevronLeft" size="w-4 h-4" /></button>
            <app-avatar [name]="c.name" [size]="38" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 flex-wrap">
                @if (c.uid) {
                  <a [routerLink]="['/kullanicilar', c.uid]" class="font-extrabold text-slate-900 dark:text-white hover:text-indigo-600 truncate">{{ c.name }}</a>
                } @else {
                  <span class="font-extrabold text-slate-900 dark:text-white truncate">{{ c.name || 'Ziyaretçi' }}</span>
                }
                <app-badge [tone]="c.kind === 'guest' ? 'slate' : 'indigo'">{{ role(c.role) }}</app-badge>
                @if (c.plan && c.plan !== 'free') { <app-badge tone="purple">{{ c.plan | uppercase }}</app-badge> }
                <app-badge [tone]="statusTone(c.status)">{{ statusLabel(c.status) }}</app-badge>
              </div>
              <div class="text-xs text-slate-500 truncate">
                {{ c.email || 'e-posta yok' }} · {{ topic(c.topic) }} · {{ c.pageUrl }} @if (device(c.userAgent)) { · {{ device(c.userAgent) }} }
              </div>
            </div>
            @if (c.status === 'closed') {
              <button class="btn-ghost btn-sm" (click)="setStatus(c, 'open')">Yeniden aç</button>
            } @else {
              <button class="btn-ghost btn-sm" (click)="setStatus(c, 'closed')" title="Sohbeti kapat"><app-icon name="check" size="w-4 h-4" /> <span class="hidden sm:inline">Kapat</span></button>
            }
            <button class="btn-ghost btn-sm !text-rose-600" (click)="block(c)" title="Bu kişiden mesaj alma"><app-icon name="ban" size="w-4 h-4" /></button>
            <button class="btn-ghost btn-sm !text-rose-600" (click)="remove(c)" title="Sohbeti sil"><app-icon name="trash" size="w-4 h-4" /></button>
          </header>

          <div #scroller class="flex-1 overflow-y-auto custom-scroll px-4 py-4 space-y-2 bg-slate-50/60 dark:bg-transparent">
            <div class="text-center text-[11px] text-slate-400 mb-2">Sohbet başladı: {{ fmtDateTime(c.createdAt) }}</div>
            @for (m of messages(); track m.id) {
              <div class="flex" [class.justify-end]="m.from === 'admin'">
                <div class="max-w-[75%] rounded-2xl px-3.5 py-2 text-sm shadow-sm"
                  [class]="m.from === 'admin' ? 'bg-indigo-600 text-white rounded-br-md' : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-md border border-slate-100 dark:border-slate-700'">
                  <div class="whitespace-pre-wrap break-words">{{ m.text }}</div>
                  <div class="text-[10px] mt-1 text-right" [class]="m.from === 'admin' ? 'text-indigo-200' : 'text-slate-400'">
                    {{ m.from === 'admin' ? m.senderName + ' · ' : '' }}{{ time(m.createdAt) }}
                  </div>
                </div>
              </div>
            }
          </div>

          <div class="border-t border-slate-100 dark:border-slate-800 p-3 space-y-2">
            <div class="flex flex-wrap gap-1.5 max-h-[70px] overflow-y-auto custom-scroll">
              @for (r of quickReplies; track r) {
                <button class="btn-ghost btn-sm !text-xs max-w-full min-w-0" [title]="r" (click)="useQuick(r)"><span class="truncate">{{ r }}</span></button>
              }
            </div>
            <form class="flex gap-2 items-end min-w-0" (submit)="$event.preventDefault(); send()">
              <textarea #box class="input flex-1 min-w-0 !min-h-[44px] max-h-40 resize-none" rows="2" maxlength="2000"
                placeholder="Cevabınızı yazın (Enter gönderir, Shift+Enter yeni satır)"
                [value]="draft()" (input)="onInput($any($event.target).value)" (keydown.enter)="onEnter($any($event))"></textarea>
              <button type="submit" class="btn-primary !h-11 shrink-0" [disabled]="sending() || !draft().trim()">
                <app-icon name="send" size="w-4 h-4" /> <span class="hidden sm:inline">Gönder</span>
              </button>
            </form>
          </div>
        } @else {
          <div class="flex-1 flex items-center justify-center">
            <app-empty icon="chat" title="Bir sohbet seçin" text="Soldaki listeden bir sohbet açın. Yeni mesajlarda ses çalar ve sekme başlığında sayı görünür." />
          </div>
        }
      </section>
    </div>
  `,
})
export class Support implements OnDestroy {
  support = inject(SupportService);
  private toast = inject(ToastService);
  private router = inject(Router);

  /** Rota parametresi (/destek/:id). */
  id = input<string | undefined>(undefined);

  readonly tabs: { key: Tab; label: string }[] = [
    { key: 'open', label: 'Bekleyen' },
    { key: 'waiting', label: 'Cevaplandı' },
    { key: 'closed', label: 'Kapalı' },
    { key: 'all', label: 'Tümü' },
  ];
  readonly quickReplies = QUICK_REPLIES;
  readonly ago = ago;
  readonly fmtDateTime = fmtDateTime;
  readonly device = device;
  readonly unread = isUnread;

  tab = signal<Tab>('open');
  q = signal('');
  draft = signal('');
  sending = signal(false);
  messages = signal<SupportMessage[]>([]);
  private stop?: () => void;
  private scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');
  private box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private drafts = new Map<string, string>();

  current = computed(() => {
    const id = this.id();
    return id ? (this.support.chats().find((c) => c.id === id) ?? null) : null;
  });

  list = computed(() => {
    const t = this.tab();
    const q = this.q().trim().toLocaleLowerCase('tr');
    return this.support
      .chats()
      .filter((c) => t === 'all' || c.status === t)
      .filter((c) => !q || `${c.name} ${c.email} ${c.lastText}`.toLocaleLowerCase('tr').includes(q));
  });

  constructor() {
    // Açılan sohbetin mesajlarını dinle.
    effect((onCleanup) => {
      const id = this.id();
      untracked(() => {
        this.support.activeId.set(id ?? null);
        this.messages.set([]);
        if (!id) return;
        this.draft.set(this.drafts.get(id) ?? '');
        this.stop = this.support.watchMessages(id, (m) => {
          this.messages.set(m);
          this.support.markSeen(id);
          queueMicrotask(() => setTimeout(() => this.scrollDown(), 0));
        });
      });
      onCleanup(() => {
        this.stop?.();
        this.stop = undefined;
      });
    });
    // Sohbet listesi geldiğinde de okundu say (mesajlar zaten açıkken).
    effect(() => {
      const c = this.current();
      if (c && isUnread(c) && document.visibilityState === 'visible') untracked(() => this.support.markSeen(c.id));
    });
  }

  ngOnDestroy(): void {
    this.stop?.();
    this.support.activeId.set(null);
  }

  count(t: Tab): number {
    const all = this.support.chats();
    return t === 'all' ? all.length : all.filter((c) => c.status === t).length;
  }

  role(r: string): string {
    return ROLE_LABELS[r] ?? r ?? '';
  }
  topic(t: string): string {
    return TOPIC_LABELS[t] ?? 'Diğer';
  }
  statusLabel(s: SupportChat['status']): string {
    return s === 'open' ? 'Cevap bekliyor' : s === 'waiting' ? 'Cevaplandı' : 'Kapalı';
  }
  statusTone(s: SupportChat['status']): 'amber' | 'emerald' | 'slate' {
    return s === 'open' ? 'amber' : s === 'waiting' ? 'emerald' : 'slate';
  }
  time(ms: number): string {
    const d = new Date(ms);
    const today = new Date().toDateString() === d.toDateString();
    return today
      ? d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  private scrollDown(): void {
    const el = this.scroller()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  back(): void {
    this.router.navigate(['/destek']);
  }

  onInput(v: string): void {
    this.draft.set(v);
    const id = this.id();
    if (id) {
      this.drafts.set(id, v);
      if (v.trim()) this.support.typing(id);
    }
  }

  onEnter(e: KeyboardEvent): void {
    if (e.shiftKey) return;
    e.preventDefault();
    void this.send();
  }

  useQuick(r: string): void {
    const cur = this.draft().trim();
    this.onInput(cur ? `${cur} ${r}` : r);
    this.box()?.nativeElement.focus();
  }

  async send(): Promise<void> {
    const id = this.id();
    const text = this.draft().trim();
    if (!id || !text || this.sending()) return;
    this.sending.set(true);
    try {
      await this.support.reply(id, text);
      this.draft.set('');
      this.drafts.delete(id);
    } catch (err) {
      console.error(err);
      this.toast.error('Cevap gönderilemedi.');
    } finally {
      this.sending.set(false);
    }
  }

  async setStatus(c: SupportChat, s: SupportChat['status']): Promise<void> {
    try {
      await this.support.setStatus(c.id, s);
      this.toast.success(s === 'closed' ? 'Sohbet kapatıldı.' : 'Sohbet yeniden açıldı.');
    } catch {
      this.toast.error('Durum değiştirilemedi.');
    }
  }

  async block(c: SupportChat): Promise<void> {
    if (!confirm(`${c.name || 'Bu kişi'} canlı destekten engellensin mi? Yeni mesaj gönderemez.`)) return;
    try {
      const what = await this.support.block(c);
      this.toast.success(`${what} engellendi (1 dakika içinde geçerli olur).`);
    } catch (err) {
      this.toast.error((err as Error).message || 'Engellenemedi.');
    }
  }

  async remove(c: SupportChat): Promise<void> {
    if (!confirm('Bu sohbet ve tüm mesajları kalıcı olarak silinsin mi?')) return;
    try {
      await this.support.remove(c.id);
      this.toast.success('Sohbet silindi.');
      this.back();
    } catch {
      this.toast.error('Silinemedi.');
    }
  }

  async toggleNotify(): Promise<void> {
    try {
      await this.support.toggleNotify();
      if (this.support.notifyOn()) this.toast.success('Panel açıkken yeni mesajlarda tarayıcı bildirimi gelecek.');
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }

  async toggleEnabled(): Promise<void> {
    const on = !this.support.enabled();
    if (!on && !confirm('Sohbet balonu sitede kapatılsın mı? Kullanıcılar yeni mesaj gönderemez.')) return;
    try {
      await this.support.setEnabled(on);
      this.toast.success(on ? 'Balon sitede açıldı.' : 'Balon sitede kapatıldı.');
    } catch {
      this.toast.error('Değiştirilemedi.');
    }
  }
}
