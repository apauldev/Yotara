import { Injectable, effect, inject, signal } from '@angular/core';
import type { ProjectColor } from '@yotara/shared';
import { AuthStateService } from './auth-state.service';

/**
 * In-memory draft for the calendar source form so navigating to the in-app
 * help guide and back does not discard unsaved input. Intentionally kept in
 * RAM only (never localStorage or sessionStorage) because ICS URLs act like
 * credentials.
 */
@Injectable({ providedIn: 'root' })
export class CalendarSourceDraftService {
  private readonly authState = inject(AuthStateService);
  private ownerId: string | null = null;

  readonly url = signal('');
  readonly name = signal('');
  readonly color = signal<ProjectColor>('teal');

  constructor() {
    effect(() => {
      const userId = this.authState.currentUserId();
      if (userId !== this.ownerId) {
        this.ownerId = userId;
        this.clear();
      }
    });
  }

  clear(): void {
    this.url.set('');
    this.name.set('');
    this.color.set('teal');
  }
}
