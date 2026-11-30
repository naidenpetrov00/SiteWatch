import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

import { IdentityAuthService } from '../services/identity-auth.service';

export const authGuard: CanMatchFn = (_route, segments) => {
  const authService = inject(IdentityAuthService);

  if (authService.isLoggedIn()) {
    return true;
  }

  const insurance = segments[0]?.path === 'insurance'
    || (segments[0]?.path === 'sites' && segments[2]?.path === 'insurance');
  return inject(Router).parseUrl(insurance ? '/insurance/sign-in' : '/sign-in');
};
