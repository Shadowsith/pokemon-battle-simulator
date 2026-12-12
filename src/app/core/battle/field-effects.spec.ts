import { MOVE_LIBRARY, Move } from '../models/move.model';
import {
  TERRAIN_BOOST,
  TERRAIN_TURNS,
  TERRAIN_WEAKEN,
  TAILWIND_SPEED,
  TAILWIND_TURNS,
  TRICK_ROOM_TURNS,
  grassyTerrainHeal,
  isTailwindMove,
  isTrickRoomMove,
  moveSetsTerrain,
  orderSpeed,
  terrainBlocksStatus,
  terrainPowerMult,
} from './field-effects';

/**
 * The pure Gen 8 rules for the field effects (Trick Room, Tailwind, the
 * terrains), L1 in `docs/battle-logic-check.md` §3. Every expected value comes
 * from @pkmn/sim's Gen 8 condition data (chainModify([5325, 4096]) boosts,
 * chainModify(0.5) halvings, `10000 - speed` inversion), never from our
 * engine output.
 */

const moves = (...ids: string[]): Move[] => ids.map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id)!);
const mon = (types: string[], item?: string, ability?: string) => ({
  maxHp: 320,
  types,
  ...(item ? { item } : {}),
  ...(ability ? { ability } : {}),
});

