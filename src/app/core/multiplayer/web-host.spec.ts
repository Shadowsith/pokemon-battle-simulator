import { isAcceptableNickname, isValidNickname, loadNickname, playerDisplayName, saveNickname, WebHostContext } from './web-host';
import { trainerLabel } from '../models/trainer.model';

/** Set the meta tag the host injects into index.html. */
function setMetaTag(on: boolean): void {
  document.querySelector('meta[name="pbsim-web-host"]')?.remove();
  if (on) {
    const meta = document.createElement('meta');
    meta.name = 'pbsim-web-host';
    meta.content = '1';
    document.head.appendChild(meta);
  }
}

describe('WebHostContext', () => {
  beforeEach(() => {
    sessionStorage.clear();
    setMetaTag(false);
    WebHostContext.active = false;
    WebHostContext.token = '';
  });

  afterEach(() => {
    // Other specs in this browser context (SessionService) must not see a leaked web-guest state.
    WebHostContext.active = false;
    WebHostContext.token = '';
    sessionStorage.clear();
  });

  it('stays inactive on a normally served page (no meta tag)', () => {
    history.replaceState(null, '', '/multiplayer?k=geheim');
    WebHostContext.detect();
    expect(WebHostContext.active).toBeFalse();
    expect(WebHostContext.token).toBe('');
  });

  it('activates with the meta tag and reads the token from the QR URL', () => {
    setMetaTag(true);
    history.replaceState(null, '', '/multiplayer?k=geheim');
    WebHostContext.detect();
    expect(WebHostContext.active).toBeTrue();
    expect(WebHostContext.token).toBe('geheim');
    expect(sessionStorage.getItem('pbsim.webHostToken')).toBe('geheim');
  });

  it('keeps the token across a reload without the query parameter', () => {
    setMetaTag(true);
    history.replaceState(null, '', '/multiplayer?k=geheim');
    WebHostContext.detect();
    history.replaceState(null, '', '/multiplayer');
    WebHostContext.active = false;
    WebHostContext.token = '';
    WebHostContext.detect();
    expect(WebHostContext.active).toBeTrue();
    expect(WebHostContext.token).toBe('geheim');
  });
});

describe('web guest nickname (concept 5.4)', () => {
  beforeEach(() => {
    localStorage.removeItem('pbsim.webNickname');
  });

  it('accepts 3–16 trimmed characters and refuses the rest', () => {
    expect(isValidNickname('Rot')).toBeTrue();
    expect(isValidNickname('  Ash Ketchum  ')).toBeTrue();
    expect(isValidNickname('ab')).toBeFalse();
    expect(isValidNickname('x'.repeat(17))).toBeFalse();
    expect(isValidNickname('   ')).toBeFalse();
  });

  it('is optional: an empty field falls back to the trainer sprite label', () => {
    expect(isAcceptableNickname('')).toBeTrue();
    expect(isAcceptableNickname('  ')).toBeTrue();
    expect(isAcceptableNickname('ab')).toBeFalse();
    expect(playerDisplayName('', 'red')).toBe(trainerLabel('red'));
    expect(playerDisplayName('  Misty ', 'red')).toBe('Misty');
  });

  it('persists the nickname and loads it trimmed', () => {
    saveNickname('  Misty  ');
    expect(loadNickname()).toBe('Misty');
    expect(loadNickname()).toBe('Misty'); // survives across calls (localStorage)
  });
});
