import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthDialogComponent } from './auth-dialog.component';

describe('AuthDialogComponent', () => {
  let fixture: ComponentFixture<AuthDialogComponent>;
  let auth: AuthService;
  let component: AuthDialogComponent;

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
    fixture.detectChanges();
  });

  /** A button of the sheet by its `data-testid` or provider id. */
  function button(selector: string): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector(selector) as HTMLButtonElement | null;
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

  it('starts the login for the chosen provider', () => {
    auth.providers.set([{ id: 'github', label: 'GitHub' }]);
    fixture.detectChanges();
    const start = spyOn(auth, 'startSignIn');

    button('[data-provider="github"]')?.click();

    expect(start).toHaveBeenCalledWith('github');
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
