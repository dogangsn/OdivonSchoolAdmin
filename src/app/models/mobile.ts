/** Mobil uygulama (OdivonSchoolMobile) analizi. */

export interface MobileActivity {
  tests: { day: number; count: number }[];
  games: { day: number; count: number }[];
  /** Aynı dönemde web + mobil toplamı. */
  allTests: number;
  allGames: number;
}

/** GitHub'daki bir APK sürümü (etiket "v0.30.0-28"). */
export interface MobileRelease {
  version: string;
  build: number;
  publishedAt: number;
  downloads: number;
  url: string;
}

interface GithubRelease {
  tag_name: string;
  published_at: string | null;
  html_url: string;
  assets: { name: string; download_count: number }[];
}

/**
 * Yalnızca "v<sürüm>-<derleme>" etiketleri, yeniden eskiye. "apk-son" dışarıda
 * kalır: dosyası her derlemede değiştiği için sayacı sıfırlanır.
 */
export function parseReleases(rows: unknown[]): MobileRelease[] {
  return (rows as GithubRelease[])
    .flatMap((r) => {
      const m = /^v(\d+\.\d+\.\d+)-(\d+)$/.exec(r.tag_name);
      if (!m) return [];
      return [
        {
          version: m[1],
          build: Number(m[2]),
          publishedAt: r.published_at ? Date.parse(r.published_at) : 0,
          downloads: r.assets.filter((a) => a.name.endsWith('.apk')).reduce((s, a) => s + a.download_count, 0),
          url: r.html_url,
        },
      ];
    })
    .sort((a, b) => b.build - a.build);
}

export const PLATFORM_LABELS: Record<string, string> = { android: 'Android', ios: 'iOS' };
