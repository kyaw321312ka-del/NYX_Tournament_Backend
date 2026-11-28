const test = require('node:test');
const assert = require('node:assert/strict');
const RequestPasswordReset = require('./RequestPasswordReset');
const VerifyPasswordResetOtp = require('./VerifyPasswordResetOtp');
const ResetPassword = require('./ResetPassword');

const email = 'player@example.com';

test('password reset requests return the same response for unknown or unverified emails', async () => {
  const calls = [];
  const useCase = new RequestPasswordReset({
    authRepository: {
      findUserByEmail: async (value) => {
        calls.push(value);
        return null;
      },
    },
    otpService: { create: () => assert.fail('No OTP should be created.') },
    emailOtpSender: { sendPasswordResetOtp: () => assert.fail('No email should be sent.') },
  });

  const result = await useCase.execute({ email });

  assert.equal(result.message, 'If an account exists for this email, password reset instructions have been sent.');
  assert.deepEqual(calls, [email]);
});

test('password reset requests persist only an OTP hash and email verified accounts', async () => {
  const now = Date.now();
  const calls = [];
  const useCase = new RequestPasswordReset({
    authRepository: {
      findUserByEmail: async () => ({ id: 8, emailVerifiedAt: new Date() }),
      savePasswordResetRequest: async (...args) => calls.push(['save', ...args]),
    },
    otpService: {
      create: (lifetime) => {
        assert.equal(lifetime, 5 * 60 * 1000);
        return {
          code: '123456',
          hash: 'otp-hash',
          expiresAt: new Date(now + lifetime),
        };
      },
    },
    emailOtpSender: {
      sendPasswordResetOtp: async (...args) => calls.push(['email', ...args]),
    },
  });

  const result = await useCase.execute({ email });

  assert.equal(result.message, 'If an account exists for this email, password reset instructions have been sent.');
  assert.deepEqual(calls[0], ['save', 8, {
    otpHash: 'otp-hash',
    otpExpiresAt: new Date(now + 5 * 60 * 1000),
  }]);
  assert.deepEqual(calls[1], ['email', email, '123456']);
});

test('verifies a valid OTP once and returns a short-lived reset token', async () => {
  const calls = [];
  const useCase = new VerifyPasswordResetOtp({
    authRepository: {
      findUserByEmail: async () => ({ id: 8 }),
      findPasswordResetRequest: async () => ({
        id: 11,
        otpHash: 'stored-otp-hash',
        otpExpiresAt: new Date(Date.now() + 60_000),
        attempts: 0,
      }),
      verifyPasswordResetOtp: async (...args) => {
        calls.push(args);
        return true;
      },
    },
    otpService: {
      verify: (code, hash) => code === '123456' && hash === 'stored-otp-hash',
      hash: (value) => `hashed:${value}`,
    },
  });

  const result = await useCase.execute({ email, otp: '123456' });

  assert.match(result.resetToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(result.expiresIn, 600);
  assert.equal(calls[0][0], 11);
  assert.equal(calls[0][1].otpHash, 'stored-otp-hash');
  assert.equal(calls[0][1].resetTokenHash, `hashed:${result.resetToken}`);
  assert.ok(calls[0][1].resetTokenExpiresAt > calls[0][1].now);
});

test('increments attempts and rejects an incorrect or expired reset OTP', async () => {
  const calls = [];
  const useCase = new VerifyPasswordResetOtp({
    authRepository: {
      findUserByEmail: async () => ({ id: 8 }),
      findPasswordResetRequest: async () => ({
        id: 11,
        otpHash: 'stored-otp-hash',
        otpExpiresAt: new Date(Date.now() + 60_000),
        attempts: 0,
      }),
      incrementPasswordResetAttempts: async (id) => calls.push(id),
    },
    otpService: { verify: () => false },
  });

  await assert.rejects(useCase.execute({ email, otp: '123456' }), {
    statusCode: 400,
    message: 'Invalid or expired password reset code.',
  });
  assert.deepEqual(calls, [11]);
});

test('hashes the new password and consumes the reset token', async () => {
  const calls = [];
  const useCase = new ResetPassword({
    passwordHasher: { hash: async (value) => `bcrypt:${value}` },
    otpService: { hash: (value) => `hashed:${value}` },
    authRepository: {
      completePasswordReset: async (...args) => {
        calls.push(args);
        return true;
      },
    },
  });

  const result = await useCase.execute({
    resetToken: 'a'.repeat(43),
    newPassword: 'new-secure-password',
  });

  assert.equal(result.message, 'Password has been reset. Please sign in with your new password.');
  assert.equal(calls[0][0], `hashed:${'a'.repeat(43)}`);
  assert.equal(calls[0][1], 'bcrypt:new-secure-password');
  assert.ok(calls[0][2] instanceof Date);
});

test('rejects a reset token that has expired or has already been consumed', async () => {
  const useCase = new ResetPassword({
    passwordHasher: { hash: async () => 'bcrypt-hash' },
    otpService: { hash: () => 'hashed-token' },
    authRepository: { completePasswordReset: async () => false },
  });

  await assert.rejects(
    useCase.execute({ resetToken: 'a'.repeat(43), newPassword: 'new-secure-password' }),
    { statusCode: 400, message: 'Invalid or expired password reset token.' },
  );
});
