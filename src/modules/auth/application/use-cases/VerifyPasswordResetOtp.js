const { randomBytes } = require('node:crypto');
const AuthError = require('../../domain/errors/AuthError');

const RESET_TOKEN_LIFETIME_MS = 10 * 60 * 1000;
const INVALID_CODE_MESSAGE = 'Invalid or expired password reset code.';

class VerifyPasswordResetOtp {
  constructor({ authRepository, otpService }) {
    this.authRepository = authRepository;
    this.otpService = otpService;
  }

  async execute({ email, otp }) {
    const user = await this.authRepository.findUserByEmail(email);
    const request = user
      ? await this.authRepository.findPasswordResetRequest(user.id)
      : null;
    const now = new Date();
    if (
      !request
      || !request.otpHash
      || request.attempts >= 5
      || !request.otpExpiresAt
      || request.otpExpiresAt <= now
      || !this.otpService.verify(otp, request.otpHash)
    ) {
      if (request?.otpHash && request.attempts < 5) {
        await this.authRepository.incrementPasswordResetAttempts(request.id);
      }
      throw new AuthError(400, INVALID_CODE_MESSAGE);
    }

    const resetToken = randomBytes(32).toString('base64url');
    const resetTokenExpiresAt = new Date(now.getTime() + RESET_TOKEN_LIFETIME_MS);
    const verified = await this.authRepository.verifyPasswordResetOtp(request.id, {
      otpHash: request.otpHash,
      resetTokenHash: this.otpService.hash(resetToken),
      resetTokenExpiresAt,
      now,
    });
    if (!verified) {
      throw new AuthError(400, INVALID_CODE_MESSAGE);
    }

    return {
      resetToken,
      expiresIn: RESET_TOKEN_LIFETIME_MS / 1000,
    };
  }
}

module.exports = VerifyPasswordResetOtp;
