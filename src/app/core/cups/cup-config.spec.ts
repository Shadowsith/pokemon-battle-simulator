import { clampCupConfig, defaultCupConfig, sanitizeCupConfig } from './cup-config';
import type { CupOptionDef } from './cup-options';
import { sanitizeOptionValues } from './cup-options';
import { planStages, stageLabel } from './cup-plan';
import { rulesetById } from './cup-registry';

describe('cup config', () => {
  const junior = rulesetById('junior')!;

  it('defaults to singles, 6 Pokémon, 5 fights with a champion', () => {
    const c = defaultCupConfig(junior);
    expect(c).toEqual(
      jasmine.objectContaining({
        rulesetId: 'junior',
        format: 'singles',
        teamSize: 6,
        stageCount: 5,
        champion: true,
      })
    );
  });

  it('clamps team size (doubles needs 2) and stage count', () => {
    const c = clampCupConfig(
      { ...defaultCupConfig(junior), format: 'doubles', teamSize: 1, stageCount: 20 },
      junior
    );
    expect(c.teamSize).toBe(2);
    expect(c.stageCount).toBe(8);
  });

  it('drops stored configs of unknown rulesets', () => {
    expect(sanitizeCupConfig({ rulesetId: 'galar-cup' }, rulesetById)).toBeNull();
    expect(sanitizeCupConfig({ rulesetId: 'junior', teamSize: 3 }, rulesetById)?.teamSize).toBe(3);
  });

  it('sanitizes option values against their schema', () => {
    const defs: CupOptionDef[] = [
      { kind: 'toggle', key: 'a', labelKey: 'x', default: false },
      { kind: 'stepper', key: 'b', labelKey: 'x', min: 1, max: 3, default: 2 },
      {
        kind: 'select',
        key: 'c',
        labelKey: 'x',
        choices: [{ value: 'v', labelKey: 'x' }],
        default: 'v',
      },
      { kind: 'types', key: 'd', labelKey: 'x', max: 1, default: [] },
    ];
    expect(
      sanitizeOptionValues(defs, { a: 'yes', b: 9, c: 'nope', d: ['Fire', 'Water'], e: 1 })
    ).toEqual({
      a: false,
      b: 3,
      c: 'v',
      d: ['Fire'],
    });
  });

  it('plans the stages with the champion last', () => {
    const plan = planStages({ stageCount: 3, champion: true });
    expect(plan.map((s) => s.champion)).toEqual([false, false, true]);
    expect(stageLabel(plan[0])).toEqual({ key: 'cups.stage.fight', params: { n: 1, count: 3 } });
    expect(stageLabel(plan[2]).key).toBe('cups.stage.final');
    expect(planStages({ stageCount: 3, champion: false }).some((s) => s.champion)).toBe(false);
  });
});
