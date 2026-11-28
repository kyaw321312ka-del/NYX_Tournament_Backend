const AuthError = require('../../domain/errors/AuthError');
const User = require('../../domain/entities/User');

function createAuthController({
  registerUser,
  verifyEmailOtp,
  requestPasswordReset,
  verifyPasswordResetOtp,
  resetPassword,
  loginUser,
  authRepository,
  tokenRevocationRepository,
}) {
  return {
    async register(req, res, next) {
      try {
        const result = await registerUser.execute(req.validatedBody, req.files);
        return res.status(202).json({ success: true, data: result });
      } catch (error) {
        return next(error);
      }
    },

    async verifyEmail(req, res, next) {
      try {
        const result = await verifyEmailOtp.execute(req.validatedBody);
        return res.status(200).json({ success: true, data: result });
      } catch (error) {
        return next(error);
      }
    },

    async forgotPassword(req, res, next) {
      try {
        const result = await requestPasswordReset.execute(req.validatedBody);
        return res.status(202).json({ success: true, message: result.message });
      } catch (error) {
        return next(error);
      }
    },

    async verifyPasswordReset(req, res, next) {
      try {
        const result = await verifyPasswordResetOtp.execute(req.validatedBody);
        return res.status(200).json({ success: true, data: result });
      } catch (error) {
        return next(error);
      }
    },

    async resetPassword(req, res, next) {
      try {
        const result = await resetPassword.execute(req.validatedBody);
        return res.status(200).json({ success: true, message: result.message });
      } catch (error) {
        return next(error);
      }
    },

    async login(req, res, next) {
      try {
        const result = await loginUser.execute(req.validatedBody);
        return res.status(200).json({ success: true, data: result });
      } catch (error) {
        return next(error);
      }
    },

    async listCategories(req, res, next) {
      try {
        const categories = await authRepository.listPlayerCategories();
        return res.status(200).json({ success: true, data: categories });
      } catch (error) {
        return next(error);
      }
    },

    async me(req, res, next) {
      try {
        const userRecord = await authRepository.findUserById(req.auth.userId);
        if (!userRecord) {
          throw new AuthError(401, 'Invalid or expired access token.');
        }
        const user = User.fromRecord(userRecord);
        return res.status(200).json({
          success: true,
          data: { user: user.toAccountProfile() },
        });
      } catch (error) {
        return next(error);
      }
    },

    async logout(req, res, next) {
      try {
        await tokenRevocationRepository.revoke(
          req.auth.tokenId,
          new Date(req.auth.expiresAt * 1000),
        );
        return res.status(200).json({
          success: true,
          message: 'Logged out successfully.',
        });
      } catch (error) {
        return next(error);
      }
    },
  };
}

module.exports = createAuthController;