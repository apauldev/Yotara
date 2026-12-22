import { Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { buildShortcutSections, detectMacPlatform } from '../../../../core/constants/shortcuts';
import { KeyboardShortcutsModalComponent } from './keyboard-shortcuts-modal.component';

describe('KeyboardShortcutsModalComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [KeyboardShortcutsModalComponent],
      providers: [
        {
          provide: Router,
          useValue: { navigate: jasmine.createSpy('navigate').and.resolveTo(true) },
        },
      ],
    }).compileComponents();
  });

  it('renders shortcut sections when open and emits close on Done', () => {
    const fixture = TestBed.createComponent(KeyboardShortcutsModalComponent);
    fixture.componentInstance.open = true;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Keyboard shortcuts');
    expect(text).toContain('General & capture');
    expect(text).toContain('Navigation');
    expect(text).toContain('Task list (focused task)');
    expect(text).toContain('Calendar');
    expect(text).toContain('Task modal & dialogs');
    expect(text).toContain('Inline capture syntax');
    expect(text).toContain('Go to Today');

    const closeSpy = spyOn(fixture.componentInstance.close, 'emit');
    fixture.debugElement.query(By.css('.primary-button')).nativeElement.click();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('labels the modifier key clearly on macOS and Windows/Linux', () => {
    const macSections = buildShortcutSections(true);
    const winSections = buildShortcutSections(false);

    const macSave = macSections.find((s) => s.id === 'modal')?.items[0];
    const winSave = winSections.find((s) => s.id === 'modal')?.items[0];

    expect(macSave?.keys).toEqual(['⌘ Cmd', 'Enter']);
    expect(winSave?.keys).toEqual(['⌃ Ctrl', 'Enter']);
  });

  it('detectMacPlatform reads userAgentData, platform, and userAgent safely', () => {
    expect(detectMacPlatform(null)).toBeFalse();
    expect(detectMacPlatform({ userAgentData: { platform: 'macOS' } })).toBeTrue();
    expect(detectMacPlatform({ userAgentData: { platform: 'Windows' } })).toBeFalse();
    expect(detectMacPlatform({ platform: 'MacIntel' })).toBeTrue();
    expect(detectMacPlatform({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBeFalse();
  });

  it('navigates to the keyboard shortcuts guide and closes when the help link is used', () => {
    const fixture = TestBed.createComponent(KeyboardShortcutsModalComponent);
    fixture.componentInstance.open = true;
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const closeSpy = spyOn(fixture.componentInstance.close, 'emit');

    const link = fixture.nativeElement.querySelector('a.shortcuts-guide-link');
    if (!(link instanceof HTMLAnchorElement)) throw new Error('shortcuts help link missing');
    expect(link.getAttribute('href')).toBe('/help/keyboard-shortcuts');
    link.click();

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/help', 'keyboard-shortcuts']);
  });
});
