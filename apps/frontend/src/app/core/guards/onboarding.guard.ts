import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService } from '../services/auth-state.service';
import { LogService } from '../services/log.service';

export const onboardingGuard: CanActivateFn = async (_route, state) => {
  const router = inject(Router);
  const authState = inject(AuthStateService);
  const logService = inject(LogService);

  try {
    await authState.initialize();

    if (!authState.isAuthenticated()) {
      return router.parseUrl('/login');
    }

    const needsOnboarding = authState.needsOnboarding();
    const path = state.url.split(/[?#]/, 1)[0];
    const isOnboardingRoute = state.url.startsWith('/onboarding');
    const isHelpRoute = path === '/help' || path.startsWith('/help/');

    if (needsOnboarding && !isOnboardingRoute && !isHelpRoute) {
      return router.parseUrl('/onboarding');
    }

    if (!needsOnboarding && isOnboardingRoute) {
      return router.parseUrl(authState.getPostAuthRedirectUrl());
    }

    return true;
  } catch (error) {
    logService.error('Onboarding guard validation error', error, 'OnboardingGuard');
    return router.parseUrl('/login');
  }
};
