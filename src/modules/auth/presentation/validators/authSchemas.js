const { z } = require('zod');

const passwordSchema = z.string()
  .min(8, 'Password must be at least 8 characters long.')
  .refine((password) => Buffer.byteLength(password, 'utf8') <= 72, {
    message: 'Password must be no longer than 72 bytes.',
  });

const emailSchema = z.string().trim().pipe(z.email().max(254, 'Email must be no longer than 254 characters.'))
  .transform((email) => email.trim().toLowerCase());
const genderSchema = z.preprocess(
  (value) => (typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[\s-]+/g, '_')
    : value),
  z.enum(['male', 'female'], {
    error: 'Choose a valid gender.',
  }),
);
const birthdaySchema = z.iso.date().refine(
  (birthday) => birthday <= new Date().toISOString().slice(0, 10),
  'Birthday cannot be in the future.',
);

const categoryIdsSchema = z.preprocess(
  (value) => (typeof value === 'string' ? [value] : value),
  z.array(z.coerce.number().int().positive())
    .min(1, 'Choose at least one player category.')
    .max(5, 'Choose no more than 5 player categories.'),
);

const register = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(150, 'Name must be no longer than 150 characters.'),
  gender: genderSchema,
  birthday: birthdaySchema,
  phno: z.string().trim().max(30, 'Phone number must be no longer than 30 characters.')
    .optional()
    .transform((phone) => phone || null),
  address: z.string().trim().max(500, 'Address must be no longer than 500 characters.')
    .optional()
    .transform((address) => address || null),
  clubName: z.string().trim().max(150, 'Club name must be no longer than 150 characters.')
    .optional()
    .transform((clubName) => clubName || null),
  email: emailSchema,
  password: passwordSchema,
  categoryIds: categoryIdsSchema,
});

const verifyEmail = z.object({
  email: emailSchema,
  otp: z.string().regex(/^\d{6}$/, 'Verification code must contain exactly 6 digits.'),
});

const login = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').refine(
    (password) => Buffer.byteLength(password, 'utf8') <= 72,
    { message: 'Password must be no longer than 72 bytes.' },
  ),
});

const forgotPassword = z.object({ email: emailSchema });
const verifyPasswordResetOtp = z.object({
  email: emailSchema,
  otp: z.string().regex(/^\d{6}$/, 'Verification code must contain exactly 6 digits.'),
});
const resetPassword = z.object({
  resetToken: z.string().min(43).max(128),
  newPassword: passwordSchema,
});

module.exports = {
  register,
  verifyEmail,
  login,
  forgotPassword,
  verifyPasswordResetOtp,
  resetPassword,
};