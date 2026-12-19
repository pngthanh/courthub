import { Role, UserStatus } from '../../generated/prisma/enums';
import { decideAccountChange } from './account-change';

const ACTOR = 'a0000000-0000-4000-8000-000000000001';
const OTHER_ADMIN = 'a0000000-0000-4000-8000-000000000002';
const TARGET = 'a0000000-0000-4000-8000-000000000003';

const activeAdmin = { id: TARGET, role: Role.ADMIN, status: UserStatus.ACTIVE };
const staff = { id: TARGET, role: Role.STAFF, status: UserStatus.ACTIVE };

describe('decideAccountChange (BR-31)', () => {
  it('applies a role change of a non-admin account', () => {
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: staff,
        change: { role: Role.ADMIN },
        activeAdminIds: [ACTOR],
      }),
    ).toBe('apply');
  });

  it('reports "unchanged" for the current role or status, so nothing is written', () => {
    for (const change of [{ role: Role.STAFF }, { status: UserStatus.ACTIVE }]) {
      expect(
        decideAccountChange({ actorId: ACTOR, target: staff, change, activeAdminIds: [ACTOR] }),
      ).toBe('unchanged');
    }
  });

  it.each([
    ['demoting', { role: Role.STAFF }],
    ['demoting to customer', { role: Role.CUSTOMER }],
    ['locking', { status: UserStatus.LOCKED }],
  ])('refuses %s the only other active Admin when no one else is left', (_label, change) => {
    // The actor is no longer in the locked list (demoted by a concurrent request): the target
    // is the last active Admin.
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: activeAdmin,
        change,
        activeAdminIds: [TARGET],
      }),
    ).toBe('last-admin');
  });

  it('checks the last Admin before the actor, as the design describes for mutual demotion', () => {
    // A demotes B and B demotes A at the same time: the second one sees only itself left.
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: activeAdmin,
        change: { role: Role.STAFF },
        activeAdminIds: [TARGET],
      }),
    ).toBe('last-admin');
  });

  it('allows demoting an Admin while another active Admin remains', () => {
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: activeAdmin,
        change: { role: Role.STAFF },
        activeAdminIds: [ACTOR, TARGET],
      }),
    ).toBe('apply');
  });

  it('refuses an actor who is no longer an active Admin', () => {
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: activeAdmin,
        change: { role: Role.STAFF },
        activeAdminIds: [OTHER_ADMIN, TARGET],
      }),
    ).toBe('actor-not-admin');
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: staff,
        change: { status: UserStatus.ACTIVE },
        activeAdminIds: [],
      }),
    ).toBe('actor-not-admin');
  });

  it('does not count a locked Admin, and unlocking one is an ordinary change', () => {
    const lockedAdmin = { id: TARGET, role: Role.ADMIN, status: UserStatus.LOCKED };
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: lockedAdmin,
        change: { status: UserStatus.ACTIVE },
        activeAdminIds: [ACTOR],
      }),
    ).toBe('apply');
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: lockedAdmin,
        change: { role: Role.STAFF },
        activeAdminIds: [ACTOR],
      }),
    ).toBe('apply');
  });

  it('does not treat promoting to Admin or unlocking as removing an Admin', () => {
    expect(
      decideAccountChange({
        actorId: ACTOR,
        target: { ...staff, status: UserStatus.LOCKED },
        change: { status: UserStatus.ACTIVE },
        activeAdminIds: [ACTOR],
      }),
    ).toBe('apply');
  });
});
