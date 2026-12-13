import { isRemovableItem, itemSwap, knockOffPowerMult, KNOCK_OFF_MULT } from './item-disruption';
import { BattlePokemon, freshBoosts, freshStatus } from '../models/pokemon.model';

/**
 * The Knock Off / Trick / Switcheroo rules (item-disruption.ts), pinned
 * against @pkmn/sim Gen 8, probed live before these expectations were
 * written (scripted sim battles: a Knock Off removes Leftovers from Snorlax
 * but leaves a Charizardite X on Charizard, a Flame Plate on Arceus, the
 * Griseous Orb on Giratina, the Blue Orb on Kyogre, the Rusted Sword on
 * Zacian and a Z-Crystal on anyone; the same items on the wrong species
 * leave their holder). Never this engine's own output.
 */

const mon = (dexId: number, item: string | null): BattlePokemon => ({
  dexId,
  name: `#${dexId}`,
  maxHp: 300,
  currentHp: 300,
  types: [],
  status: freshStatus(),
  boosts: freshBoosts(),
  item,
});

const CHARIZARD = 6, BLASTOISE = 9, SNORLAX = 143, MEW = 151,
  KYOGRE = 382, GIRATINA = 487, ARCEUS = 493, GENESECT = 649,
  ZACIAN = 888;

describe('item disruption (Knock Off / Trick / Switcheroo rules)', () => {
  describe('isRemovableItem (the sim\'s TakeItem rule)', () => {
    it('an item without its own rule always leaves its holder', () => {
      expect(isRemovableItem(mon(SNORLAX, 'leftovers'))).toBeTrue();
      expect(isRemovableItem(mon(SNORLAX, 'choicescarf'))).toBeTrue();
      expect(isRemovableItem(mon(CHARIZARD, 'choiceband'))).toBeTrue();
    });

    it('no item is never removable', () => {
      expect(isRemovableItem(mon(SNORLAX, null))).toBeFalse();
    });

    it('a Mega Stone does not leave its own species line', () => {
      expect(isRemovableItem(mon(CHARIZARD, 'charizarditex'))).toBeFalse();
      // on any other holder it is just an item (probed live)
      expect(isRemovableItem(mon(BLASTOISE, 'charizarditex'))).toBeTrue();
    });

    it('species-bound items stay on their species (probed live)', () => {
      expect(isRemovableItem(mon(GIRATINA, 'griseousorb'))).toBeFalse();
      expect(isRemovableItem(mon(MEW, 'griseousorb'))).toBeTrue();
      expect(isRemovableItem(mon(ARCEUS, 'flameplate'))).toBeFalse();
      expect(isRemovableItem(mon(ARCEUS, 'leftovers'))).toBeTrue();
      expect(isRemovableItem(mon(GENESECT, 'burndrive'))).toBeFalse();
      expect(isRemovableItem(mon(KYOGRE, 'blueorb'))).toBeFalse();
      expect(isRemovableItem(mon(ZACIAN, 'rustedsword'))).toBeFalse();
    });

    it('a Z-Crystal never leaves its holder', () => {
      expect(isRemovableItem(mon(SNORLAX, 'normaliumz'))).toBeFalse();
    });

    it('Mail only leaves via Knock Off, never via Trick (probed live)', () => {
      const holder = mon(SNORLAX, 'mail');
      expect(isRemovableItem(holder, holder, 'knockoff')).toBeTrue();
      expect(isRemovableItem(holder, mon(MEW, null))).toBeFalse();
    });

    it('an unknown item id behaves like the sim\'s missing rule: removable', () => {
      expect(isRemovableItem(mon(MEW, 'notanitem'))).toBeTrue();
    });
  });

  describe('knockOffPowerMult', () => {
    it('is x1.5 exactly while the target holds a removable item, x1 otherwise', () => {
      expect(knockOffPowerMult(mon(SNORLAX, 'leftovers'))).toBe(KNOCK_OFF_MULT);
      expect(knockOffPowerMult(mon(SNORLAX, 'choicescarf'))).toBe(KNOCK_OFF_MULT);
      expect(knockOffPowerMult(mon(SNORLAX, null))).toBe(1);
      expect(knockOffPowerMult(mon(CHARIZARD, 'charizarditex'))).toBe(1); // own Mega Stone
      expect(knockOffPowerMult(mon(SNORLAX, 'normaliumz'))).toBe(1); // Z-Crystal
    });
  });

  describe('itemSwap (Trick / Switcheroo)', () => {
    it('swaps both items', () => {
      expect(itemSwap(mon(CHARIZARD, 'choicescarf'), mon(SNORLAX, 'leftovers'))).toEqual({
        userItem: 'leftovers',
        targetItem: 'choicescarf',
      });
    });

    it('moves the one item over when the other side holds nothing', () => {
      expect(itemSwap(mon(CHARIZARD, null), mon(SNORLAX, 'leftovers'))).toEqual({
        userItem: 'leftovers',
        targetItem: null,
      });
      expect(itemSwap(mon(CHARIZARD, 'choicescarf'), mon(SNORLAX, null))).toEqual({
        userItem: null,
        targetItem: 'choicescarf',
      });
    });

    it('fails when both hold nothing', () => {
      expect(itemSwap(mon(CHARIZARD, null), mon(SNORLAX, null))).toBeNull();
    });

    it('fails when either item cannot leave its holder', () => {
      // the target's own Mega Stone
      expect(itemSwap(mon(SNORLAX, 'leftovers'), mon(CHARIZARD, 'charizarditex'))).toBeNull();
      // the user's own Mega Stone
      expect(itemSwap(mon(CHARIZARD, 'charizarditex'), mon(SNORLAX, 'leftovers'))).toBeNull();
      // a Z-Crystal on the user
      expect(itemSwap(mon(SNORLAX, 'normaliumz'), mon(CHARIZARD, 'leftovers'))).toBeNull();
    });

    it('fails when either item cannot be received by the other side (the sim\'s receiver-side TakeItem check, probed live)', () => {
      // Snorlax holding Charizardite X Tricks Charizard: the stone cannot land on Charizard
      expect(itemSwap(mon(SNORLAX, 'charizarditex'), mon(CHARIZARD, 'leftovers'))).toBeNull();
      // Charizard holding Leftovers Tricks a Snorlax holding Charizardite X: same, the other way round
      expect(itemSwap(mon(CHARIZARD, 'leftovers'), mon(SNORLAX, 'charizarditex'))).toBeNull();
      // Kyogre receiving the Blue Orb via Switcheroo
      expect(itemSwap(mon(SNORLAX, 'blueorb'), mon(KYOGRE, 'leftovers'))).toBeNull();
      // a plain swap still works
      expect(itemSwap(mon(SNORLAX, 'charizarditex'), mon(BLASTOISE, 'leftovers'))).toEqual({
        userItem: 'leftovers',
        targetItem: 'charizarditex',
      });
    });
  });
});
