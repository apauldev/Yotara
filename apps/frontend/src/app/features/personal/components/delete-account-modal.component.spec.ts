import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { DeleteAccountModalComponent } from './delete-account-modal.component';
import { AuthStateService } from '../../../core/services/auth-state.service';

describe('DeleteAccountModalComponent', () => {
  let component: DeleteAccountModalComponent;
  let fixture: ComponentFixture<DeleteAccountModalComponent>;
  let deleteAccountSpy: jasmine.Spy;
  let loadingSignal: ReturnType<typeof signal<boolean>>;

  beforeEach(async () => {
    loadingSignal = signal(false);
    deleteAccountSpy = jasmine.createSpy('deleteAccount').and.resolveTo();

    await TestBed.configureTestingModule({
      imports: [DeleteAccountModalComponent],
      providers: [
        {
          provide: AuthStateService,
          useValue: {
            loading: loadingSignal,
            deleteAccount: deleteAccountSpy,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DeleteAccountModalComponent);
    component = fixture.componentInstance;
    component.userEmail = 'test@example.com';
    component.open = true;
    fixture.detectChanges();
  });

  it('renders confirm step with data counts', () => {
    component.taskCount = 5;
    component.projectCount = 3;
    component.labelCount = 2;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('5 tasks');
    expect(text).toContain('3 projects');
    expect(text).toContain('2 labels');
  });

  it('renders singular forms for counts of 1', () => {
    component.taskCount = 1;
    component.projectCount = 1;
    component.labelCount = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('1 task');
    expect(text).toContain('1 project');
    expect(text).toContain('1 label');
  });

  it('hides counts that are zero', () => {
    component.taskCount = 0;
    component.projectCount = 5;
    component.labelCount = 0;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).not.toContain('0 tasks');
    expect(text).toContain('5 projects');
    expect(text).not.toContain('0 labels');
  });

  it('transitions to verify step on confirm', () => {
    expect(component['step']()).toBe('confirm');

    component['onConfirm']();
    fixture.detectChanges();

    expect(component['step']()).toBe('verify');
  });

  it('shows email and password inputs on verify step', () => {
    component['onConfirm']();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('#delete-account-email'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('#delete-account-password'))).not.toBeNull();
  });

  it('shows email mismatch warning when email does not match', () => {
    component['onConfirm']();
    component['emailInputValue'].set('wrong@example.com');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Email does not match your account');
  });

  it('hides email warning when email matches', () => {
    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).not.toContain('Email does not match your account');
  });

  it('canDelete is false when email does not match', () => {
    component['onConfirm']();
    component['emailInputValue'].set('wrong@example.com');
    component['passwordInputValue'].set('password123');

    expect(component['canDelete']).toBe(false);
  });

  it('canDelete is false when password is empty', () => {
    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('');

    expect(component['canDelete']).toBe(false);
  });

  it('canDelete is true when email matches and password is provided', () => {
    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('password123');

    expect(component['canDelete']).toBe(true);
  });

  it('canDelete is false when loading', () => {
    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('password123');
    loadingSignal.set(true);

    expect(component['canDelete']).toBe(false);
  });

  it('calls deleteAccount and emits deleted on successful submission', async () => {
    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('password123');

    const deletedSpy = spyOn(component.deleted, 'emit');
    await component['onConfirm']();

    expect(deleteAccountSpy).toHaveBeenCalledWith('password123');
    expect(deletedSpy).toHaveBeenCalledTimes(1);
  });

  it('displays error message on failure', async () => {
    deleteAccountSpy.and.rejectWith(new Error('Something went wrong'));

    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('password123');

    await component['onConfirm']();
    fixture.detectChanges();

    expect(component['error']()).toBe('Something went wrong');
    expect(component['passwordInputValue']()).toBe('');
  });

  it('displays rate limit message for rate limit errors', async () => {
    deleteAccountSpy.and.rejectWith(new Error('Too many requests'));

    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('password123');

    await component['onConfirm']();
    fixture.detectChanges();

    expect(component['error']()).toContain('Too many attempts');
  });

  it('back button returns to confirm step and resets', () => {
    component['onConfirm']();
    expect(component['step']()).toBe('verify');

    component['onCancel']();
    fixture.detectChanges();

    expect(component['step']()).toBe('confirm');
    expect(component['emailInputValue']()).toBe('');
    expect(component['passwordInputValue']()).toBe('');
  });

  it('cancel on confirm step emits close', () => {
    const closeSpy = spyOn(component.close, 'emit');

    component['onCancel']();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('onClose resets and emits close event', () => {
    const closeSpy = spyOn(component.close, 'emit');

    component['onClose']();

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(component['step']()).toBe('confirm');
    expect(component['emailInputValue']()).toBe('');
  });

  it('onClose does nothing when loading', () => {
    loadingSignal.set(true);
    const closeSpy = spyOn(component.close, 'emit');

    component['onClose']();

    expect(closeSpy).not.toHaveBeenCalled();
  });

  it('onDelete prevents default and shows validation feedback when canDelete is false', async () => {
    component['onConfirm']();
    fixture.detectChanges();

    const event = new Event('submit');
    const preventDefaultSpy = spyOn(event, 'preventDefault');
    const deletedSpy = spyOn(component.deleted, 'emit');

    await component['onDelete'](event);
    fixture.detectChanges();

    expect(preventDefaultSpy).toHaveBeenCalled();
    expect(deletedSpy).not.toHaveBeenCalled();
    expect(deleteAccountSpy).not.toHaveBeenCalled();
    expect(component['error']()).toBe('Enter your account email to confirm deletion.');

    component['emailInputValue'].set('wrong@example.com');
    await component['onDelete'](event);
    fixture.detectChanges();

    expect(component['error']()).toBe('Email does not match your account.');

    component['emailInputValue'].set('test@example.com');
    await component['onDelete'](event);
    fixture.detectChanges();

    expect(component['error']()).toBe('Enter your password to confirm deletion.');
  });

  it('syncs browser-autofilled email and password DOM values when submitting', async () => {
    component['onConfirm']();
    fixture.detectChanges();

    const emailEl = fixture.debugElement.query(By.css('#delete-account-email'))
      .nativeElement as HTMLInputElement;
    const passwordEl = fixture.debugElement.query(By.css('#delete-account-password'))
      .nativeElement as HTMLInputElement;

    expect(emailEl.getAttribute('autocomplete')).toBe('email');
    expect(passwordEl.getAttribute('autocomplete')).toBe('current-password');

    // Simulate browser autofill populating both inputs directly in the DOM
    // without dispatching an `input` event on the companion password field.
    emailEl.value = 'test@example.com';
    passwordEl.value = 'autofilled-secret';
    emailEl.dispatchEvent(new Event('change'));
    await Promise.resolve();
    fixture.detectChanges();

    expect(component['emailInputValue']()).toBe('test@example.com');
    expect(component['passwordInputValue']()).toBe('autofilled-secret');
    expect(component['canDelete']).toBeTrue();

    const deletedSpy = spyOn(component.deleted, 'emit');
    const confirmBtn = fixture.debugElement.query(By.css('.primary-button'))
      .nativeElement as HTMLButtonElement;
    confirmBtn.click();
    await Promise.resolve();

    expect(deleteAccountSpy).toHaveBeenCalledWith('autofilled-secret');
    expect(deletedSpy).toHaveBeenCalledTimes(1);
  });

  it('syncs silent autofill values on confirm click even with no prior input events', async () => {
    component['onConfirm']();
    fixture.detectChanges();

    const emailEl = fixture.debugElement.query(By.css('#delete-account-email'))
      .nativeElement as HTMLInputElement;
    const passwordEl = fixture.debugElement.query(By.css('#delete-account-password'))
      .nativeElement as HTMLInputElement;

    emailEl.value = 'test@example.com';
    passwordEl.value = 'silent-autofill-secret';

    const deletedSpy = spyOn(component.deleted, 'emit');
    const confirmBtn = fixture.debugElement.query(By.css('.primary-button'))
      .nativeElement as HTMLButtonElement;
    confirmBtn.click();
    await Promise.resolve();

    expect(deleteAccountSpy).toHaveBeenCalledWith('silent-autofill-secret');
    expect(deletedSpy).toHaveBeenCalledTimes(1);
  });

  it('onDelete submits when canDelete is true', async () => {
    component['onConfirm']();
    component['emailInputValue'].set('test@example.com');
    component['passwordInputValue'].set('password123');

    const event = new Event('submit');
    spyOn(event, 'preventDefault');
    const deletedSpy = spyOn(component.deleted, 'emit');

    await component['onDelete'](event);

    expect(deleteAccountSpy).toHaveBeenCalled();
    expect(deletedSpy).toHaveBeenCalled();
  });

  it('shows error banner when error is set', () => {
    component['onConfirm']();
    component['error'].set('Something failed');
    fixture.detectChanges();

    const banner = fixture.debugElement.query(By.css('.error-banner'));
    expect(banner).not.toBeNull();
    expect(banner.nativeElement.textContent).toContain('Something failed');
  });

  it('hides error banner when error is null', () => {
    component['onConfirm']();
    component['error'].set(null);
    fixture.detectChanges();

    const banner = fixture.debugElement.query(By.css('.error-banner'));
    expect(banner).toBeNull();
  });

  it('confirms by username in local accounts mode and shows username validation errors', async () => {
    component.userEmail = 'admin@yotara.local';
    component.displayIdentifier = 'admin';
    component.localAccountsMode = true;
    component['onConfirm']();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Type your username to confirm');

    const emailEl = fixture.debugElement.query(By.css('#delete-account-email'))
      .nativeElement as HTMLInputElement;
    expect(emailEl.getAttribute('autocomplete')).toBe('username');

    const event = new Event('submit');
    spyOn(event, 'preventDefault');
    await component['onDelete'](event);
    fixture.detectChanges();
    expect(component['error']()).toBe('Enter your account username to confirm deletion.');

    component['emailInputValue'].set('wronguser');
    await component['onDelete'](event);
    fixture.detectChanges();
    expect(component['error']()).toBe('Username does not match your account.');

    component['emailInputValue'].set('admin');
    component['passwordInputValue'].set('Password123!');
    fixture.detectChanges();
    expect(component['canDelete']).toBeTrue();

    await component['onDelete'](event);
    expect(deleteAccountSpy).toHaveBeenCalledWith('Password123!');
  });

  it('pressing Enter in verification inputs triggers validation and submission', async () => {
    component['onConfirm']();
    fixture.detectChanges();

    const emailEl = fixture.debugElement.query(By.css('#delete-account-email'))
      .nativeElement as HTMLInputElement;
    const passwordEl = fixture.debugElement.query(By.css('#delete-account-password'))
      .nativeElement as HTMLInputElement;

    const enterOnEmail = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    emailEl.dispatchEvent(enterOnEmail);
    fixture.detectChanges();

    expect(enterOnEmail.defaultPrevented).toBeTrue();
    expect(component['error']()).toBe('Enter your account email to confirm deletion.');
    expect(deleteAccountSpy).not.toHaveBeenCalled();

    emailEl.value = 'test@example.com';
    passwordEl.value = 'enter-submit-secret';
    const deletedSpy = spyOn(component.deleted, 'emit');

    const enterOnPassword = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    passwordEl.dispatchEvent(enterOnPassword);
    await Promise.resolve();

    expect(enterOnPassword.defaultPrevented).toBeTrue();
    expect(deleteAccountSpy).toHaveBeenCalledWith('enter-submit-secret');
    expect(deletedSpy).toHaveBeenCalledTimes(1);
  });
});
