import { Component, inject } from '@angular/core';
import { AppVersionService } from '../core/app-version.service';
import { Icon } from './icon';

/** "Yeni sürüm yayınlandı" modalı. */
@Component({
  selector: 'app-update-modal',
  imports: [Icon],
  template: `
    @if (versions.available(); as remote) {
      <div class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
        role="dialog" aria-modal="true" aria-labelledby="um-title">
        <div class="card w-full max-w-md p-6 text-center">
          <div class="mx-auto mb-3 w-12 h-12 rounded-2xl grid place-items-center bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
            <app-icon name="sparkles" size="w-6 h-6" />
          </div>
          <h2 id="um-title" class="text-lg font-black text-slate-900 dark:text-white">Yeni sürüm yayınlandı</h2>
          <p class="mt-1 text-sm font-bold text-indigo-600 dark:text-indigo-300">
            v{{ versions.version }} → v{{ remote.version || remote.build }}
          </p>
          <p class="mt-3 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            Güncellemede oturumunuz kapatılacak, çerezler ve tarayıcıdaki kayıtlı veriler temizlenecek.
            Ardından giriş sayfasına yönlendirileceksiniz.
          </p>
          <div class="mt-5 flex gap-2 justify-center flex-wrap">
            <button class="btn-ghost" type="button" [disabled]="versions.updating()" (click)="versions.postpone()">Daha sonra</button>
            <button class="btn-primary" type="button" [disabled]="versions.updating()" (click)="versions.applyUpdate()">
              {{ versions.updating() ? 'Güncelleniyor…' : 'Şimdi güncelle' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class UpdateModal {
  versions = inject(AppVersionService);
}