describe('field effects (Gen 8) - pure rules', () => {
  it('maps the terrain / Tailwind / Trick Room moves and nothing else', () => {
    expect(moveSetsTerrain(moves('electricterrain')[0])).toBe('electricterrain');
    expect(moveSetsTerrain(moves('grassyterrain')[0])).toBe('grassyterrain');
    expect(moveSetsTerrain(moves('mistyterrain')[0])).toBe('mistyterrain');
    expect(moveSetsTerrain(moves('tackle')[0])).toBeNull();
    expect(isTailwindMove(moves('tailwind')[0])).toBeTrue();
    expect(isTailwindMove(moves('splash')[0])).toBeFalse();
    expect(isTrickRoomMove(moves('trickroom')[0])).toBeTrue();
    expect(isTrickRoomMove(moves('splash')[0])).toBeFalse();
    expect(TERRAIN_TURNS).toBe(5);
    expect(TRICK_ROOM_TURNS).toBe(5);
    expect(TAILWIND_TURNS).toBe(4);
  });

  describe('terrainPowerMult (the sim\'s onBasePower handlers)', () => {
    it('Electric Terrain boosts a grounded attacker\'s Electric moves by 5325/4096', () => {
      const attacker = mon(['electric']);
      const bolt = moves('thunderbolt')[0];
      expect(terrainPowerMult('electricterrain', bolt, attacker, mon(['normal']))).toBe(TERRAIN_BOOST);
      expect(terrainPowerMult('electricterrain', bolt, attacker, mon(['normal']))).toBe(5325 / 4096);
      // a Flying-type attacker or one holding an Air Balloon sits the boost out
      expect(terrainPowerMult('electricterrain', bolt, mon(['electric', 'flying']), mon(['normal']))).toBe(1);
      expect(terrainPowerMult('electricterrain', bolt, mon(['electric'], 'airballoon'), mon(['normal']))).toBe(1);
      // other move types are untouched
      expect(terrainPowerMult('electricterrain', moves('tackle')[0], attacker, mon(['normal']))).toBe(1);
      // no terrain: no boost
      expect(terrainPowerMult(null, bolt, attacker, mon(['normal']))).toBe(1);
    });

    it('Grassy Terrain boosts Grass moves of a grounded attacker and halves Earthquake / Bulldoze / Magnitude against a grounded defender', () => {
      const attacker = mon(['grass']);
      const defender = mon(['normal']);
      expect(terrainPowerMult('grassyterrain', moves('leafstorm')[0], attacker, defender)).toBe(TERRAIN_BOOST);
      expect(terrainPowerMult('grassyterrain', moves('leafstorm')[0], mon(['grass', 'flying']), defender)).toBe(1);
      for (const id of ['earthquake', 'bulldoze', 'magnitude']) {
        expect(terrainPowerMult('grassyterrain', moves(id)[0], mon(['ground']), defender)).toBe(TERRAIN_WEAKEN);
        // an airborne defender is not protected by the terrain
        expect(terrainPowerMult('grassyterrain', moves(id)[0], mon(['ground']), mon(['normal', 'flying']))).toBe(1);
      }
      // other moves are not halved
      expect(terrainPowerMult('grassyterrain', moves('tackle')[0], attacker, defender)).toBe(1);
    });

    it('Misty Terrain halves Dragon moves against a grounded defender only', () => {
      const dragon = moves('dragonclaw')[0];
      expect(terrainPowerMult('mistyterrain', dragon, mon(['dragon']), mon(['normal']))).toBe(TERRAIN_WEAKEN);
      expect(terrainPowerMult('mistyterrain', dragon, mon(['dragon']), mon(['normal', 'flying']))).toBe(1);
      expect(terrainPowerMult('mistyterrain', moves('tackle')[0], mon(['dragon']), mon(['normal']))).toBe(1);
    });

    it('status moves never take a terrain multiplier', () => {
      expect(terrainPowerMult('electricterrain', moves('thunderwave')[0], mon(['electric']), mon(['normal']))).toBe(1);
      expect(terrainPowerMult('mistyterrain', moves('splash')[0], mon(['normal']), mon(['normal']))).toBe(1);
    });
  });

  describe('terrainBlocksStatus (the sim\'s onSetStatus / onTryAddVolatile)', () => {
    it('Electric Terrain keeps a grounded Pokémon awake - and only that', () => {
      const grounded = mon(['normal']);
      expect(terrainBlocksStatus('electricterrain', grounded, 'slp')).toBeTrue();
      expect(terrainBlocksStatus('electricterrain', grounded, 'psn')).toBeFalse();
      expect(terrainBlocksStatus('electricterrain', grounded, 'confusion')).toBeFalse();
      expect(terrainBlocksStatus('electricterrain', mon(['normal', 'flying']), 'slp')).toBeFalse();
      expect(terrainBlocksStatus('electricterrain', mon(['normal'], 'airballoon'), 'slp')).toBeFalse();
    });

    it('Misty Terrain blocks every status and confusion for a grounded Pokémon', () => {
      const grounded = mon(['normal']);
      for (const status of ['slp', 'psn', 'tox', 'brn', 'par', 'frz', 'confusion'] as const) {
        expect(terrainBlocksStatus('mistyterrain', grounded, status)).toBeTrue();
      }
      expect(terrainBlocksStatus('mistyterrain', mon(['normal', 'flying']), 'brn')).toBeFalse();
      expect(terrainBlocksStatus(null, grounded, 'brn')).toBeFalse();
    });
  });

  it('Grassy Terrain heals 1/16 of max HP at the end of the turn', () => {
    expect(grassyTerrainHeal({ maxHp: 320 })).toBe(20);
    expect(grassyTerrainHeal({ maxHp: 100 })).toBe(6);
    expect(grassyTerrainHeal({ maxHp: 15 })).toBe(1);
  });

  describe('orderSpeed (the sim\'s getActionSpeed)', () => {
    it('Tailwind doubles the Speed of the side that used it', () => {
      expect(orderSpeed(100, true, false)).toBe(200);
      expect(orderSpeed(100, false, false)).toBe(100);
      expect(TAILWIND_SPEED).toBe(2);
    });

    it('Trick Room inverts the Speed with the sim\'s 10000 - speed', () => {
      expect(orderSpeed(100, false, true)).toBe(10000 - 100);
      expect(orderSpeed(300, false, true)).toBe(10000 - 300);
      // a slower Pokémon sorts after the inversion as the faster one
      expect(orderSpeed(100, false, true)).toBeGreaterThan(orderSpeed(300, false, true));
      // ties stay ties
      expect(orderSpeed(200, false, true)).toBe(orderSpeed(200, false, true));
      // Tailwind and Trick Room stack: the doubled speed is what gets inverted
      expect(orderSpeed(100, true, true)).toBe(10000 - 200);
    });
  });
});
