import { computed, signal } from '@angular/core';
import { MajorStatus, type BattlePokemon } from '../models/pokemon.model';
import { Bag } from '../battle/bag';
import { applyBagItem, canUseOn, type BagItemContext } from '../battle/bag-effects';
import { bagItem, bagItemSellPrice, BAG_ITEMS, type BagItem } from '../models/bag-item.model';
import type { Move } from '../models/move.model';
import { sanitizeRunInventory, type RunInventory } from '../models/run-inventory.model';
import {
  CLASSIC_RUN_RULES,
  type RunRecoveryRules,
} from '../models/run-recovery-rules.model';
import {
  applyRunOptions,
  DEFAULT_RUN_OPTIONS,
  inventoryForRules,
  sanitizeRunOptions,
  type RunOptions,
} from '../models/run-options.model';
import type { RunMember } from '../models/trainer-run.model';
import type { TeamPokemon } from '../models/team.model';
import type { BattleFormat } from '../battle/battle-format';
import type { SceneId } from '../battle/battle-background';
import type { BattleBackground } from '../battle/battle-background';
import type { BattleMusicTheme } from './audio.service';

/**
 * Battle state that survives between fights of a run. `hp` is phase B (B0):
 * without it HP is always restored; with it the slots' current HP (0 =
 * fainted) carries over and `entryTeam` / `applyCarry` apply it.
 */
export interface RunCarry {
  /** Major-status per party slot (0..5). Volatiles dropped; fainted slots cleared. */
  status: { major: MajorStatus | null; toxicTurns: number; sleepTurns: number }[];
  /** Remaining PP, keyed "<slot>:<showdownId>" (battle.page's movePp map). */
  pp: Record<string, number>;
  /**
   * Current HP per party slot (0 = fainted, null = full); absent = full HP
   * (old saves). Phase B (B0): only kept when the challenge's rules carry HP.
   */
  hp?: (number | null)[];
}

/** What the battle screen hands back when a run fight ends (phase B, 8.5). */
export interface RunFightResult {
  /** The player's remaining bag after the fight (item id → count). */
  bag?: Record<string, number>;
}

/** Progress shared by every run mode: where the run stands and what it carries. */
export interface RunProgress {
  /** Every fight of the run is played in this format. */
  format: BattleFormat;
  /** Index of the next member to fight. */
  index: number;
  status: 'active' | 'won' | 'lost';
  /** Name of the member who ended the run, for the defeat screen. */
  lostTo: string | null;
  /** Carry-over from the previously won fight; null at the start of a run. */
  carry: RunCarry | null;
  /** Money and bag items that last through the whole run (phase B). */
  inventory: RunInventory;
  /** The toggles chosen on the options card when the run started (phase B). */
  options: RunOptions;
}

/**
 * A linear run of fights (Top-Vier, Arenaleiter, Cups): fought in order, spent
 * PP / lingering status carried through (HP too when the carry has it), one
 * loss ends the run. Persisted to localStorage so a reload resumes.
 *
 * Subclasses name the storage slot, say where the members come from (an
 * authored roster or the run itself) and read their own stored fields.
 */
export abstract class RunProgressService<
  M extends RunMember = RunMember,
  R extends RunProgress = RunProgress
