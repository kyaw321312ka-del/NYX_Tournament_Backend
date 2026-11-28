const OTP_LIFETIME_MS = 5 * 60 * 1000;
const RESPONSE_MESSAGE = 'If an account exists for this email, password reset instructions have been sent.';

class RequestPasswordReset {
  constructor({ authRepository, otpService, emailOtpSender }) {
    this.authRepository = authRepository;
    this.otpService = otpService;
    this.emailOtpSender = emailOtpSender;
  }

  async execute({ email }) {
    const user = await this.authRepository.findUserByEmail(email);
    if (!user || !user.emailVerifiedAt) {
      return { message: RESPONSE_MESSAGE };
    }

    const otp = this.otpService.create(OTP_LIFETIME_MS);
    await this.authRepository.savePasswordResetRequest(user.id, {
      otpHash: otp.hash,
      otpExpiresAt: otp.expiresAt,
    });
    await this.emailOtpSender.sendPasswordResetOtp(email, otp.code);

    return { message: RESPONSE_MESSAGE };
  }
}

module.exports = RequestPasswordReset;
