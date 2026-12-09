import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QuickCaptureCoordinatorService } from './quick-capture-coordinator.service';

describe('QuickCaptureCoordinatorService', () => {
  let service: QuickCaptureCoordinatorService;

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
    TestBed.configureTestingModule({ providers: [QuickCaptureCoordinatorService] });
    service = TestBed.inject(QuickCaptureCoordinatorService);
  });

  it('invokes fallback when no page handler is registered', () => {
    const fallback = jasmine.createSpy('fallback');
    service.trigger(fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('invokes active page handler and reverts to fallback on destroy', () => {
    const fallback = jasmine.createSpy('fallback');
    const pageHandler = jasmine.createSpy('pageHandler');
    const { destroyRef, destroy } = createDestroyRef();

    service.register(pageHandler, destroyRef);
    service.trigger(fallback);
    expect(pageHandler).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();

    destroy();
    service.trigger(fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
  });
});
