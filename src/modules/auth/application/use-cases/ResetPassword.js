const AuthError = require('../../domain/errors/AuthError');

class ResetPassword {
  constructor({ authRepository, passwordHasher, otpService }) {
    this.authRepository = authRepository;
    this.passwordHasher = passwordHasher;
    this.otpService = otpService;
  }

  async execute({ resetToken, newPassword }) {
    const passwordHash = await this.passwordHasher.hash(newPassword);
    const completed = await this.authRepository.completePasswordReset(
      this.otpService.hash(resetToken),
      passwordHash,
      new Date(),
    );
    if (!completed) {
      throw new AuthError(400, 'Invalid or expired password reset token.');
    }

    return { message: 'Password has been reset. Please sign in with your new password.' };
  }
}

module.exports = ResetPassword;
