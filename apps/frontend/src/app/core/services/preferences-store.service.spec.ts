import { TestBed } from '@angular/core/testing';
import { PreferencesStore } from './preferences-store.service';

describe('PreferencesStore', () => {
  let store: PreferencesStore;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    store = TestBed.inject(PreferencesStore);
  });

  it('defaults actionNotifications to true', () => {
    expect(store.actionNotifications()).toBeTrue();
  });

  it('setActionNotifications updates signal and localStorage', () => {
    store.setActionNotifications(false);
    expect(store.actionNotifications()).toBeFalse();
    expect(localStorage.getItem('yotara_actionNotifications')).toBe('false');

    store.setActionNotifications(true);
    expect(store.actionNotifications()).toBeTrue();
    expect(localStorage.getItem('yotara_actionNotifications')).toBe('true');
  });

  it('defaults skipCompleteConfirm to false', () => {
    expect(store.skipCompleteConfirm()).toBeFalse();
  });

  it('setSkipCompleteConfirm updates signal and localStorage', () => {
    store.setSkipCompleteConfirm(true);
    expect(store.skipCompleteConfirm()).toBeTrue();
    expect(localStorage.getItem('yotara_skipCompleteConfirm')).toBe('true');

    store.setSkipCompleteConfirm(false);
    expect(store.skipCompleteConfirm()).toBeFalse();
    expect(localStorage.getItem('yotara_skipCompleteConfirm')).toBe('false');
  });

  it('defaults insightDismissed to false', () => {
    expect(store.insightDismissed()).toBeFalse();
  });

  it('setInsightDismissed updates signal and localStorage', () => {
    store.setInsightDismissed(true);
    expect(store.insightDismissed()).toBeTrue();
    expect(localStorage.getItem('yotara_insightDismissed')).toBe('true');

    store.setInsightDismissed(false);
    expect(store.insightDismissed()).toBeFalse();
    expect(localStorage.getItem('yotara_insightDismissed')).toBe('false');
  });

  it('defaults loginTipDismissed to false', () => {
    expect(store.loginTipDismissed()).toBeFalse();
  });

  it('setLoginTipDismissed updates signal and sessionStorage by default', () => {
    store.setLoginTipDismissed(true);
    expect(store.loginTipDismissed()).toBeTrue();
    expect(sessionStorage.getItem('yotara_loginTipDismissed')).toBe('true');
    expect(localStorage.getItem('yotara_loginTipDismissed')).toBeNull();

    store.setLoginTipDismissed(false);
    expect(store.loginTipDismissed()).toBeFalse();
    expect(sessionStorage.getItem('yotara_loginTipDismissed')).toBe('false');
  });

  it('setLoginTipDismissed updates signal and localStorage when permanent is true', () => {
    store.setLoginTipDismissed(true, true);
    expect(store.loginTipDismissed()).toBeTrue();
    expect(localStorage.getItem('yotara_loginTipDismissed')).toBe('true');
    expect(sessionStorage.getItem('yotara_loginTipDismissed')).toBeNull();

    store.setLoginTipDismissed(false, true);
    expect(store.loginTipDismissed()).toBeFalse();
    expect(localStorage.getItem('yotara_loginTipDismissed')).toBe('false');
  });

  it('onboardingCompleted defaults to false', () => {
    expect(store.onboardingCompleted()).toBeFalse();
  });

  it('setOnboardingCompleted persists to localStorage', () => {
    store.setOnboardingCompleted();
    expect(store.onboardingCompleted()).toBeTrue();
    expect(localStorage.getItem('onboardingCompleted')).toBe('true');
  });

  it('setOnboardingCompleted(false) persists false to localStorage', () => {
    store.setOnboardingCompleted(false);
    expect(store.onboardingCompleted()).toBeFalse();
    expect(localStorage.getItem('onboardingCompleted')).toBe('false');
  });

  it('workspaceType defaults to empty string', () => {
    expect(store.workspaceType()).toBe('');
  });

  it('setWorkspaceType persists to localStorage', () => {
    store.setWorkspaceType('personal');
    expect(store.workspaceType()).toBe('personal');
    expect(localStorage.getItem('workspaceType')).toBe('personal');
  });

  it('initializes from existing localStorage values', () => {
    localStorage.setItem('yotara_skipCompleteConfirm', 'true');
    localStorage.setItem('yotara_actionNotifications', 'false');
    localStorage.setItem('yotara_insightDismissed', 'true');
    localStorage.setItem('yotara_loginTipDismissed', 'true');
    localStorage.setItem('onboardingCompleted', 'true');
    localStorage.setItem('workspaceType', 'personal');

    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);

    expect(store.skipCompleteConfirm()).toBeTrue();
    expect(store.actionNotifications()).toBeFalse();
    expect(store.insightDismissed()).toBeTrue();
    expect(store.loginTipDismissed()).toBeTrue();
    expect(store.onboardingCompleted()).toBeTrue();
    expect(store.workspaceType()).toBe('personal');
  });

  it('initializes from sessionStorage for loginTipDismissed', () => {
    sessionStorage.setItem('yotara_loginTipDismissed', 'true');

    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);

    expect(store.loginTipDismissed()).toBeTrue();
  });

  it('desktopNotifications defaults to false', () => {
    expect(store.desktopNotifications()).toBeFalse();
  });

  it('setDesktopNotifications updates signal and localStorage', () => {
    store.setDesktopNotifications(true);
    expect(store.desktopNotifications()).toBeTrue();
    expect(localStorage.getItem('yotara_desktopNotifications')).toBe('true');

    store.setDesktopNotifications(false);
    expect(store.desktopNotifications()).toBeFalse();
    expect(localStorage.getItem('yotara_desktopNotifications')).toBe('false');
  });

  it('desktopNotifications initializes from localStorage', () => {
    localStorage.setItem('yotara_desktopNotifications', 'true');

    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);

    expect(store.desktopNotifications()).toBeTrue();
  });

  it('showDoneCalendar defaults to false', () => {
    expect(store.showDoneCalendar()).toBeFalse();
  });

  it('setShowDoneCalendar updates signal and localStorage', () => {
    store.setShowDoneCalendar(true);
    expect(store.showDoneCalendar()).toBeTrue();
    expect(localStorage.getItem('yotara_showDoneCalendar')).toBe('true');

    store.setShowDoneCalendar(false);
    expect(store.showDoneCalendar()).toBeFalse();
    expect(localStorage.getItem('yotara_showDoneCalendar')).toBe('false');
  });

  it('showDoneCalendar initializes from localStorage', () => {
    localStorage.setItem('yotara_showDoneCalendar', 'true');

    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);

    expect(store.showDoneCalendar()).toBeTrue();
  });

  it('showMetadataCalendar defaults to false', () => {
    expect(store.showMetadataCalendar()).toBeFalse();
  });

  it('setShowMetadataCalendar updates signal and localStorage', () => {
    store.setShowMetadataCalendar(true);
    expect(store.showMetadataCalendar()).toBeTrue();
    expect(localStorage.getItem('yotara_showMetadataCalendar')).toBe('true');

    store.setShowMetadataCalendar(false);
    expect(store.showMetadataCalendar()).toBeFalse();
    expect(localStorage.getItem('yotara_showMetadataCalendar')).toBe('false');
  });

  it('persists section collapsed state per section id', () => {
    expect(store.isSectionCollapsed('section-1')).toBeFalse();

    store.setSectionCollapsed('section-1', true);
    expect(store.isSectionCollapsed('section-1')).toBeTrue();
    expect(store.isSectionCollapsed('section-2')).toBeFalse();

    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);
    expect(store.isSectionCollapsed('section-1')).toBeTrue();

    store.setSectionCollapsed('section-1', false);
    expect(store.isSectionCollapsed('section-1')).toBeFalse();
  });

  it('ignores corrupt or incorrectly shaped collapsed-section storage', () => {
    localStorage.setItem('yotara_collapsedProjectSections', '{bad json');
    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);
    expect(store.isSectionCollapsed('section-1')).toBeFalse();

    localStorage.setItem('yotara_collapsedProjectSections', 'null');
    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);
    expect(store.isSectionCollapsed('section-1')).toBeFalse();

    localStorage.setItem('yotara_collapsedProjectSections', '{"section-1":true,"invalid":"yes"}');
    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);
    expect(store.isSectionCollapsed('section-1')).toBeTrue();
    expect(store.isSectionCollapsed('invalid')).toBeFalse();
  });

  it('defaults keyboardShortcutsEnabled to true and persists changes', () => {
    expect(store.keyboardShortcutsEnabled()).toBeTrue();

    store.setKeyboardShortcutsEnabled(false);
    expect(store.keyboardShortcutsEnabled()).toBeFalse();
    expect(localStorage.getItem('yotara_keyboardShortcuts')).toBe('false');

    TestBed.resetTestingModule();
    store = TestBed.inject(PreferencesStore);
    expect(store.keyboardShortcutsEnabled()).toBeFalse();

    store.setKeyboardShortcutsEnabled(true);
    expect(store.keyboardShortcutsEnabled()).toBeTrue();
    expect(localStorage.getItem('yotara_keyboardShortcuts')).toBe('true');
  });
});
