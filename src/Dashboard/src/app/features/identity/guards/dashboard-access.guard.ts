import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';

import { AuthSessionService } from '../../../core/auth/services/auth-session.service';

export const dashboardAccessGuard: CanActivateChildFn = route => {
  const session = inject(AuthSessionService);
  if (!session.isInsuranceOnly() || route.pathFromRoot.some(segment => segment.data['insurance'] === true)) {
    return true;
  }

  if (session.isWorker() && route.pathFromRoot.some(segment => segment.data['workerWorkPlans'] === true)) {
    return true;
  }

  return inject(Router).parseUrl('/insurance/requests');
};
