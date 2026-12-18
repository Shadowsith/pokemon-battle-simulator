/**
 * Registered players (docs/multiplayer-server-concept.md, "Login modes").
 *
 * The login itself is not built yet: this service is the storage half, so the
 * OAuth flow (next step) only has to resolve a provider identity to a user or
 * create one. Nicknames are validated with the same rules as the online lobby
 * (`names.ts`), so a registered name cannot be something a guest could not
 * pick either — and they are **unique**: the database keeps a unique index on
 * the folded name, so no two accounts answer to the same name.
 */

import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { ServerOrm } from '../db/database';
import { users, type AuthProvider } from '../db/schema';
import { foldName, validateProfileName, type NameRules, type NameValidation } from '../names';

/** A row of `users`, timestamps as `Date`. */
export interface User {
  readonly id: string;
  readonly nickname: string;
  readonly nicknameFolded: string;
  readonly authProvider: AuthProvider | null;
  readonly authProviderId: string | null;
  readonly createdAt: Date;
  readonly lastLoginAt: Date | null;
}

/** Input for {@link UserService.create}. */
export interface CreateUserInput {
  /** Display name as typed; validated and normalised by the service. */
  readonly nickname: string;
  /** Provider that signs the account in; omitted until the OAuth flow exists. */
  readonly provider?: AuthProvider;
  /** The provider's own user id (OAuth `sub`). */
  readonly providerUserId?: string;
}

/** Thrown when a nickname fails the lobby's name rules. */
export class InvalidNicknameError extends Error {
  constructor(readonly validation: Extract<NameValidation, { ok: false }>) {
    super(`invalid nickname (${validation.reason}): ${validation.details}`);
    this.name = 'InvalidNicknameError';
  }
}

/**
 * Thrown when the nickname is already taken. Uniqueness is checked on the
 * folded form (`foldName`), so "Ash", "ASH" and the Cyrillic look-alike all
 * count as the same name — a registered name cannot be squatted by a
 * look-alike or a case variant.
 */
export class NicknameTakenError extends Error {
  constructor(readonly nickname: string) {
    super(`nickname already taken: ${nickname}`);
    this.name = 'NicknameTakenError';
  }
}

export interface UserServiceOptions {
  /** Clock used for `createdAt` / `lastLoginAt`; injectable for specs. */
  now?: () => Date;
  /** Id generator; injectable for specs. */
  newId?: () => string;
  /** Name rules; defaults to the lobby's (`DEFAULT_NAME_RULES`). */
  nameRules?: NameRules;
}

/** Reads and writes the `users` table. */
export class UserService {
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly nameRules: NameRules | undefined;

  constructor(
    private readonly db: ServerOrm,
    options: UserServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? randomUUID;
    this.nameRules = options.nameRules;
  }

  /**
   * Creates a user. The nickname is NFKC-normalised, checked against the
   * lobby's rules and stored with its folded form.
   *
   * @throws InvalidNicknameError when the name breaks the rules.
   * @throws NicknameTakenError when the folded name is already registered.
   */
  create(input: CreateUserInput): User {
    const validation = validateProfileName(input.nickname, this.nameRules);
    if (!validation.ok) throw new InvalidNicknameError(validation);
    if (this.findByNickname(validation.name) !== undefined) {
      throw new NicknameTakenError(validation.name);
    }
    const user: User = {
      id: this.newId(),
      nickname: validation.name,
      nicknameFolded: validation.folded,
      authProvider: input.provider ?? null,
      authProviderId: input.providerUserId ?? null,
      createdAt: this.now(),
      lastLoginAt: null,
    };
    try {
      this.db.insert(users).values(user).run();
    } catch (err) {
      // A concurrent insert can win between the check above and this insert;
      // the unique index is the real guard, so translate its error instead of
      // leaking a SQLITE_CONSTRAINT to the caller.
      if (this.findByNickname(user.nickname) !== undefined) {
        throw new NicknameTakenError(user.nickname);
      }
      throw err;
    }
    return user;
  }

  /** The user with this id, or undefined. */
  findById(id: string): User | undefined {
    const row = this.db.select().from(users).where(eq(users.id, id)).get();
    return row === undefined ? undefined : toUser(row);
  }

  /**
   * The user linked to a provider identity — the lookup the OAuth callback
   * will do before it creates an account.
   */
  findByProvider(provider: AuthProvider, providerUserId: string): User | undefined {
    const row = this.db
      .select()
      .from(users)
      .where(and(eq(users.authProvider, provider), eq(users.authProviderId, providerUserId)))
      .get();
    return row === undefined ? undefined : toUser(row);
  }

  /**
   * The user holding this nickname, or undefined. Compared on the folded form,
   * so a case or look-alike variant finds the same account.
   */
  findByNickname(nickname: string): User | undefined {
    const row = this.db
      .select()
      .from(users)
      .where(eq(users.nicknameFolded, foldName(nickname)))
      .get();
    return row === undefined ? undefined : toUser(row);
  }

  /** True when the nickname (folded) is already registered. */
  isNicknameTaken(nickname: string): boolean {
    return this.findByNickname(nickname) !== undefined;
  }

  /**
   * Checks a nickname with the rules this service stores under, without
   * creating anything — the login asks this before it sends a player to a
   * provider.
   */
  validateNickname(nickname: string): NameValidation {
    return validateProfileName(nickname, this.nameRules);
  }

  /**
   * Every folded nickname, for the lobby's name reservation
   * (`registered-names.ts` caches the result).
   */
  allFoldedNicknames(): string[] {
    return this.db
      .select({ nicknameFolded: users.nicknameFolded })
      .from(users)
      .all()
      .map((row) => row.nicknameFolded);
  }

  /** Records a successful login (`last_login_at`). */
  touchLogin(id: string): void {
    this.db.update(users).set({ lastLoginAt: this.now() }).where(eq(users.id, id)).run();
  }

  /** Deletes the user; sessions go with it (`on delete cascade`). */
  delete(id: string): void {
    this.db.delete(users).where(eq(users.id, id)).run();
  }
}

/** Narrows a row into the {@link User} interface (no extra columns). */
function toUser(row: typeof users.$inferSelect): User {
  return {
    id: row.id,
    nickname: row.nickname,
    nicknameFolded: row.nicknameFolded,
    authProvider: row.authProvider ?? null,
    authProviderId: row.authProviderId ?? null,
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt ?? null,
  };
}
