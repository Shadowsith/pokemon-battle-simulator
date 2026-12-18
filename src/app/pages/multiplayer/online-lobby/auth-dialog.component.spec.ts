import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthDialogComponent } from './auth-dialog.component';

describe('AuthDialogComponent', () => {
  let fixture: ComponentFixture<AuthDialogComponent>;
  let auth: AuthService;
  let component: AuthDialogComponent;
  let checkNickname: jasmine.Spy;

  /** Lets the debounced name check run (see `checkDebounceMs` below). */
  const waitForCheck = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [AuthDialogComponent],
      providers: [provideTranslateService()],
    });
    auth = TestBed.inject(AuthService);
    auth.account.set(null);
    auth.providers.set([]);
    auth.enabled.set(false);
    auth.error.set(null);
    auth.status.set('guest');

    fixture = TestBed.createComponent(AuthDialogComponent);
    component = fixture.componentInstance;
    component.checkDebounceMs = 1;
    checkNickname = spyOn(auth, 'checkNickname').and.resolveTo({
      available: true,
      nickname: 'Ash',
    });
    fixture.componentRef.setInput('initialName', 'Ash');
    fixture.detectChanges();
    await waitForCheck();
    fixture.detectChanges();
  });

  /** A button of the sheet by its `data-testid` or provider id. */
  function button(selector: string): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector(selector) as HTMLButtonElement | null;
  }

  /** Types a name into the field and waits for its check. */
  async function typeName(name: string): Promise<void> {
    component.onNameInput({ detail: { value: name } } as CustomEvent<{ value: string }>);
    // The effect that schedules the check runs with change detection.
    fixture.detectChanges();
    await waitForCheck();
    fixture.detectChanges();
  }

  it('offers the providers the server reports', () => {
    auth.providers.set([
      { id: 'google', label: 'Google' },
      { id: 'discord', label: 'Discord' },
    ]);
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll('.auth-provider');
    expect(buttons.length).toBe(2);
    expect(button('[data-provider="discord"]')?.textContent).toBeTruthy();
  });

  it('prefills the nickname field with the name the lobby shows', () => {
    expect(component.name()).toBe('Ash');
    expect(component.nameCheck()).toBe('free');
  });

  it('starts the login for the chosen provider with the chosen nickname', () => {
    auth.providers.set([{ id: 'github', label: 'GitHub' }]);
    fixture.detectChanges();
    const start = spyOn(auth, 'startSignIn').and.resolveTo();

    button('[data-provider="github"]')?.click();

    expect(start).toHaveBeenCalledWith('github', 'Ash');
  });

  it('asks the server before it offers the providers', async () => {
    checkNickname.and.resolveTo({ available: false, reason: 'taken' });
    auth.providers.set([{ id: 'github', label: 'GitHub' }]);
    const start = spyOn(auth, 'startSignIn').and.resolveTo();

    await typeName('Misty');

    expect(checkNickname).toHaveBeenCalledWith('Misty');
    expect(component.nameHint()).toBe('auth.nickname.taken');
    const provider = button('[data-provider="github"]');
    expect(provider?.disabled).toBeTrue();
    // A disabled button neither starts nor asks anything.
    provider?.click();
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a name that breaks the rules without asking the server', async () => {
    auth.providers.set([{ id: 'github', label: 'GitHub' }]);
    await typeName('a');

    expect(component.nameHint()).toBe('auth.nickname.invalid');
    expect(button('[data-provider="github"]')?.disabled).toBeTrue();
  });

  it('lets the login through when the server cannot check the name', async () => {
    checkNickname.and.resolveTo(null);
    auth.providers.set([{ id: 'github', label: 'GitHub' }]);

    await typeName('Misty');

    // Unknown is not a refusal: the server checks the name again at the start.
    expect(component.nameCheck()).toBe('unknown');
    expect(button('[data-provider="github"]')?.disabled).toBeFalse();
  });

  it('explains that the server has no login configured', () => {
    expect(fixture.nativeElement.querySelector('.auth-provider')).toBeNull();
    expect(fixture.nativeElement.querySelector('.auth-unavailable')).toBeTruthy();
  });

  it('shows the account and signs out', async () => {
    auth.account.set({ id: 'u1', nickname: 'Ash', createdAt: '2027-01-01T00:00:00.000Z' });
    const signOut = spyOn(auth, 'signOut').and.resolveTo();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="auth-nickname"]').textContent
    ).toContain('Ash');

    await component.signOut();

    expect(signOut).toHaveBeenCalled();
  });

  it('asks once before deleting the account', async () => {
    auth.account.set({ id: 'u1', nickname: 'Ash', createdAt: '2027-01-01T00:00:00.000Z' });
    const deleteAccount = spyOn(auth, 'deleteAccount').and.resolveTo(true);
    fixture.detectChanges();

    await component.deleteAccount();
    expect(component.confirmDelete()).toBeTrue();
    expect(deleteAccount).not.toHaveBeenCalled();

    await component.deleteAccount();
    expect(deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('closes when dismissed', () => {
    const closed = spyOn(component.closed, 'emit');

    button('.sheet-overlay')?.click();

    expect(closed).toHaveBeenCalled();
  });
});
