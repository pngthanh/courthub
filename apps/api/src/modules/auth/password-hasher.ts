import { Injectable } from '@nestjs/common';
import { argon2id, hash, needsRehash, verify } from 'argon2';

/**
 * Argon2id parameters (NFR-03). They equal the defaults of the argon2 package, which the seed
 * (`pnpm db:seed`) also uses, so the demo accounts verify without a rehash: 64 MiB of memory,
 * 3 passes, 4 lanes. That is above the OWASP minimum (19 MiB, 2 passes) and takes roughly
 * 50–150 ms per hash on a laptop.
 *
 * Raising them later is safe: `needsRehash` detects old hashes and login upgrades them.
 */
export const PASSWORD_HASH_OPTIONS = {
  type: argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 4,
} as const;

/** Any fixed text: only used to spend the same time as a real check when an email is unknown. */
const TIMING_DUMMY_PASSWORD = 'timing-equaliser-for-unknown-accounts';

@Injectable()
export class PasswordHasher {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return hash(password, PASSWORD_HASH_OPTIONS);
  }

  /**
   * True when `password` matches `storedHash`. A malformed stored hash counts as "no match"
   * instead of crashing the login: the user can still reset it later, and no detail leaks.
   */
  async verify(storedHash: string, password: string): Promise<boolean> {
    try {
      return await verify(storedHash, password);
    } catch {
      return false;
    }
  }

  /**
   * Runs one full verification against a throw-away hash. Login calls it when no account has the
   * email, so both cases take about the same time and response times do not reveal which emails
   * are registered.
   */
  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash(TIMING_DUMMY_PASSWORD);
    await this.verify(await this.dummyHash, password);
  }

  /** True when the hash was made with other parameters and should be replaced at next login. */
  needsRehash(storedHash: string): boolean {
    try {
      return needsRehash(storedHash, PASSWORD_HASH_OPTIONS);
    } catch {
      return false;
    }
  }
}
