import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_MODEL_MAX_LENGTH,
  cleanAiModel,
  DEFAULT_BLOCK_LIST,
  foldName,
  normalizeName,
  stripAiMarker,
  uniqueName,
  validateAvatarId,
  validateProfileName,
  withAiMarker,
} from '../src/names';

describe('normalizeName / foldName', () => {
  it('NFKC-normalises full-width and composed forms', () => {
    assert.equal(normalizeName('Ａｓｈ'), 'Ash');
    // "A" + combining ring above becomes the single precomposed character.
    assert.equal(normalizeName('A\u030a'), 'Å');
  });

  it('folds Latin look-alikes from Cyrillic and Greek and case-folds', () => {
    assert.equal(foldName('Ash'), 'ash');
    assert.equal(foldName('\u0410sh'), 'ash'); // Cyrillic А (U+0410)
    // Greek Α (U+0391), Β (U+0392), Cyrillic С (U+0421).
    assert.equal(foldName('\u0391\u0392\u0421'), 'abc');
    // Greek Ρ (U+03A1), Ο (U+039F), Cyrillic К (U+041A).
    assert.equal(foldName('\u03a1\u039f\u041a'), 'pok');
    // Cyrillic М, і, ѕ, т, у (U+041C, U+0456, U+0455, U+0442, U+0443).
    assert.equal(foldName('\u041c\u0456\u0455\u0442\u0443'), 'misty');
    // Umlauts survive the fold (they have no Latin double).
    assert.equal(foldName('Müller'), 'müller');
  });

  it('folds the doc example: "Ash" and "Аsh" (Cyrillic А) collide', () => {
    assert.equal(foldName('Ash'), foldName('\u0410sh'));
    assert.equal(foldName('ASH'), foldName('\u0410sh'));
  });
});

describe('validateProfileName', () => {
  it('accepts letters, digits, spaces, - and _ (Unicode letters included)', () => {
    for (const name of ['Ash', 'Misty_99', 'Rocko Müller', 'Käthe-Fan', 'abc', 'Brock_Ölmüller-1', 'Glurak 99']) {
      const check = validateProfileName(name);
      assert.ok(check.ok, `${name} should be valid`);
      assert.equal(check.name, name);
    }
  });

  it('rejects names shorter than 3 or longer than 16 code points', () => {
    assert.equal(validateProfileName('ab').ok, false);
    assert.equal(validateProfileName('a'.repeat(17)).ok, false);
    assert.equal(validateProfileName('a'.repeat(16)).ok, true);
    assert.equal(validateProfileName('Äöü').ok, true);
  });

  it('rejects other characters (dots, punctuation, emoji, control)', () => {
    for (const name of ['Bad.Name', 'Ash!', 'ein Tab\tName', 'Ash😀', 'na\u0308me?']) {
      assert.equal(validateProfileName(name).ok, false, `${JSON.stringify(name)} should be rejected`);
    }
  });

  it('rejects leading and trailing spaces', () => {
    assert.equal(validateProfileName(' Ash').ok, false);
    assert.equal(validateProfileName('Ash ').ok, false);
    assert.equal(validateProfileName('Ash Ketchum').ok, true);
  });

  it('rejects blocked terms on the folded form, including look-alikes', () => {
    const blocked = validateProfileName('Idiot');
    assert.ok(!blocked.ok && blocked.reason === 'blocked');
    // Cyrillic А must not smuggle a blocked term past the check.
    const lookalike = validateProfileName('\u0410rschloch');
    assert.ok(!lookalike.ok && lookalike.reason === 'blocked');
    // A blocked term as a substring is enough.
    assert.ok(!validateProfileName('meinArschloch23').ok);
    assert.ok(validateProfileName('Ida').ok);
  });

  it('honours a custom block list via the rules', () => {
    const rules = { minLength: 3, maxLength: 16, blockList: ['bot'] };
    assert.ok(!validateProfileName('Botty', rules).ok);
    assert.ok(validateProfileName('Botty', { ...rules, blockList: [] }).ok);
    assert.ok(DEFAULT_BLOCK_LIST.length > 0);
  });
});

