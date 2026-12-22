import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthStateService } from '../../core/services/auth-state.service';
import { NotFoundComponent } from './not-found.component';

describe('NotFoundComponent', () => {
  function setup(state: {
    isAuthenticated: boolean;
    needsOnboarding: boolean;
    workspaceMode?: 'personal' | 'team';
  }) {
    const authStub = {
      isAuthenticated: signal(state.isAuthenticated),
      needsOnboarding: signal(state.needsOnboarding),
      user: signal(state.workspaceMode ? { workspaceMode: state.workspaceMode } : null),
    };

    TestBed.configureTestingModule({
      imports: [NotFoundComponent],
      providers: [provideRouter([]), { provide: AuthStateService, useValue: authStub }],
    });

    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    return element;
  }

  it('links to in-app /help for authenticated personal-mode users who finished onboarding', () => {
    const element = setup({
      isAuthenticated: true,
      needsOnboarding: false,
      workspaceMode: 'personal',
    });

    const helpLink = element.querySelector('a.btn-secondary-action');
    expect(helpLink?.getAttribute('href')).toBe('/help');
    expect(helpLink?.getAttribute('target')).toBeNull();
  });

  it('links to the public help site when unauthenticated', () => {
    const element = setup({
      isAuthenticated: false,
      needsOnboarding: false,
    });

    const helpLink = element.querySelector('a.btn-secondary-action');
    expect(helpLink?.getAttribute('href')).toBe('https://yotara.website/help');
    expect(helpLink?.getAttribute('target')).toBe('_blank');
  });

  it('links to the public help site in team mode or before onboarding completes', () => {
    const teamElement = setup({
      isAuthenticated: true,
      needsOnboarding: false,
      workspaceMode: 'team',
    });
    expect(teamElement.querySelector('a.btn-secondary-action')?.getAttribute('href')).toBe(
      'https://yotara.website/help',
    );

    TestBed.resetTestingModule();

    const onboardingElement = setup({
      isAuthenticated: true,
      needsOnboarding: true,
      workspaceMode: 'personal',
    });
    expect(onboardingElement.querySelector('a.btn-secondary-action')?.getAttribute('href')).toBe(
      'https://yotara.website/help',
    );
  });
});
