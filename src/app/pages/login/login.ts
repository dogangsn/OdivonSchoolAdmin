import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { AppVersionService } from '../../core/app-version.service';
import { Icon } from '../../shared/icon';

@Component({
  selector: 'app-login',
  imports: [FormsModule, Icon],
  template: `
    <div class="min-h-screen grid lg:grid-cols-[1.05fr_1fr] bg-canvas dark:bg-canvas-dark">
      <!-- Brand panel -->
      <div class="hidden lg:flex flex-col justify-between p-12 m-3 rounded-[28px] bg-sidebar text-white relative overflow-hidden">
        <div class="absolute inset-0 bg-[radial-gradient(600px_400px_at_10%_0%,rgba(99,102,241,0.45),transparent_60%),radial-gradient(500px_400px_at_100%_100%,rgba(217,70,239,0.35),transparent_60%)]"></div>
        <div class="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,0.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.6)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"></div>

        <div class="flex items-center gap-3 relative">
          <img src="odivon-logo.svg" class="w-11 h-11 rounded-xl shadow-lg shadow-indigo-500/30" alt="" />
          <div>
            <div class="font-extrabold text-lg tracking-tight">Odivon School</div>
            <div class="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-200/70">Yönetim Paneli</div>
          </div>
        </div>

        <div class="relative max-w-lg">
          <h2 class="text-[42px] font-extrabold leading-[1.1] tracking-[-0.02em]">
            Okullarınızı, abonelerinizi ve içeriği
            <span class="bg-gradient-to-r from-indigo-300 via-violet-300 to-fuchsia-300 bg-clip-text text-transparent">tek yerden yönetin.</span>
          </h2>
          <div class="mt-10 grid grid-cols-2 gap-3">
            @for (f of features; track f.text) {
              <div class="p-4 rounded-2xl bg-white/[0.06] ring-1 ring-white/10 backdrop-blur-sm">
                <div class="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-indigo-200 mb-3"><app-icon [name]="f.icon" /></div>
                <div class="text-[13px] font-semibold text-white/85 leading-snug">{{ f.text }}</div>
              </div>
            }
          </div>
        </div>

        <div class="relative flex items-center gap-2 text-xs text-white/50">
          <app-icon name="shield" size="w-4 h-4" /> Yalnızca yönetici hesapları giriş yapabilir.
        </div>
      </div>

      <!-- Form -->
      <div class="flex items-center justify-center p-6 sm:p-10">
        <form class="w-full max-w-[380px]" (ngSubmit)="submit()">
          <div class="lg:hidden flex items-center gap-3 mb-10">
            <img src="odivon-logo.svg" class="w-10 h-10 rounded-xl" alt="" />
            <div class="font-extrabold text-slate-900 dark:text-white">Odivon School</div>
          </div>
          <h1 class="text-[28px] font-extrabold text-slate-900 dark:text-white tracking-[-0.02em]">Tekrar hoş geldiniz</h1>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1.5 mb-8">Devam etmek için yönetici hesabınızla giriş yapın.</p>

          @if (versions.justUpdated(); as v) {
            <div class="mb-5 p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-semibold dark:bg-indigo-500/10 dark:border-indigo-500/20 dark:text-indigo-300">
              Panel v{{ v }} sürümüne güncellendi. Çerezler ve kayıtlı veriler temizlendi, lütfen tekrar giriş yapın.
            </div>
          }
          @if (error()) {
            <div class="mb-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-300">
              <app-icon name="warning" size="w-4 h-4" /> <span>{{ error() }}</span>
            </div>
          }

          <label class="label" for="email">E-posta</label>
          <input id="email" class="input !h-11 mb-5" type="email" name="email" autocomplete="username" placeholder="ad@odivon.com" [(ngModel)]="email" required />
          <label class="label" for="pw">Şifre</label>
          <div class="relative mb-7">
            <input id="pw" class="input !h-11 !pr-11" [type]="showPw() ? 'text' : 'password'" name="password" autocomplete="current-password" placeholder="••••••••" [(ngModel)]="password" required />
            <button type="button" class="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center cursor-pointer"
              [attr.aria-label]="showPw() ? 'Şifreyi gizle' : 'Şifreyi göster'" (click)="showPw.set(!showPw())">
              <app-icon [name]="showPw() ? 'eyeOff' : 'eye'" size="w-4.5 h-4.5" />
            </button>
          </div>
          <button class="btn-primary w-full !h-11 !text-sm" [disabled]="busy()">
            @if (busy()) {
              <span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span> Giriş yapılıyor…
            } @else {
              Giriş yap <app-icon name="chevronRight" size="w-4 h-4" />
            }
          </button>
          <p class="mt-8 text-center text-[11px] text-slate-400">© Odivon School · v{{ versions.version }}</p>
        </form>
      </div>
    </div>
  `,
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);
  versions = inject(AppVersionService);
  email = '';
  password = '';
  busy = signal(false);
  showPw = signal(false);
  features = [
    { icon: 'chart', text: 'Gelir, dönüşüm ve kullanım metrikleri' },
    { icon: 'school', text: 'Okul, öğretmen ve sınıf takibi' },
    { icon: 'receipt', text: 'PayTR ödemeleri ve abonelik geçmişi' },
    { icon: 'book', text: 'Soru havuzu ve onay akışı' },
  ];
  error = signal('');

  async submit() {
    if (!this.email || !this.password) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const state = await this.auth.signIn(this.email.trim(), this.password);
      if (state === 'admin') {
        // Navigation can be refused (e.g. a guard sees a stale state); fall back to a full load.
        const ok = await this.router.navigateByUrl('/', { replaceUrl: true }).catch(() => false);
        if (!ok) location.assign('/');
      } else {
        await this.auth.signOut();
        this.error.set('Bu hesabın yönetici yetkisi yok.');
      }
    } catch (e: any) {
      await this.auth.signOut().catch(() => {});
      const code = e?.code ?? '';
      this.error.set(
        code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')
          ? 'E-posta veya şifre hatalı.'
          : code.includes('too-many-requests')
            ? 'Çok fazla deneme yapıldı, biraz sonra tekrar deneyin.'
            : code.includes('permission-denied') || code.includes('unavailable')
              ? 'Hesap bilgileri okunamadı, lütfen tekrar deneyin.'
            : code.includes('unauthorized-domain')
              ? 'Bu alan adı Firebase Authentication > Settings > Authorized domains listesine eklenmeli.'
              : 'Giriş yapılamadı: ' + (e?.message ?? '')
      );
    } finally {
      this.busy.set(false);
    }
  }
}
