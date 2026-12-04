/**
 * Ruleset-specific settings, declared as data so the config page can render
 * them without code per ruleset (docs/cups-concept.md, 2.2).
 */

export type CupOptionValue = boolean | number | string | string[];

interface CupOptionBase {
  /** Key in `CupConfig.options`. */
  key: string;
  /** i18n key of the label. */
  labelKey: string;
}

export interface CupToggleOption extends CupOptionBase {
  kind: 'toggle';
  default: boolean;
}

export interface CupStepperOption extends CupOptionBase {
  kind: 'stepper';
  min: number;
  max: number;
  default: number;
}

export interface CupSelectOption extends CupOptionBase {
  kind: 'select';
  choices: { value: string; labelKey: string }[];
  default: string;
}

/** Type chips; values are capitalised type names ("Water"). */
export interface CupTypesOption extends CupOptionBase {
  kind: 'types';
  max: number;
  default: string[];
}

export type CupOptionDef = CupToggleOption | CupStepperOption | CupSelectOption | CupTypesOption;

/** The default value of every option. */
export function defaultOptionValues(defs: readonly CupOptionDef[]): Record<string, CupOptionValue> {
  return Object.fromEntries(defs.map((d) => [d.key, cloneValue(d.default)]));
}

/**
 * Reads option values against their schema: unknown keys are dropped, missing
 * or malformed values get the default, numbers are clamped, select values must
 * be one of the choices and type lists are trimmed to `max`.
 */
export function sanitizeOptionValues(
  defs: readonly CupOptionDef[],
  raw: unknown
): Record<string, CupOptionValue> {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, CupOptionValue> = {};
  for (const def of defs) out[def.key] = sanitizeOne(def, src[def.key]);
  return out;
}

function sanitizeOne(def: CupOptionDef, v: unknown): CupOptionValue {
  switch (def.kind) {
    case 'toggle':
      return typeof v === 'boolean' ? v : def.default;
    case 'stepper':
      return typeof v === 'number' && Number.isFinite(v)
        ? Math.max(def.min, Math.min(def.max, Math.round(v)))
        : def.default;
    case 'select':
      return typeof v === 'string' && def.choices.some((c) => c.value === v) ? v : def.default;
    case 'types': {
      if (!Array.isArray(v)) return [...def.default];
      const list = [...new Set(v.filter((t): t is string => typeof t === 'string'))];
      return list.slice(0, def.max);
    }
  }
}

function cloneValue(v: CupOptionValue): CupOptionValue {
  return Array.isArray(v) ? [...v] : v;
}