describe('uniqueName', () => {
  it('returns a free name unchanged', () => {
    assert.equal(uniqueName('Ash', new Set(['misty'])), 'Ash');
    // A free long name is not cut; only a suffixed one makes room.
    assert.equal(uniqueName('Sechzehn Zeichen', new Set(['misty'])), 'Sechzehn Zeichen');
    assert.equal(uniqueName('Sechzehn Zeichen', new Set(['sechzehn zeichen'])), 'Sechzehn Zei');
  });

  it('appends " 2", " 3", … when the folded name is taken', () => {
    assert.equal(uniqueName('Ash', new Set(['ash'])), 'Ash 2');
    assert.equal(uniqueName('Ash', new Set(['ash', 'ash 2'])), 'Ash 3');
    // Folding: a Cyrillic-А "Ash" blocks plain "Ash" as well.
    assert.equal(uniqueName('Ash', new Set([foldName('\u0410sh')])), 'Ash 2');
    // Case-insensitive collision.
    assert.equal(uniqueName('ASH', new Set(['ash'])), 'ASH 2');
  });

  it('never returns a taken folded name', () => {
    const taken = new Set(['rocko', 'rocko 2', 'rocko 3']);
    const result = uniqueName('Rocko', taken);
    assert.ok(!taken.has(result.toLowerCase()));
  });
});

describe('AI players: name marker and model label', () => {
  it('appends the marker only for AI players and strips a client-sent one', () => {
    assert.equal(withAiMarker('Ahsoka', true), 'Ahsoka (AI)');
    assert.equal(withAiMarker('Ahsoka', false), 'Ahsoka');
    // Idempotent: the marker never doubles, whatever the case.
    assert.equal(withAiMarker('Ahsoka (AI)', true), 'Ahsoka (AI)');
    assert.equal(withAiMarker('Ahsoka (ai)', true), 'Ahsoka (AI)');
    // A human cannot keep it.
    assert.equal(withAiMarker('Ahsoka (AI)', false), 'Ahsoka');
    assert.equal(stripAiMarker('Ahsoka (AI)'), 'Ahsoka');
    assert.equal(stripAiMarker('Ahsoka'), 'Ahsoka');
  });

  it('cleans a reported model label and refuses useless ones', () => {
    assert.equal(cleanAiModel('  Claude   Opus 4.5 '), 'Claude Opus 4.5');
    assert.equal(cleanAiModel('DeepSeek\u00004.1\tFlash'), 'DeepSeek 4.1 Flash');
    assert.equal(cleanAiModel('x'), null);
    assert.equal(cleanAiModel('   '), null);
    assert.equal(cleanAiModel('m'.repeat(80)), 'm'.repeat(AI_MODEL_MAX_LENGTH));
  });
});

describe('validateAvatarId', () => {
  it('accepts known trainer ids and rejects unknown ones', () => {
    assert.ok(validateAvatarId('red').ok);
    assert.ok(validateAvatarId('blue').ok);
    assert.ok(validateAvatarId('leaf-gen3').ok);
    const unknown = validateAvatarId('definitely-not-a-trainer');
    assert.ok(!unknown.ok && unknown.reason === 'avatar');
  });

  it('rejects over-long ids', () => {
    const check = validateAvatarId('x'.repeat(65));
    assert.ok(!check.ok && check.reason === 'avatar');
    assert.ok(validateAvatarId('x'.repeat(64), { knownIds: ['x'.repeat(64)] }).ok);
  });

  it('honours an injected known-ids list (specs)', () => {
    const known = ['red', 'blue'];
    assert.ok(validateAvatarId('red', { knownIds: known }).ok);
    assert.ok(!validateAvatarId('green', { knownIds: known }).ok);
  });
});
