import { StatsTable } from '@pkmn/sim';
import { speciesAbilities } from '../models/ability.model';
import { seededRng } from './engine/rng';
import { pickAbility } from './npc-abilities';

const HARMFUL = ['truant', 'slowstart', 'defeatist', 'klutz', 'stall'];
const physical: StatsTable = { hp: 300, atk: 350, def: 250, spa: 150, spd: 250, spe: 250 };
const special: StatsTable = { hp: 300, atk: 150, def: 250, spa: 350, spd: 250, spe: 250 };

function rolls(input: Parameters<typeof pickAbility>[0], n = 200): (string | undefined)[] {
  const rng = seededRng('npc-abilities');
  return Array.from({ length: n }, () => pickAbility(input, rng));
}

describe('pickAbility', () => {
  it('always returns one of the species abilities', () => {
    for (const speciesId of ['scizor', 'breloom', 'azumarill', 'lopunny', 'sableye', 'durant', 'gyarados', 'kingdra']) {
      const own = speciesAbilities(speciesId);
      for (const a of rolls({ speciesId, moves: ['tackle', 'earthquake'], stats: physical }, 50)) {
        expect(own).withContext(speciesId).toContain(a!);
      }
    }
  });

  it('never picks a harmful ability while another option exists (200 rolls each)', () => {
    for (const speciesId of ['lopunny', 'buneary', 'sableye', 'durant']) {
      for (const a of rolls({ speciesId, moves: ['return', 'icepunch'], stats: physical })) {
        expect(HARMFUL).withContext(speciesId).not.toContain(a!);
      }
    }
  });

  it('keeps a harmful ability when it is the only one', () => {
    expect(pickAbility({ speciesId: 'slaking', moves: ['return'], stats: physical })).toBe('truant');
  });

  it('never picks Technician without an attack of at most 60 BP (200 rolls)', () => {
    const set = { speciesId: 'scizor', moves: ['xscissor', 'ironhead', 'superpower', 'swordsdance'], stats: physical };
    expect(rolls(set)).not.toContain('technician');
  });

  it('picks Technician when the set has a weak attack', () => {
    const set = { speciesId: 'scizor', moves: ['bulletpunch', 'bugbite', 'uturn', 'swordsdance'], stats: physical };
    expect(rolls(set, 50).every((a) => a === 'technician')).toBe(true);
  });

  it('picks Huge Power only for physical sets', () => {
    const phys = rolls({ speciesId: 'azumarill', moves: ['waterfall', 'playrough'], stats: physical }, 50);
    expect(phys.every((a) => a === 'hugepower')).toBe(true);
    const spec = rolls({ speciesId: 'azumarill', moves: ['surf', 'icebeam'], stats: special }, 50);
    expect(spec).not.toContain('hugepower');
  });

  it('needs a punch for Iron Fist', () => {
    expect(rolls({ speciesId: 'hitmonchan', moves: ['drainpunch', 'icepunch'], stats: physical }, 50).every((a) => a === 'ironfist')).toBe(true);
    expect(rolls({ speciesId: 'hitmonchan', moves: ['closecombat', 'earthquake'], stats: physical })).not.toContain('ironfist');
  });

  it('picks Swift Swim only with a rain setter on the team', () => {
    const base = { speciesId: 'kabutops', moves: ['waterfall', 'stoneedge'], stats: physical };
    expect(rolls(base)).not.toContain('swiftswim');
    const rain = rolls({ ...base, teamWeatherSetters: new Set(['rain'] as const) }, 50);
    expect(rain.every((a) => a === 'swiftswim')).toBe(true);
  });

  it('always takes Intimidate when the species has it', () => {
    expect(rolls({ speciesId: 'gyarados', moves: ['waterfall'], stats: physical }, 50).every((a) => a === 'intimidate')).toBe(true);
  });

  it('returns undefined for an unknown species', () => {
    expect(pickAbility({ speciesId: 'nosuchmon', moves: [], stats: null })).toBeUndefined();
  });
});
