import { UnauthorizedException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

// bcrypt's real hashing/comparison is slow and non-deterministic to assert
// against, so it's mocked (same pattern as users.service.spec.ts).
jest.mock('bcrypt', () => ({
  compare: jest.fn(),
}));
const bcrypt = require('bcrypt') as { compare: jest.Mock };

describe('AuthService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let jwtService: { signAsync: jest.Mock };
  let service: AuthService;

  const dbUser = {
    id: 'user-1',
    email: 'user@example.com',
    password_hash: 'hashed',
    is_active: true,
    role: { id: 'role-1', code: 'chef_chantier' },
  };

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    jwtService = { signAsync: jest.fn() };
    service = new AuthService(prisma as unknown as PrismaService, jwtService as never);
    bcrypt.compare.mockReset();
  });

  it('throws Unauthorized when no user matches the email', async () => {
    prisma.user.findUnique.mockResolvedValue(null as never);

    await expect(service.login('missing@example.com', 'pw')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  it('throws Unauthorized when the account is inactive', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...dbUser, is_active: false } as never);

    await expect(service.login(dbUser.email, 'pw')).rejects.toThrow(UnauthorizedException);
  });

  it('throws Unauthorized when the password does not match', async () => {
    prisma.user.findUnique.mockResolvedValue(dbUser as never);
    bcrypt.compare.mockResolvedValue(false);

    await expect(service.login(dbUser.email, 'wrong')).rejects.toThrow(UnauthorizedException);
    expect(bcrypt.compare).toHaveBeenCalledWith('wrong', dbUser.password_hash);
  });

  it('returns an access token and the updated user on success', async () => {
    prisma.user.findUnique.mockResolvedValue(dbUser as never);
    bcrypt.compare.mockResolvedValue(true);
    prisma.user.update.mockResolvedValue({ id: 'user-1', email: dbUser.email } as never);
    jwtService.signAsync.mockResolvedValue('signed-token');

    const result = await service.login(dbUser.email, 'correct');

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: dbUser.id },
        data: expect.objectContaining({ last_login_at: expect.any(Date) }),
      }),
    );
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: dbUser.id,
      email: dbUser.email,
      role: dbUser.role.code,
    });
    expect(result).toEqual({
      accessToken: 'signed-token',
      user: { id: 'user-1', email: dbUser.email },
    });
  });
});
