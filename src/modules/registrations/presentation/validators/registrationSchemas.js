const { z } = require('zod');

const createRegistrationSchema = z.object({
    tournamentCategoryId: z.coerce.number().int().positive(),
    members: z.array(z.coerce.number().int().positive()).optional().default([]),
});

const createPartnerInvitationSchema = z.object({
    tournamentCategoryId: z.coerce.number().int().positive(),
    partnerEmail: z.string().trim().pipe(z.email().max(254)).transform((email) => email.toLowerCase()),
});

const listMyRegistrationsSchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const listAdminRegistrationsSchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['all', 'pending', 'confirmed', 'rejected', 'cancelled', 'waitlisted']).default('all'),
});

const listPartnerInvitationsSchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['all', 'pending', 'accepted', 'declined', 'expired', 'cancelled']).default('all'),
});

const tournamentCategoryIdSchema = z.object({
    categoryId: z.coerce.number().int().positive(),
});

const invitationIdSchema = z.object({
    id: z.coerce.number().int().positive(),
});

const registrationIdSchema = z.object({
    id: z.coerce.number().int().positive(),
});

const registrationStatusParamsSchema = z.object({
    id: z.coerce.number().int().positive(),
});

const updateRegistrationStatusSchema = z.object({
    status: z.enum(['rejected', 'cancelled']),
    reason: z.string().trim().max(500).optional(),
}).strict();

module.exports = {
    createRegistrationSchema,
    createPartnerInvitationSchema,
    listMyRegistrationsSchema,
    listAdminRegistrationsSchema,
    listPartnerInvitationsSchema,
    tournamentCategoryIdSchema,
    invitationIdSchema,
    registrationIdSchema,
    registrationStatusParamsSchema,
    updateRegistrationStatusSchema,
};
