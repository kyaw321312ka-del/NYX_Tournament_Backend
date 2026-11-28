const PendingRegistration = require('../../domain/entities/PendingRegistration');
const AuthRepository = require('../../domain/repositories/AuthRepository');
const AuthError = require('../../domain/errors/AuthError');

class PrismaAuthRepository extends AuthRepository {
  constructor(prisma) {
    super();
    this.prisma = prisma;
  }

  async findUserByEmail(email) {
    return this.prisma.user.findUnique({
      where: { email },
      include: { role: true, profile: true },
    });
  }

  async findPendingEmailChangeByEmail(email) {
    return this.prisma.pendingEmailChange.findFirst({
      where: { newEmail: email, otpExpiresAt: { gt: new Date() } },
      select: { id: true },
    });
  }

  async findUserById(id) {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        phno: true,
        email: true,
        emailVerifiedAt: true,
        createdAt: true,
        updatedAt: true,
        role: { select: { name: true } },
        profile: true,
        identityDocuments: {
          select: {
            frontImageUrl: true,
            backImageUrl: true,
            verificationStatus: true,
          },
        },
        categories: {
          select: {
            category: {
              select: {
                id: true,
                categoryCode: true,
                name: true,
                pairingType: true,
              },
            },
          },
        },
      },
    });
  }

  async findCategoriesByIds(ids) {
    return this.prisma.category.findMany({
      where: { id: { in: ids } },
      select: { id: true, categoryCode: true, name: true, pairingType: true },
      orderBy: { id: 'asc' },
    });
  }

  async listPlayerCategories() {
    return this.prisma.category.findMany({
      select: { id: true, categoryCode: true, name: true, pairingType: true },
      orderBy: { id: 'asc' },
    });
  }

  async savePendingRegistration(data) {
    const record = await this.prisma.pendingRegistration.upsert({
      where: { email: data.email },
      create: data,
      update: {
        ...data,
        attempts: 0,
      },
    });
    return PendingRegistration.fromRecord(record);
  }

  async findPendingRegistration(email) {
    const record = await this.prisma.pendingRegistration.findUnique({
      where: { email },
    });
    return PendingRegistration.fromRecord(record);
  }

  async incrementPendingAttempts(id) {
    return this.prisma.pendingRegistration.updateMany({
      where: { id, attempts: { lt: 5 } },
      data: { attempts: { increment: 1 } },
    });
  }

  async deletePendingRegistration(id) {
    return this.prisma.pendingRegistration.deleteMany({ where: { id } });
  }

  async completePendingRegistration(pending) {
    return this.prisma.$transaction(async (transaction) => {
      const role = await transaction.role.upsert({
        where: { name: 'user' },
        create: { name: 'user' },
        update: {},
      });
      const user = await transaction.user.create({
        data: {
          roleId: role.id,
          name: pending.name,
          phno: pending.phno,
          email: pending.email,
          passwordHash: pending.passwordHash,
          emailVerifiedAt: new Date(),
          profile: {
            create: {
              gender: pending.gender,
              birthday: pending.birthday,
              profileImageUrl: pending.profileImageUrl,
              address: pending.address,
              clubName: pending.clubName,
            },
          },
          identityDocuments: {
            create: {
              frontImageUrl: pending.frontIdImg,
              backImageUrl: pending.backIdImg,
            },
          },
          categories: {
            create: (pending.categoryIds ?? []).map((categoryId) => ({
              category: { connect: { id: categoryId } },
            })),
          },
        },
        include: { role: true, profile: true },
      });
      const deleted = await transaction.pendingRegistration.deleteMany({
        where: { id: pending.id, attempts: { lt: 5 } },
      });

      if (deleted.count !== 1) {
        throw new AuthError(409, 'This registration can no longer be verified. Register again to request a new code.');
      }

      return user;
    });
  }

  async savePasswordResetRequest(userId, data) {
    return this.prisma.passwordResetRequest.upsert({
      where: { userId },
      create: {
        userId,
        otpHash: data.otpHash,
        otpExpiresAt: data.otpExpiresAt,
      },
      update: {
        otpHash: data.otpHash,
        otpExpiresAt: data.otpExpiresAt,
        attempts: 0,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      },
    });
  }

  async findPasswordResetRequest(userId) {
    return this.prisma.passwordResetRequest.findUnique({ where: { userId } });
  }

  async incrementPasswordResetAttempts(id) {
    return this.prisma.passwordResetRequest.updateMany({
      where: { id, attempts: { lt: 5 }, otpHash: { not: null } },
      data: { attempts: { increment: 1 } },
    });
  }

  async verifyPasswordResetOtp(id, data) {
    const result = await this.prisma.passwordResetRequest.updateMany({
      where: {
        id,
        otpHash: data.otpHash,
        attempts: { lt: 5 },
        otpExpiresAt: { gt: data.now },
      },
      data: {
        otpHash: null,
        otpExpiresAt: null,
        resetTokenHash: data.resetTokenHash,
        resetTokenExpiresAt: data.resetTokenExpiresAt,
      },
    });
    return result.count === 1;
  }

  async completePasswordReset(resetTokenHash, passwordHash, now) {
    return this.prisma.$transaction(async (transaction) => {
      const request = await transaction.passwordResetRequest.findFirst({
        where: {
          resetTokenHash,
          resetTokenExpiresAt: { gt: now },
        },
        select: { userId: true },
      });
      if (!request) return false;

      const claimed = await transaction.passwordResetRequest.updateMany({
        where: {
          userId: request.userId,
          resetTokenHash,
          resetTokenExpiresAt: { gt: now },
        },
        data: {
          resetTokenHash: null,
          resetTokenExpiresAt: null,
        },
      });
      if (claimed.count !== 1) return false;

      await transaction.user.update({
        where: { id: request.userId },
        data: {
          passwordHash,
          authVersion: { increment: 1 },
        },
      });
      await transaction.passwordResetRequest.delete({ where: { userId: request.userId } });
      return true;
    });
  }
}

module.exports = PrismaAuthRepository;