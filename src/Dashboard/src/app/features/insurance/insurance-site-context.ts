import { Signal, computed, inject } from '@angular/core';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { InsuranceService } from './insurance.service';

export function injectInsuranceSiteContext(siteId: Signal<string>) {
  const insurance = inject(InsuranceService);
  const managedSites = injectQuery(() => insurance.managedSitesOptions());
  const site = computed(() => {
    if (managedSites.isError()) return undefined;
    const id = siteId().toLowerCase();
    return managedSites.data()?.find(item => item.id.toLowerCase() === id);
  });
  const canManage = computed(() => Boolean(site()));
  const name = computed(() => site()?.name);

  return { canManage, name, managedSites };
}
