import { ScenarioBuilder, useMove } from './scenario-builder';

const setup = (seed: string, script: string[], hp?: number) =>
  new ScenarioBuilder()
    .seed(seed)
    .player({
      mons: [{ dexId: 143, moves: ['stockpile', 'spitup', 'swallow'], currentHp: hp }],
      script: script.map((m) => useMove(m)),
    })
    .opponent({ mons: [{ dexId: 113, moves: ['splash'], boosts: { def: 6 } }] })
    .build();

describe('Stockpile / Spit Up / Swallow', () => {
  it('Stockpile twice, then Spit Up hits and drops the layers', async () => {
    const sc = setup('stockpile', ['stockpile', 'stockpile', 'spitup']);
    await sc.run();
    const keys = sc.logKeys;
    const spit = keys.indexOf('battle.log.hit');
    expect(spit).toBeGreaterThan(-1);
    expect(keys.slice(0, spit).filter((k) => k === 'battle.log.stockpile').length).toBe(2);
    expect(keys.indexOf('battle.log.stockpileEnd')).toBeGreaterThan(spit);
  });

  it('Spit Up and Swallow fail without layers', async () => {
    const sc = setup('nostock', ['spitup', 'swallow']);
    await sc.run();
    expect(sc.logKeys.filter((k) => k === 'battle.log.failed').length).toBeGreaterThanOrEqual(2);
  });

  it('Swallow heals and ends the stockpile', async () => {
    const sc = setup('swallow', ['stockpile', 'swallow'], 100);
    await sc.run();
    expect(sc.logKeys).toContain('battle.log.selfHeal');
    expect(sc.logKeys).toContain('battle.log.stockpileEnd');
  });
});
