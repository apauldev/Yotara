import { DestroyRef, Injectable } from '@angular/core';

/**
 * Lets the active page handle the global `Q` quick-capture shortcut with its
 * own context (e.g., focusing CaptureBar on Inbox, or pre-seeding Today /
 * Project / Calendar date / Label), falling back to the shell workspace modal
 * on pages without a local task workspace.
 */
@Injectable({
  providedIn: 'root',
})
export class QuickCaptureCoordinatorService {
  private activeHandler: (() => void) | null = null;

  register(handler: () => void, destroyRef: DestroyRef): void {
    this.activeHandler = handler;
    destroyRef.onDestroy(() => {
      if (this.activeHandler === handler) {
        this.activeHandler = null;
      }
    });
  }

  trigger(fallback: () => void): void {
    if (this.activeHandler) {
      this.activeHandler();
      return;
    }
    fallback();
  }
}
