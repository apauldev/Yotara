import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import type { CalendarSource } from '@yotara/shared';
import { CalendarService } from '../../../../core/services/calendar.service';
import { CalendarSourceFormComponent } from './calendar-source-form.component';

describe('CalendarSourceFormComponent provider help', () => {
  let fixture: ComponentFixture<CalendarSourceFormComponent>;
  let createSource: jasmine.Spy;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CalendarSourceFormComponent],
      providers: [
        {
          provide: CalendarService,
          useValue: { createSource: (createSource = jasmine.createSpy('createSource')) },
        },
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
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('opens the calendar guide in a new tab, closes the dialog, and preserves form inputs', () => {
    const urlInput = fixture.nativeElement.querySelector('input[type="url"]') as HTMLInputElement;
    const nameInput = fixture.nativeElement.querySelector('input[type="text"]') as HTMLInputElement;
    urlInput.value = 'https://calendar.example.com/feed.ics';
    urlInput.dispatchEvent(new Event('input'));
    nameInput.value = 'Work';
    nameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.provider-help-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a.provider-guide-link') as HTMLAnchorElement;
    link.addEventListener('click', (event) => event.preventDefault());
    link.click();
    fixture.detectChanges();

    expect(link.getAttribute('href')).toBe('/help/calendar-feeds');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(urlInput.value).toBe('https://calendar.example.com/feed.ics');
    expect(nameInput.value).toBe('Work');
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
});
