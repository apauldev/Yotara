import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, OnDestroy, inject, signal } from '@angular/core';
import { detectMacPlatform } from '../constants/shortcuts';
import { PreferencesStore } from './preferences-store.service';

export type ShortcutPrefix = 'g';

export interface ShortcutBinding {
  readonly id: string;
  readonly key: string;
  readonly prefix?: ShortcutPrefix;
  readonly shift?: 'optional' | 'required' | 'forbidden';
  readonly handler: () => void;
}

const CHORD_TIMEOUT_MS = 800;
const TEXT_INPUT_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]';
export const BLOCKING_OVERLAY_SELECTOR =
  '[role="dialog"], [aria-modal="true"], [role="menu"], .quick-actions-panel, .tip-backdrop';

export function hasBlockingOverlay(doc: Document): boolean {
  return doc.querySelector(BLOCKING_OVERLAY_SELECTOR) !== null;
}

export function isModKeyEvent(event: KeyboardEvent, isMac: boolean): boolean {
  if (event.shiftKey || event.altKey || isAltGraphEvent(event)) {
    return false;
  }
  return isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

export function isAltGraphEvent(event: KeyboardEvent): boolean {
  return typeof event.getModifierState === 'function' && event.getModifierState('AltGraph');
}

/**
 * Coordinates global single-key and `G`-chord keyboard shortcuts for the
 * personal shell. Shortcuts are suppressed while typing, during IME
 * composition, when Alt/AltGraph/system modifiers are held, or when a
 * modal/menu overlay is open.
 */
@Injectable({
  providedIn: 'root',
})
export class KeyboardShortcutService implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(PreferencesStore);

  readonly isMac = detectMacPlatform();
  readonly pendingPrefix = signal<ShortcutPrefix | null>(null);

  private readonly singleBindings = new Map<string, ShortcutBinding>();
  private readonly chordBindings = new Map<string, ShortcutBinding>();
  private chordTimer: ReturnType<typeof setTimeout> | null = null;
  private attached = false;

  ngOnDestroy(): void {
    this.clearPendingPrefix();
  }

  /**
   * Attaches the global document listeners for the lifetime of `destroyRef`
   * (typically the personal shell). Returns immediately when already wired
   * for that component's lifecycle.
   */
  attach(destroyRef: DestroyRef): void {
    if (this.attached) {
      return;
    }
    this.attached = true;

    const onKeydown = (event: KeyboardEvent) => this.handleKeydown(event);
    const onWindowBlur = () => this.clearPendingPrefix();

    this.document.addEventListener('keydown', onKeydown, { capture: true });
    const win = this.document.defaultView;
    win?.addEventListener('blur', onWindowBlur);

    destroyRef.onDestroy(() => {
      this.document.removeEventListener('keydown', onKeydown, { capture: true });
      win?.removeEventListener('blur', onWindowBlur);
      this.clearPendingPrefix();
      this.attached = false;
    });
  }

  register(binding: ShortcutBinding, destroyRef?: DestroyRef): () => void {
    const normalizedKey = this.normalizeKey(binding.key);
    const targetMap = binding.prefix ? this.chordBindings : this.singleBindings;
    const mapKey = binding.prefix ? `${binding.prefix}:${normalizedKey}` : normalizedKey;

    targetMap.set(mapKey, binding);

    const unregister = () => {
      if (targetMap.get(mapKey) === binding) {
        targetMap.delete(mapKey);
      }
    };

    destroyRef?.onDestroy(unregister);
    return unregister;
  }

  clearPendingPrefix(): void {
    if (this.chordTimer !== null) {
      clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    this.pendingPrefix.set(null);
  }

  handleKeydown(event: KeyboardEvent): void {
    if (this.preferences.keyboardShortcutsEnabled?.() === false) {
      this.clearPendingPrefix();
      return;
    }

    if (event.defaultPrevented || event.repeat) {
      return;
    }

    if (event.isComposing || event.key === 'Dead' || event.key === 'Process') {
      return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey || isAltGraphEvent(event)) {
      this.clearPendingPrefix();
      return;
    }

    if (this.isTextInputTarget(event.target) || this.hasBlockingOverlay()) {
      this.clearPendingPrefix();
      return;
    }

    const activePrefix = this.pendingPrefix();
    if (activePrefix) {
      this.clearPendingPrefix();

      if (event.key === 'Escape') {
        event.preventDefault();
        return;
      }

      const chordKey = `${activePrefix}:${this.normalizeKey(event.key)}`;
      const chordBinding = this.chordBindings.get(chordKey);
      if (chordBinding && this.matchesShift(chordBinding, event)) {
        event.preventDefault();
        chordBinding.handler();
      }
      return;
    }

    const normalizedKey = this.normalizeKey(event.key);
    if (normalizedKey === 'g' && !event.shiftKey && this.hasChordsFor('g')) {
      event.preventDefault();
      this.startPrefix('g');
      return;
    }

    const binding = this.singleBindings.get(normalizedKey);
    if (!binding || !this.matchesShift(binding, event)) {
      return;
    }

    event.preventDefault();
    binding.handler();
  }

  private startPrefix(prefix: ShortcutPrefix): void {
    this.clearPendingPrefix();
    this.pendingPrefix.set(prefix);
    this.chordTimer = setTimeout(() => {
      this.chordTimer = null;
      this.pendingPrefix.set(null);
    }, CHORD_TIMEOUT_MS);
  }

  private hasChordsFor(prefix: ShortcutPrefix): boolean {
    for (const key of this.chordBindings.keys()) {
      if (key.startsWith(`${prefix}:`)) {
        return true;
      }
    }
    return false;
  }

  private normalizeKey(key: string): string {
    return key.length === 1 ? key.toLowerCase() : key;
  }

  private matchesShift(binding: ShortcutBinding, event: KeyboardEvent): boolean {
    // Punctuation like `?` requires Shift on most layouts (e.g. US `Shift+/`
    // or FR `Shift+,`), so default to 'optional' for non-letter symbols.
    const rule = binding.shift ?? (/^[a-z]$/i.test(binding.key) ? 'forbidden' : 'optional');
    if (rule === 'forbidden') return !event.shiftKey;
    if (rule === 'required') return event.shiftKey;
    return true;
  }

  private isTextInputTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    return target.isContentEditable || target.closest(TEXT_INPUT_SELECTOR) !== null;
  }

  private hasBlockingOverlay(): boolean {
    return hasBlockingOverlay(this.document);
  }
}
