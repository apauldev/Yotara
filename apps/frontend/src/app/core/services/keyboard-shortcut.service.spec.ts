import { DestroyRef } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { KeyboardShortcutService, isModKeyEvent } from './keyboard-shortcut.service';
import { PreferencesStore } from './preferences-store.service';

describe('KeyboardShortcutService', () => {
  let service: KeyboardShortcutService;
  let preferences: PreferencesStore;
  let cleanupFns: (() => void)[];
  let testHost: HTMLDivElement;

  function createDestroyRef(): { destroyRef: DestroyRef; destroy: () => void } {
    const callbacks: (() => void)[] = [];
    const destroyRef: DestroyRef = {
      destroyed: false,
      onDestroy(cb: () => void) {
        callbacks.push(cb);
        return () => {
          const idx = callbacks.indexOf(cb);
          if (idx >= 0) callbacks.splice(idx, 1);
        };
      },
    };
    return {
      destroyRef,
      destroy: () => {
        for (const cb of [...callbacks]) cb();
      },
    };
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    cleanupFns = [];
    testHost = document.createElement('div');
    document.body.appendChild(testHost);
    TestBed.configureTestingModule({
      providers: [KeyboardShortcutService, PreferencesStore],
    });
    service = TestBed.inject(KeyboardShortcutService);
    preferences = TestBed.inject(PreferencesStore);
  });

  afterEach(() => {
    for (const fn of cleanupFns) fn();
    testHost.remove();
  });

  it('triggers single-key shortcuts when outside inputs and overlays', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('q');
    service.register({ id: 'q', key: 'q', handler }, destroyRef);

    const event = new KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true });
    document.dispatchEvent(event);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBeTrue();
  });

  it('normalizes uppercase letters caused by CapsLock without Shift', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('m');
    service.register({ id: 'm', key: 'm', handler }, destroyRef);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', shiftKey: false }));
    expect(handler).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', shiftKey: true }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('matches shifted punctuation such as ?', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('help');
    service.register({ id: 'help', key: '?', shift: 'optional', handler }, destroyRef);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('suppresses shortcuts inside inputs, textareas, selects, and contenteditable', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('q');
    service.register({ id: 'q', key: 'q', handler }, destroyRef);

    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    testHost.append(input, textarea, select, editable);

    for (const el of [input, textarea, select, editable]) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }));
    }

    expect(handler).not.toHaveBeenCalled();
  });

  it('suppresses shortcuts when a dialog, menu, or quick-actions panel is open', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('q');
    service.register({ id: 'q', key: 'q', handler }, destroyRef);

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    testHost.appendChild(dialog);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).not.toHaveBeenCalled();

    dialog.remove();
    const quickActions = document.createElement('div');
    quickActions.className = 'quick-actions-panel';
    testHost.appendChild(quickActions);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).not.toHaveBeenCalled();
  });

  it('ignores IME composition, Dead keys, repeats, and Alt/AltGraph/system modifiers', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('q');
    service.register({ id: 'q', key: 'q', handler }, destroyRef);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', isComposing: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Process' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', repeat: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', altKey: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', metaKey: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', ctrlKey: true }));

    const altGraphEvent = new KeyboardEvent('keydown', { key: 'q' });
    spyOn(altGraphEvent, 'getModifierState').and.callFake((mod) => mod === 'AltGraph');
    service.handleKeydown(altGraphEvent);

    expect(handler).not.toHaveBeenCalled();
  });

  it('handles G-chords, cancels on Escape or unknown key, and expires after 800ms', fakeAsync(() => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const todayHandler = jasmine.createSpy('today');
    service.register({ id: 'nav:t', key: 't', prefix: 'g', handler: todayHandler }, destroyRef);

    // G followed by T navigates
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    expect(service.pendingPrefix()).toBe('g');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));
    expect(service.pendingPrefix()).toBeNull();
    expect(todayHandler).toHaveBeenCalledTimes(1);

    // G followed by Escape cancels
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    expect(service.pendingPrefix()).toBe('g');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(service.pendingPrefix()).toBeNull();

    // G followed by timeout clears
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    expect(service.pendingPrefix()).toBe('g');
    tick(800);
    expect(service.pendingPrefix()).toBeNull();

    // G followed by window blur clears
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
    expect(service.pendingPrefix()).toBe('g');
    window.dispatchEvent(new Event('blur'));
    expect(service.pendingPrefix()).toBeNull();
  }));

  it('respects PreferencesStore.keyboardShortcutsEnabled', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const handler = jasmine.createSpy('q');
    service.register({ id: 'q', key: 'q', handler }, destroyRef);

    preferences.setKeyboardShortcutsEnabled(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).not.toHaveBeenCalled();

    preferences.setKeyboardShortcutsEnabled(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('isModKeyEvent matches platform modifier strictly and rejects Shift/Alt/AltGraph', () => {
    const macMeta = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true });
    const winCtrl = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true });
    const shiftCombo = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      shiftKey: true,
    });
    const altCombo = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, altKey: true });

    expect(isModKeyEvent(macMeta, true)).toBeTrue();
    expect(isModKeyEvent(winCtrl, true)).toBeFalse();
    expect(isModKeyEvent(winCtrl, false)).toBeTrue();
    expect(isModKeyEvent(macMeta, false)).toBeFalse();
    expect(isModKeyEvent(shiftCombo, false)).toBeFalse();
    expect(isModKeyEvent(altCombo, false)).toBeFalse();
  });

  it('ignores duplicate attach calls until the active DestroyRef tears down', () => {
    const first = createDestroyRef();
    const second = createDestroyRef();
    cleanupFns.push(first.destroy, second.destroy);

    const handler = jasmine.createSpy('q');
    service.register({ id: 'q', key: 'q', handler }, first.destroyRef);

    service.attach(first.destroyRef);
    service.attach(second.destroyRef);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).toHaveBeenCalledTimes(1);

    // Destroying the second ref should not detach the first ref's listener
    second.destroy();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).toHaveBeenCalledTimes(2);

    // Once first ref destroys, a fresh attach works again
    first.destroy();
    service.attach(second.destroyRef);
    service.register({ id: 'q', key: 'q', handler }, second.destroyRef);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('captures keydowns before child controls stop propagation and detaches cleanly', () => {
    const { destroyRef, destroy } = createDestroyRef();
    cleanupFns.push(destroy);
    service.attach(destroyRef);

    const nextHandler = jasmine.createSpy('j');
    const todayHandler = jasmine.createSpy('g:t');
    service.register({ id: 'next', key: 'j', handler: nextHandler }, destroyRef);
    service.register({ id: 'nav:t', key: 't', prefix: 'g', handler: todayHandler }, destroyRef);

    const button = document.createElement('button');
    button.addEventListener('keydown', (event) => event.stopPropagation());
    testHost.appendChild(button);

    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }),
    );
    expect(nextHandler).toHaveBeenCalledTimes(1);

    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'g', bubbles: true, cancelable: true }),
    );
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }),
    );
    expect(todayHandler).toHaveBeenCalledTimes(1);

    destroy();
    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }),
    );
    expect(nextHandler).toHaveBeenCalledTimes(1);
  });
});
