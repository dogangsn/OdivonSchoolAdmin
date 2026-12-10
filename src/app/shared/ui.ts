import { Component, computed, input } from '@angular/core';
import { Icon } from './icon';

type Tone = 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'purple' | 'slate';

const TONES: Record<Tone, string> = {
  indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300',
  purple: 'bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-slate-300',
};

/** Solid gradient tiles used by KPI cards. */
const TILES: Record<Tone, string> = {
  indigo: 'from-indigo-500 to-violet-500 shadow-indigo-500/30',
  emerald: 'from-emerald-500 to-teal-500 shadow-emerald-500/30',
  amber: 'from-amber-400 to-orange-500 shadow-amber-500/30',
  rose: 'from-rose-500 to-pink-500 shadow-rose-500/30',
  sky: 'from-sky-500 to-blue-500 shadow-sky-500/30',
  purple: 'from-purple-500 to-fuchsia-500 shadow-purple-500/30',
  slate: 'from-slate-500 to-slate-700 shadow-slate-500/30',
};

const GLOWS: Record<Tone, string> = {
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  sky: 'bg-sky-500',
  purple: 'bg-purple-500',
  slate: 'bg-slate-500',
};

const BADGES: Record<Tone, string> = {
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/20',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20',
  amber: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/20',
  rose: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/20',
  sky: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/20',
  purple: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/10 dark:text-purple-300 dark:border-purple-500/20',
  slate: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-white/[0.04] dark:text-slate-300 dark:border-white/10',
};

/** Executive KPI card. */
@Component({
  selector: 'app-kpi',
  imports: [Icon],
  template: `
    <div class="card card-hover relative overflow-hidden p-4 sm:p-6 h-full">
      <div class="pointer-events-none absolute -right-10 -top-10 w-32 h-32 rounded-full opacity-[0.08] dark:opacity-[0.14] blur-2xl" [class]="glowCls()"></div>
      <div class="relative flex items-start justify-between gap-3">
        <span class="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 pt-1 min-w-0">{{ label() }}</span>
        <div class="w-8 h-8 sm:w-10 sm:h-10 shrink-0 rounded-xl flex items-center justify-center text-white bg-gradient-to-br shadow-lg ring-1 ring-white/20" [class]="tileCls()">
          <app-icon [name]="icon()" size="w-4 h-4 sm:w-5 sm:h-5" />
        </div>
      </div>
      <div class="relative mt-3 flex items-end gap-2.5 flex-wrap">
        <div class="text-2xl sm:text-[34px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-none tabular-nums">{{ value() }}</div>
        @if (delta() !== null) {
          <span class="mb-0.5 inline-flex items-center gap-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded-md"
            [class]="delta()! >= 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'">
            <app-icon [name]="delta()! >= 0 ? 'arrowUp' : 'arrowDown'" size="w-3 h-3" />%{{ abs(delta()!) }}
          </span>
        }
      </div>
      @if (hint()) {
        <div class="relative text-xs font-medium text-slate-500 dark:text-slate-400 mt-2">{{ hint() }}</div>
      }
      <ng-content />
    </div>
  `,
})
export class Kpi {
  label = input.required<string>();
  value = input.required<string | number>();
  icon = input('chart');
  tone = input<Tone>('indigo');
  hint = input('');
  delta = input<number | null>(null);
  toneCls = computed(() => TONES[this.tone()]);
  tileCls = computed(() => TILES[this.tone()]);
  glowCls = computed(() => GLOWS[this.tone()]);
  abs = Math.abs;
}

@Component({
  selector: 'app-badge',
  template: `<span class="inline-flex items-center gap-1 h-[22px] px-2 rounded-md border text-[11px] font-bold whitespace-nowrap" [class]="cls()"><ng-content /></span>`,
})
export class Badge {
  tone = input<Tone>('slate');
  cls = computed(() => BADGES[this.tone()]);
}

@Component({
  selector: 'app-avatar',
  template: `<div class="rounded-full flex items-center justify-center font-bold text-white shrink-0 shadow-sm ring-2 ring-white dark:ring-slate-900"
    [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="size() * 0.38" [style.background]="bg()">{{ initials() }}</div>`,
})
export class Avatar {
  name = input('');
  size = input(36);
  initials = computed(() => {
    const parts = (this.name() || '?').trim().split(/[\s@._]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toLocaleUpperCase('tr');
  });
  bg = computed(() => {
    let h = 0;
    for (const ch of this.name() || '?') h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `linear-gradient(135deg, hsl(${h} 70% 58%), hsl(${(h + 40) % 360} 70% 48%))`;
  });
}

/** Page header: title, subtitle and an actions slot. */
@Component({
  selector: 'app-page-header',
  template: `
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
      <div class="min-w-0">
        <h1 class="text-[26px] sm:text-[30px] font-extrabold text-slate-900 dark:text-white tracking-[-0.02em] leading-tight">{{ title() }}</h1>
        @if (subtitle()) {
          <p class="text-sm font-medium text-slate-500 dark:text-slate-400 mt-1.5 max-w-3xl">{{ subtitle() }}</p>
        }
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:shrink-0"><ng-content /></div>
    </div>
  `,
})
export class PageHeader {
  title = input.required<string>();
  subtitle = input('');
}

@Component({
  selector: 'app-empty',
  imports: [Icon],
  template: `
    <div class="flex flex-col items-center justify-center text-center py-12 px-6">
      <div class="w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-50 to-slate-100 dark:from-white/[0.06] dark:to-white/[0.02] ring-1 ring-slate-200/80 dark:ring-white/10 text-slate-400 flex items-center justify-center mb-4 shadow-sm">
        <app-icon [name]="icon()" size="w-6 h-6" />
      </div>
      <div class="text-sm font-bold text-slate-700 dark:text-slate-200">{{ title() }}</div>
      @if (text()) {
        <div class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">{{ text() }}</div>
      }
    </div>
  `,
})
export class Empty {
  icon = input('doc');
  title = input.required<string>();
  text = input('');
}
