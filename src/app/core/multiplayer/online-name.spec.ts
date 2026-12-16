import { trainerLabel } from '../models/trainer.model';
import { effectiveOnlineName, guestOnlineName, isValidOnlineName } from './online-name';

describe('online-name', () => {
  it('accepts names the server accepts', () => {
    expect(isValidOnlineName('Ash')).toBeTrue();
    expect(isValidOnlineName('Prof_Eich-2 Ä')).toBeTrue();
    expect(isValidOnlineName('Ab')).toBeFalse();
    expect(isValidOnlineName('x'.repeat(17))).toBeFalse();
    expect(isValidOnlineName(' Ash')).toBeFalse();
    expect(isValidOnlineName('Lt. Surge')).toBeFalse();
  });

  it('turns a sprite label into a valid guest name', () => {
    expect(guestOnlineName('red')).toBe(trainerLabel('red'));
    for (const id of ['red', 'cynthia', 'ltsurge', 'some-unknown-sprite-with-a-very-long-id']) {
      expect(isValidOnlineName(guestOnlineName(id))).withContext(id).toBeTrue();
    }
  });

  it('prefers a valid own name over the sprite label', () => {
    expect(effectiveOnlineName('Champ', 'red')).toBe('Champ');
    expect(effectiveOnlineName('', 'red')).toBe(trainerLabel('red'));
    expect(effectiveOnlineName('!!', 'red')).toBe(trainerLabel('red'));
  });
});
