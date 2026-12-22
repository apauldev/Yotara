import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import type { CalendarSource } from '@yotara/shared';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { CalendarService } from '../../../../core/services/calendar.service';
import { CalendarSourceFormComponent } from './calendar-source-form.component';

describe('CalendarSourceFormComponent provider help', () => {
  let fixture: ComponentFixture<CalendarSourceFormComponent>;
  let createSource: jasmine.Spy;
  let navigateSpy: jasmine.Spy;
  let currentUserId: ReturnType<typeof signal<string | null>>;

  beforeEach(async () => {
    currentUserId = signal<string | null>('user-1');
    navigateSpy = jasmine.createSpy('navigate').and.resolveTo(true);
    await TestBed.configureTestingModule({
      imports: [CalendarSourceFormComponent],
      providers: [
        { provide: AuthStateService, useValue: { currentUserId } },
        {
          provide: CalendarService,
          useValue: { createSource: (createSource = jasmine.createSpy('createSource')) },
        },
        { provide: Router, useValue: { navigate: navigateSpy } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CalendarSourceFormComponent);
    fixture.detectChanges();
  });

  it('opens a short help dialog that links to the calendar feeds guide and closes on Escape', () => {
    const helpButton = fixture.nativeElement.querySelector(
      '.provider-help-button',
    ) as HTMLButtonElement;
    helpButton.click();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('not an ICS feed URL');
    const link = dialog.querySelector('a.provider-guide-link');
    expect(link?.getAttribute('href')).toBe('/help/calendar-feeds');

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('navigates to the in-app calendar guide from the dialog link and closes it', () => {
    (fixture.nativeElement.querySelector('.provider-help-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a.provider-guide-link') as HTMLAnchorElement;
    link.click();
    fixture.detectChanges();

    expect(navigateSpy).toHaveBeenCalledWith(['/help', 'calendar-feeds']);
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('connects a trimmed URL, reports success, clears fields, and emits the source', async () => {
    const connectedSource: CalendarSource = {
      id: 'source-1',
      name: 'Work',
      color: 'teal',
      enabled: true,
      host: 'calendar.example.com',
      eventCount: 4,
      lastFetchedAt: null,
      lastSuccessAt: null,
      lastError: null,
      createdAt: '2026-11-13T00:00:00.000Z',
      updatedAt: '2026-11-13T00:00:00.000Z',
    };
    createSource.and.resolveTo(connectedSource);
    const emitted: CalendarSource[] = [];
    fixture.componentInstance.connected.subscribe((source) => emitted.push(source));

    const inputs = fixture.nativeElement.querySelectorAll('input') as NodeListOf<HTMLInputElement>;
    inputs[0].value = '  webcal://calendar.example.com/feed.ics  ';
    inputs[0].dispatchEvent(new Event('input'));
    inputs[1].value = '  Work  ';
    inputs[1].dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createSource).toHaveBeenCalledWith({
      url: 'webcal://calendar.example.com/feed.ics',
      name: 'Work',
      color: 'teal',
    });
    expect(emitted).toEqual([connectedSource]);
    expect(fixture.nativeElement.querySelector('.source-success')?.textContent).toContain(
      '4 events found',
    );
    expect(inputs[0].value).toBe('');
    expect(inputs[1].value).toBe('');
  });

  it('shows the safe API error message when a connection is rejected', async () => {
    createSource.and.rejectWith(
      new HttpErrorResponse({ error: { message: 'The feed URL is not allowed.' }, status: 422 }),
    );
    const input = fixture.nativeElement.querySelector('input[type="url"]') as HTMLInputElement;
    input.value = 'webcal://calendar.example.com/feed.ics';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.source-error')?.textContent).toContain(
      'The feed URL is not allowed.',
    );
    expect(fixture.nativeElement.querySelector('.source-success')).toBeNull();
  });

  it('preserves unsaved form values in memory across remounts and clears on user switch', () => {
    const localSetSpy = spyOn(localStorage, 'setItem');
    const sessionSetSpy = spyOn(sessionStorage, 'setItem');

    const urlInput = fixture.nativeElement.querySelector('input[type="url"]') as HTMLInputElement;
    const nameInput = fixture.nativeElement.querySelector('input[type="text"]') as HTMLInputElement;
    urlInput.value = 'https://calendar.example.com/secret.ics';
    urlInput.dispatchEvent(new Event('input'));
    nameInput.value = 'Work';
    nameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(localSetSpy).not.toHaveBeenCalled();
    expect(sessionSetSpy).not.toHaveBeenCalled();

    fixture.destroy();
    const remounted = TestBed.createComponent(CalendarSourceFormComponent);
    remounted.detectChanges();

    const remountedUrl = remounted.nativeElement.querySelector(
      'input[type="url"]',
    ) as HTMLInputElement;
    const remountedName = remounted.nativeElement.querySelector(
      'input[type="text"]',
    ) as HTMLInputElement;
    expect(remountedUrl.value).toBe('https://calendar.example.com/secret.ics');
    expect(remountedName.value).toBe('Work');

    currentUserId.set('user-2');
    remounted.detectChanges();
    expect(remountedUrl.value).toBe('');
    expect(remountedName.value).toBe('');
  });
});
