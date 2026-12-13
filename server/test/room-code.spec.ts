import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  cryptoRandomInt,
  generateResumeToken,
  generateRoomCode,
  isRoomCode,
} from '../src/room-code';

describe('room codes', () => {
  it('uses six characters from the alphabet without O / 0 / I / 1 / L', () => {
    assert.equal(ROOM_CODE_LENGTH, 6);
    assert.ok(!ROOM_CODE_ALPHABET.includes('O'));
    assert.ok(!ROOM_CODE_ALPHABET.includes('0'));
    assert.ok(!ROOM_CODE_ALPHABET.includes('I'));
    assert.ok(!ROOM_CODE_ALPHABET.includes('1'));
    assert.ok(!ROOM_CODE_ALPHABET.includes('L'));
  });

  it('generates 1000 codes that are valid and unique among open rooms', () => {
    const taken = new Set<string>();
    const codes = Array.from({ length: 1000 }, () => {
      const code = generateRoomCode((candidate) => taken.has(candidate));
      taken.add(code);
      return code;
    });
    assert.equal(codes.length, 1000);
    assert.equal(new Set(codes).size, 1000); // the registry made them unique
    for (const code of codes) {
      assert.ok(isRoomCode(code), `${code} must be a room code`);
    }
  });

  it('re-rolls collisions until the code is free', () => {
    // The registry rejects the first two candidates; the generator must keep
    // drawing instead of returning a taken code.
    let calls = 0;
    const code = generateRoomCode(() => ++calls <= 2, () => 0);
    assert.ok(isRoomCode(code));
    assert.ok(calls >= 3, 'the generator re-rolled the taken candidates');
  });

  it('isRoomCode rejects wrong lengths and foreign characters', () => {
    assert.ok(isRoomCode('ABCDEF')); // the full alphabet is allowed
    assert.ok(!isRoomCode('ABCDEF2')); // too long
    assert.ok(!isRoomCode('ABCDE')); // too short
    assert.ok(!isRoomCode('ABCDEF'.replaceAll('A', 'L'))); // L is not in the alphabet
    assert.ok(!isRoomCode('ABCDEF'.replaceAll('A', 'O')));
    assert.ok(!isRoomCode('ABCDEF'.replaceAll('A', '0')));
    assert.ok(!isRoomCode('aBCDEF')); // lowercase never appears
  });

  it('cryptoRandomInt returns values inside [0, n)', () => {
    for (let i = 0; i < 100; i++) {
      const value = cryptoRandomInt(7);
      assert.ok(Number.isInteger(value));
      assert.ok(value >= 0 && value < 7);
    }
  });
});

describe('resume tokens', () => {
  it('are 256-bit base64url strings', () => {
    const token = generateResumeToken();
    assert.equal(token.length, 43); // 32 bytes → ceil(256/6) = 43 base64url chars
    assert.match(token, /^[A-Za-z0-9_-]+$/);
    assert.equal(Buffer.from(token, 'base64url').length, 32);
  });

  it('never repeats across a thousand draws', () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => generateResumeToken()));
    assert.equal(tokens.size, 1000);
  });
});
