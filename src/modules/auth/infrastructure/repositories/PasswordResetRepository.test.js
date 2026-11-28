const test = require('node:test');
const assert = require('node:assert/strict');
const PrismaAuthRepository = require('./PrismaAuthRepository');

test('saves reset challenges as hashed, single-use OTP requests', async () => {
  let args;
  const repository = new PrismaAuthRepository({
    passwordResetRequest: {
      upsert: async (value) => {
        args = value;
        return value;
      },
    },
  });

  await repository.savePasswordResetRequest(8, {
    otpHash: 'a'.repeat(64),
    otpExpiresAt: new Date('2026-11-28T15:00:00Z'),
  });

  assert.deepEqual(args.where, { userId: 8 });
  assert.deepEqual(args.create, {
    userId: 8,
    otpHash: 'a'.repeat(64),
    otpExpiresAt: new Date('2026-11-28T15:00:00Z'),
  });
  assert.deepEqual(args.update, {
    otpHash: 'a'.repeat(64),
    otpExpiresAt: new Date('2026-11-28T15:00:00Z'),
    attempts: 0,
    resetTokenHash: null,
    resetTokenExpiresAt: null,
  });
});

test('consumes a verified reset token while updating the password and auth version atomically', async () => {
  const calls = [];
  const repository = new PrismaAuthRepository({
    $transaction: async (callback) => callback({
      passwordResetRequest: {
        findFirst: async (args) => {
          calls.push(['find', args]);
          return { userId: 8 };
        },
        updateMany: async (args) => {
          calls.push(['claim', args]);
          return { count: 1 };
        },
        delete: async (args) => calls.push(['delete', args]),
      },
      user: {
        update: async (args) => calls.push(['updateUser', args]),
      },
    }),
  });

  const now = new Date();
  const completed = await repository.completePasswordReset('token-hash', 'password-hash', now);

  assert.equal(completed, true);
  assert.deepEqual(calls[0][1].where, {
    resetTokenHash: 'token-hash',
    resetTokenExpiresAt: { gt: now },
  });
  assert.deepEqual(calls[1][1].data, {
    resetTokenHash: null,
    resetTokenExpiresAt: null,
  });
  assert.deepEqual(calls[2][1], {
    where: { id: 8 },
    data: { passwordHash: 'password-hash', authVersion: { increment: 1 } },
  });
  assert.deepEqual(calls[3][1], { where: { userId: 8 } });
});

test('does not update a password when the reset token cannot be claimed', async () => {
  let passwordUpdated = false;
  const repository = new PrismaAuthRepository({
    $transaction: async (callback) => callback({
      passwordResetRequest: {
        findFirst: async () => ({ userId: 8 }),
        updateMany: async () => ({ count: 0 }),
      },
      user: {
        update: async () => { passwordUpdated = true; },
      },
    }),
  });

  assert.equal(await repository.completePasswordReset('spent-token', 'password-hash', new Date()), false);
  assert.equal(passwordUpdated, false);
});