> {
  /** localStorage key of this mode's run. */
  protected abstract storageKey(): string;
  /** The members of a run, in fight order; undefined when they can't be resolved. */
  protected abstract members(run: R): readonly M[] | undefined;
  /** Reads the mode's own fields of a stored run; null drops it. */
  protected abstract sanitizeRun(raw: Record<string, unknown>, progress: RunProgress): R | null;
  /** Page that shows this mode's run (the battle screen returns here). */
  abstract readonly route: string;

  protected readonly _run = signal<R | null>(this.load());
  readonly run = this._run.asReadonly();
  readonly hasRun = computed(() => this._run() !== null);

  /** The member the run currently points at, or undefined when finished / idle. */
  readonly currentMember = computed<M | undefined>(() => {
    const r = this._run();
    if (!r || r.status !== 'active') return undefined;
    return this.members(r)?.[r.index];
  });

  /** The fight waiting to start; consumed once by the battle screen. */
  private pending: M | null = null;

  setPending(member: M): void {
    this.pending = member;
  }

  takePending(): M | null {
    const m = this.pending;
    this.pending = null;
    return m;
  }

  // --- hooks for the battle screen ------------------------------------

  /** Music for this mode's fights; undefined = a random theme. */
  music(): { theme: BattleMusicTheme; gen: number } | undefined {
    return undefined;
  }

  /** Scene for a member's fight; null = the battle screen decides. */
  sceneFor(_member: M): SceneId | 'random' | null {
    return null;
  }

  /** Full background override for a member's fight; null = the battle screen decides. */
  backgroundFor(_member: M): BattleBackground | null {
    return null;
  }

  /** The party the player fights with; null = the active team. */
  entryTeam(): TeamPokemon[] | null {
    return null;
  }

  /** Key of this mode in the battle statistics (`core/stats`); null = not counted as a challenge. */
  statsKey(): string | null {
    return null;
  }

  // --- run lifecycle ------------------------------------------------

  /**
   * This mode's per-challenge rules (phase B4) before the run's own options:
   * what is restored between fights, whether items / shop exist, start money
   * and prize. Balance settings; the base default is the classic preset.
   */
  protected modeRules(): RunRecoveryRules {
    return CLASSIC_RUN_RULES;
  }

  /**
   * The effective recovery rules: the mode's preset with the run's options
   * (options card) applied. `options` defaults to the active run's options.
   */
  recoveryRules(options: RunOptions = this._run()?.options ?? DEFAULT_RUN_OPTIONS): RunRecoveryRules {
    return applyRunOptions(this.modeRules(), options);
  }

  /** Whether NPC trainers may use bag items in this run's battles. */
  npcItemsAllowed(): boolean {
    return this._run()?.options.npcItems ?? DEFAULT_RUN_OPTIONS.npcItems;
  }

  /**
   * The inventory a fresh run starts with (phase B: start money from the
   * rules, plus the standard bag when the rules refill it every fight).
   */
  protected startInventory(options: RunOptions): RunInventory {
    return inventoryForRules(this.recoveryRules(options));
  }

  /**
   * Prize money (Pokédollars) for winning the fight against `member` at
   * `index` of `total`. The rules' flat `prizePerWin` wins; otherwise base ×
   * stage factor, double for the last fight (champion / Elite Four bonus).
   */
  protected prizeFor(_member: M, index: number, total: number): number {
    const flat = this.recoveryRules().prizePerWin;
    if (flat !== null) return flat;
    const base = 1000;
    const stageFactor = 1 + index * 0.5;
    const championBonus = index === total - 1 ? 2 : 1;
    return Math.round(base * stageFactor * championBonus);
  }

  /** Applies the recovery rules to a freshly reported carry before storing it. */
  private applyRecoveryRules(carry: RunCarry | null): RunCarry | null {
    if (!carry) return null;
    const rules = this.recoveryRules();
    const status =
      rules.status === 'carry'
        ? carry.status
        : carry.status.map(() => ({ major: null, toxicTurns: 0, sleepTurns: 0 }));
    const pp = rules.pp === 'carry' ? carry.pp : {};
    let hp = carry.hp;
    if (hp && rules.hp !== 'carry') hp = undefined;
    else if (hp)
      hp = hp.map((h) => (h !== null && h <= 0 && rules.fainted === 'revive' ? null : h));
    const out: RunCarry = { status, pp };
    if (hp) out.hp = hp;
    return out;
  }

  /**
   * Report the outcome of the current fight and advance / end the run.
   * `result` hands the player's remaining bag back into the run inventory
   * (phase B, 8.5). Returns the prize money paid (0 on a loss / no run).
   */
  recordOutcome(won: boolean, carry: RunCarry | null, result?: RunFightResult): number {
    const r = this._run();
    const members = r ? this.members(r) : undefined;
    if (!r || !members || r.status !== 'active') return 0;

    if (!won) {
      this._run.set({ ...r, status: 'lost', lostTo: members[r.index]?.name ?? null, carry: null });
      this.persist();
      return 0;
    }

    const rules = this.recoveryRules();
    // Without a market the money would be useless, so none is paid out or shown.
    const prize = rules.shop ? this.prizeFor(members[r.index], r.index, members.length) : 0;
    const inventory: RunInventory = {
      money: r.inventory.money + prize,
      // The remaining bag only returns to the inventory when the bag is 'keep';
      // 'refill' starts every fight with the standard bag instead.
      bag:
        rules.bag === 'keep' && result?.bag ? Bag.from(result.bag).toJSON() : r.inventory.bag,
    };
    carry = this.applyRecoveryRules(carry);
    const index = r.index + 1;
    const done = index >= members.length;
    this._run.set({
      ...r,
      index: done ? r.index : index,
      status: done ? 'won' : 'active',
      carry,
      inventory,
    });
    this.persist();
    return prize;
  }

  reset(): void {
    this._run.set(null);
    this.pending = null;
    try {
      localStorage.removeItem(this.storageKey());
    } catch {
      /* storage unavailable - the in-memory clear is enough for this session */
    }
  }

  // --- shop and out-of-battle bag (phase B3 / 8.3) -------------------

  /** Whether this run has a shop between fights. */
  canShop(): boolean {
    return this._run()?.status === 'active' && this.recoveryRules().shop;
  }

  /** Whether bag items may be used in this run's battles. */
  itemsAllowed(): boolean {
    return this.recoveryRules().itemsAllowed;
  }

  /** The items this run's shop sells, in catalogue order. */
  shopStock(): BagItem[] {
    const stock = this.recoveryRules().shopStock;
    return stock ? BAG_ITEMS.filter((it) => stock.includes(it.id)) : [...BAG_ITEMS];
  }

  /** Buy one `itemId` from the run shop; false when not for sale / too expensive / bag full. */
  buyItem(itemId: string): boolean {
    const r = this._run();
    const item = bagItem(itemId);
    if (!r || r.status !== 'active' || !item || !this.canShop()) return false;
    if (!this.shopStock().some((s) => s.id === itemId)) return false;
    if (r.inventory.money < item.price) return false;
    const bag = Bag.from(r.inventory.bag);
    if (bag.count(itemId) >= 99) return false;
    bag.add(itemId, 1);
    this._run.set({
      ...r,
      inventory: { money: r.inventory.money - item.price, bag: bag.toJSON() },
    });
    this.persist();
    return true;
  }

  /** Sell one `itemId` back at half price; false when the bag has none. */
  sellItem(itemId: string): boolean {
    const r = this._run();
    const item = bagItem(itemId);
    if (!r || r.status !== 'active' || !item || !this.canShop()) return false;
    const bag = Bag.from(r.inventory.bag);
    if (!bag.take(itemId)) return false;
    this._run.set({
      ...r,
      inventory: {
        money: r.inventory.money + bagItemSellPrice(item),
        bag: bag.toJSON(),
      },
    });
    this.persist();
    return true;
  }

  /**
   * Use a bag item outside battle on the carried team (concept 8.3): applies
   * the same pure rules as the engine ({@link canUseOn} / {@link applyBagItem})
   * to party slot `slot` and writes HP / status / PP back into the carry.
   * `party` is the team as fresh full-HP battle Pokémon; the carry is applied
   * on top. X items (boosts) are battle-only and rejected here.
   */
  useItemOutOfBattle(
    itemId: string,
    slot: number,
    moveId: string | null,
    party: BattlePokemon[],
    movesets: Move[][],
    maxPp: (move: Move) => number,
  ): boolean {
    const r = this._run();
    const item = bagItem(itemId);
    if (!r || r.status !== 'active' || !item || !this.itemsAllowed()) return false;
    if (item.effect.kind === 'boost') return false;
    if (slot < 0 || slot >= party.length) return false;
    const bag = Bag.from(r.inventory.bag);
    if (!bag.take(itemId)) return false;

    // The team as it would enter the next fight: fresh, plus the carry.
    const carry = r.carry ?? { status: [], pp: {} };
    const team = party.map((p, i) => ({
      ...p,
      currentHp:
        carry.hp?.[i] === null || carry.hp?.[i] === undefined
          ? p.maxHp
          : Math.max(0, Math.min(p.maxHp, carry.hp[i] as number)),
      status: { ...p.status, ...(carry.status[i] ?? {}) },
    }));
    const target = team[slot];
    const moves = movesets[slot] ?? [];
    const ctx: BagItemContext = {
      moves,
      ppOf: (id: string) => carry.pp[`${slot}:${id}`] ?? null,
      maxPp,
    };
    if (!canUseOn(item, target, moveId, ctx)) {
      bag.add(itemId, 1);
      return false;
    }
    const res = applyBagItem(item, target, moveId, ctx);

    const hp = [...(carry.hp ?? team.map((p) => p.maxHp))];
    hp[slot] = res.patch.currentHp ?? target.currentHp;
    const status = [...carry.status];
    while (status.length < team.length) status.push({ major: null, toxicTurns: 0, sleepTurns: 0 });
    status[slot] = res.patch.status
      ? {
          major: res.patch.status.major,
          toxicTurns: res.patch.status.toxicTurns,
          sleepTurns: res.patch.status.sleepTurns,
        }
      : { major: target.status.major, toxicTurns: target.status.toxicTurns, sleepTurns: target.status.sleepTurns };
    const pp = { ...carry.pp };
    for (const [id, n] of Object.entries(res.pp ?? {})) pp[`${slot}:${id}`] = n;

    this._run.set({
      ...r,
      carry: { status, pp, hp },
      inventory: { ...r.inventory, bag: bag.toJSON() },
    });
    this.persist();
    return true;
  }

  /** Starts a fresh run. */
  protected begin(run: R): void {
    this._run.set(run);
    this.persist();
  }

  // --- persistence ---------------------------------------------

  protected persist(): void {
    try {
      const r = this._run();
      if (r) localStorage.setItem(this.storageKey(), JSON.stringify(r));
      else localStorage.removeItem(this.storageKey());
    } catch {
      /* storage unavailable - keep the run in memory for this session */
    }
  }

  private load(): R | null {
    try {
      const raw = localStorage.getItem(this.storageKey());
      if (!raw) return null;
      return this.sanitize(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private sanitize(v: unknown): R | null {
    if (!v || typeof v !== 'object') return null;
    const r = v as Record<string, unknown>;
    const status = r['status'];
    if (status !== 'active' && status !== 'won' && status !== 'lost') return null;
    const run = this.sanitizeRun(r, {
      format: r['format'] === 'doubles' ? 'doubles' : 'singles',
      index: typeof r['index'] === 'number' ? Math.max(0, Math.round(r['index'])) : 0,
      status,
      lostTo: typeof r['lostTo'] === 'string' ? r['lostTo'] : null,
      carry: sanitizeCarry(r['carry']),
      inventory: sanitizeRunInventory(r['inventory']),
      options: sanitizeRunOptions(r['options']),
    });
    const members = run ? this.members(run) : undefined;
    if (!run || !members?.length) return null;
    return { ...run, index: Math.min(members.length - 1, run.index) };
  }
}

export function sanitizeCarry(v: unknown): RunCarry | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const status = Array.isArray(c['status'])
    ? (c['status'] as unknown[]).map((s) => {
        const o = (s ?? {}) as Record<string, unknown>;
        return {
          major: (o['major'] ?? null) as MajorStatus | null,
          toxicTurns: typeof o['toxicTurns'] === 'number' ? o['toxicTurns'] : 0,
          sleepTurns: typeof o['sleepTurns'] === 'number' ? o['sleepTurns'] : 0,
        };
      })
    : [];
  const pp: Record<string, number> = {};
  if (c['pp'] && typeof c['pp'] === 'object') {
    for (const [k, val] of Object.entries(c['pp'] as Record<string, unknown>)) {
      if (typeof val === 'number') pp[k] = val;
    }
  }
  // Phase B (B0): optional per-slot HP carry (null = full HP); absent in old saves.
  let hp: (number | null)[] | undefined;
  if (Array.isArray(c['hp'])) {
    hp = (c['hp'] as unknown[]).map((n) =>
      n === null
        ? null
        : typeof n === 'number' && Number.isFinite(n)
          ? Math.max(0, Math.floor(n))
          : 0
    );
  }
  return { status, pp, hp };
}
