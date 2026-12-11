import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';

interface DashboardThemeWindow extends Window {
  siteWatchTheme?: {
    readonly preference: ThemePreference;
    setPreference(preference: ThemePreference): ThemePreference;
  };
}

@Injectable({ providedIn: 'root' })
export class ThemePreferenceService {
  private readonly browserTheme =
    (inject(DOCUMENT).defaultView as DashboardThemeWindow | null)?.siteWatchTheme;
  private readonly currentPreference = signal<ThemePreference>(
    this.browserTheme?.preference ?? 'system'
  );

  readonly preference = this.currentPreference.asReadonly();

  setPreference(preference: ThemePreference): void {
    if (this.browserTheme) {
      this.currentPreference.set(this.browserTheme.setPreference(preference));
    }
  }
}
