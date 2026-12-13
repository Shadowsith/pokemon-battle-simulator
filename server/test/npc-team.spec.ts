import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Dex } from '@pkmn/sim';
import { rollNpcTrainer } from '../src/room/npc-team';
import { MOVE_DEX } from '../../src/app/core/battle/move-dex';
import { MOVE_LIBRARY } from '../../src/app/core/models/move.model';
import { TRAINER_AVATARS } from '../../src/app/core/models/trainer.model';
import { learnsetTable } from './helpers/fixtures';

const SPECIES_DEX = Dex.forGen(6);

describe('the minimal server NPC roller', () => {
  it('rolls a legal NpcTrainer: learnset moves, damaging, types, a real avatar', async () => {
    const table = await learnsetTable();
    const trainer = rollNpcTrainer(6, { table, randomInt: () => 0 });
    assert.equal(trainer.team.length, 6);
    const avatarIds = new Set(TRAINER_AVATARS.map((a) => a.id));
    assert.ok(avatarIds.has(trainer.avatarId), `${trainer.avatarId} must be a known avatar`);
    const speciesIds = new Set(Object.keys(table));
    for (const mon of trainer.team) {
      // The dex number maps back to a species the table knows.
      const speciesId = Object.keys(table).find(
        (id) => SPECIES_DEX.species.get(id).num === mon.speciesNum,
      );
      assert.ok(speciesId, `${mon.speciesNum} must be in the table`);
      assert.ok(speciesIds.has(speciesId));
      assert.ok(mon.name.length > 0, 'the display name is the German species name');
      assert.equal(mon.item, null);
      for (const moveId of mon.moves) {
        assert.ok((table[speciesId!] ?? []).includes(moveId), `${moveId} must be learnable`);
        assert.ok(MOVE_LIBRARY.some((m) => m.showdownId === moveId), `${moveId} must exist in MOVE_LIBRARY`);
        assert.ok((MOVE_DEX.moves.get(moveId)?.basePower ?? 0) > 0, `${moveId} must damage`);
      }
      assert.equal(mon.types.length, mon.types.filter((t) => typeof t === 'string').length);
      assert.ok(mon.speciesNum >= 1 && mon.speciesNum <= 721);
    }
  });

  it('moves no more than four per Pokémon and respects the injected randomness', async () => {
    const table = await learnsetTable();
    let draw = 0;
    const trainer = rollNpcTrainer(3, {
      table,
      randomInt: (n) => {
        draw++;
        return draw % n;
      },
    });
    for (const mon of trainer.team) {
      assert.ok(mon.moves.length >= 1 && mon.moves.length <= 4);
    }
    assert.ok(draw > 0); // the roll actually used the injected source
  });
});
