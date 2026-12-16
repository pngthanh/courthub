import { argon2id, hash } from 'argon2';
import { PasswordHasher } from './password-hasher';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('hashes with Argon2id, 64 MiB, 3 passes, 4 lanes and a random salt', async () => {
    const first = await hasher.hash('CauLong2027');
    const second = await hasher.hash('CauLong2027');
    expect(first).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain('CauLong2027');
  });

  it('verifies the right password only', async () => {
    const stored = await hasher.hash('CauLong2027');
    await expect(hasher.verify(stored, 'CauLong2027')).resolves.toBe(true);
    await expect(hasher.verify(stored, 'caulong2027')).resolves.toBe(false);
  });

  it('treats a malformed stored hash as "no match" instead of throwing', async () => {
    await expect(hasher.verify('not-a-hash', 'CauLong2027')).resolves.toBe(false);
    expect(hasher.needsRehash('not-a-hash')).toBe(false);
  });

  it('accepts hashes made with the defaults of the seed and asks no rehash for them', async () => {
    const seedHash = await hash('Demo-1234-abcdef', { type: argon2id });
    await expect(hasher.verify(seedHash, 'Demo-1234-abcdef')).resolves.toBe(true);
    expect(hasher.needsRehash(seedHash)).toBe(false);
  });

  it('asks a rehash for hashes made with other parameters', async () => {
    const weak = await hash('Old-params-1', {
      type: argon2id,
      timeCost: 2,
      memoryCost: 19_456,
      parallelism: 1,
    });
    expect(hasher.needsRehash(weak)).toBe(true);
  });

  it('runs a full verification for unknown accounts', async () => {
    await expect(hasher.verifyDummy('anything')).resolves.toBeUndefined();
  });
});
