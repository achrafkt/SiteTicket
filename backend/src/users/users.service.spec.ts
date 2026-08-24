import { PrismaClient, RoleCode } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UsersService } from './users.service';

// bcrypt's real hashing/comparison is slow and non-deterministic to assert
// against; the service only needs to see that these functions were called
// with the right arguments and to receive a controllable return value.
jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const bcrypt = require('bcrypt') as { compare: jest.Mock; hash: jest.Mock };

describe('UsersService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let storage: jest.Mocked<StorageService>;
  let service: UsersService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = mockDeep<PrismaClient>();
    storage = {
      save: jest.fn(),
      remove: jest.fn(),
    } as unknown as jest.Mocked<StorageService>;

    service = new UsersService(prisma as unknown as PrismaService, storage);
  });

  describe('findAll()', () => {
    it('lists users ordered by creation date', async () => {
      prisma.user.findMany.mockResolvedValue([{ id: 'u1' }] as never);

      const result = await service.findAll();

      expect(result).toEqual([{ id: 'u1' }]);
      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ created_at: 'desc' }] }),
      );
    });
  });

  describe('findAssignable()', () => {
    it('excludes inactive users and the observateur role', async () => {
      prisma.user.findMany.mockResolvedValue([] as never);

      await service.findAssignable();

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            is_active: true,
            role: { code: { not: RoleCode.observateur } },
          },
        }),
      );
    });
  });

  describe('findOne()', () => {
    it('throws NotFound when the user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.findOne('missing')).rejects.toThrow(
        'Utilisateur introuvable.',
      );
    });

    it('returns the user when found', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'u1' } as never);

      await expect(service.findOne('u1')).resolves.toEqual({ id: 'u1' });
    });
  });

  describe('updateProfile()', () => {
    it('throws BadRequest when the new email is already used by another user', async () => {
      prisma.user.findFirst.mockResolvedValue({ id: 'other-user' } as never);

      await expect(
        service.updateProfile('u1', { email: 'taken@example.com' }),
      ).rejects.toThrow('Cette adresse e-mail est déjà utilisée.');
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('skips the email uniqueness check when email is not being changed', async () => {
      prisma.user.update.mockResolvedValue({ id: 'u1' } as never);

      await service.updateProfile('u1', { firstName: 'Jean' });

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalled();
    });

    it('updates the profile fields when the email is free', async () => {
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.user.update.mockResolvedValue({
        id: 'u1',
        email: 'new@example.com',
      } as never);

      const result = await service.updateProfile('u1', {
        email: 'new@example.com',
        firstName: 'Jean',
        lastName: 'Dupont',
        emailNotificationsEnabled: false,
      });

      expect(result).toEqual({ id: 'u1', email: 'new@example.com' });
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'u1' },
          data: expect.objectContaining({
            first_name: 'Jean',
            last_name: 'Dupont',
            email: 'new@example.com',
            email_notifications_enabled: false,
          }),
        }),
      );
    });
  });

  describe('changePassword()', () => {
    it('throws NotFound when the user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.changePassword('missing', {
          currentPassword: 'old',
          newPassword: 'new',
        }),
      ).rejects.toThrow('Utilisateur introuvable.');
    });

    it('throws BadRequest when the current password is incorrect', async () => {
      prisma.user.findUnique.mockResolvedValue({
        password_hash: 'hashed',
      } as never);
      bcrypt.compare.mockResolvedValue(false);

      await expect(
        service.changePassword('u1', {
          currentPassword: 'wrong',
          newPassword: 'new',
        }),
      ).rejects.toThrow('Le mot de passe actuel est incorrect.');
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('hashes and stores the new password when the current one is valid', async () => {
      prisma.user.findUnique.mockResolvedValue({
        password_hash: 'hashed',
      } as never);
      bcrypt.compare.mockResolvedValue(true);
      bcrypt.hash.mockResolvedValue('new-hashed');
      prisma.user.update.mockResolvedValue({} as never);

      const result = await service.changePassword('u1', {
        currentPassword: 'old',
        newPassword: 'new-password',
      });

      expect(result).toEqual({ success: true });
      expect(bcrypt.hash).toHaveBeenCalledWith('new-password', 10);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { password_hash: 'new-hashed' },
      });
    });
  });

  describe('updateAvatar()', () => {
    it('throws NotFound when the user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.updateAvatar('missing', {
          buffer: Buffer.from('x'),
          mimetype: 'image/png',
          originalname: 'a.png',
        } as Express.Multer.File),
      ).rejects.toThrow('Utilisateur introuvable.');
    });

    it('saves the new avatar and removes the previous file when one existed', async () => {
      prisma.user.findUnique.mockResolvedValue({
        avatar_url: 'https://storage/old.png',
      } as never);
      storage.save.mockResolvedValue('https://storage/new.png');
      prisma.user.update.mockResolvedValue({
        id: 'u1',
        avatar_url: 'https://storage/new.png',
      } as never);

      const file = {
        buffer: Buffer.from('x'),
        mimetype: 'image/png',
        originalname: 'photo.png',
      } as Express.Multer.File;

      const result = await service.updateAvatar('u1', file);

      expect(storage.save).toHaveBeenCalledWith(
        file.buffer,
        file.mimetype,
        file.originalname,
        'avatars',
      );
      expect(storage.remove).toHaveBeenCalledWith('https://storage/old.png');
      expect(result).toEqual({ id: 'u1', avatar_url: 'https://storage/new.png' });
    });

    it('does not attempt to remove a file when there was no previous avatar', async () => {
      prisma.user.findUnique.mockResolvedValue({ avatar_url: null } as never);
      storage.save.mockResolvedValue('https://storage/new.png');
      prisma.user.update.mockResolvedValue({ id: 'u1' } as never);

      await service.updateAvatar('u1', {
        buffer: Buffer.from('x'),
        mimetype: 'image/png',
        originalname: 'photo.png',
      } as Express.Multer.File);

      expect(storage.remove).not.toHaveBeenCalled();
    });
  });

  describe('removeAvatar()', () => {
    it('throws NotFound when the user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.removeAvatar('missing')).rejects.toThrow(
        'Utilisateur introuvable.',
      );
    });

    it('clears the avatar and removes the previous file when one existed', async () => {
      prisma.user.findUnique.mockResolvedValue({
        avatar_url: 'https://storage/old.png',
      } as never);
      prisma.user.update.mockResolvedValue({ id: 'u1', avatar_url: null } as never);

      const result = await service.removeAvatar('u1');

      expect(result).toEqual({ id: 'u1', avatar_url: null });
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { avatar_url: null } }),
      );
      expect(storage.remove).toHaveBeenCalledWith('https://storage/old.png');
    });

    it('does not attempt to remove a file when there was no previous avatar', async () => {
      prisma.user.findUnique.mockResolvedValue({ avatar_url: null } as never);
      prisma.user.update.mockResolvedValue({ id: 'u1' } as never);

      await service.removeAvatar('u1');

      expect(storage.remove).not.toHaveBeenCalled();
    });
  });

  describe('create()', () => {
    function baseDto() {
      return {
        roleId: 'role-1',
        firstName: 'Jean',
        lastName: 'Dupont',
        email: 'jean@example.com',
        phone: '0600000000',
        password: 'secret',
      };
    }

    it('throws BadRequest when the role does not exist', async () => {
      prisma.role.findUnique.mockResolvedValue(null);

      await expect(service.create(baseDto())).rejects.toThrow(
        'Le rôle sélectionné est introuvable.',
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('throws BadRequest when the email is already used', async () => {
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-1',
        code: RoleCode.chef_chantier,
      } as never);
      prisma.user.findUnique.mockResolvedValue({ id: 'existing' } as never);

      await expect(service.create(baseDto())).rejects.toThrow(
        'Cette adresse e-mail est déjà utilisée.',
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('creates the user with a hashed password, defaulting isActive to true', async () => {
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-1',
        code: RoleCode.chef_chantier,
      } as never);
      prisma.user.findUnique.mockResolvedValue(null);
      bcrypt.hash.mockResolvedValue('hashed-secret');
      prisma.user.create.mockResolvedValue({ id: 'new-user' } as never);

      const result = await service.create(baseDto());

      expect(result).toEqual({ id: 'new-user' });
      expect(bcrypt.hash).toHaveBeenCalledWith('secret', 10);
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            role_id: 'role-1',
            password_hash: 'hashed-secret',
            is_active: true,
          }),
        }),
      );
    });

    it('honors an explicit isActive: false', async () => {
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-1',
        code: RoleCode.chef_chantier,
      } as never);
      prisma.user.findUnique.mockResolvedValue(null);
      bcrypt.hash.mockResolvedValue('hashed-secret');
      prisma.user.create.mockResolvedValue({ id: 'new-user' } as never);

      await service.create({ ...baseDto(), isActive: false });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ is_active: false }),
        }),
      );
    });
  });

  describe('update()', () => {
    function activeAdmin(overrides: Record<string, unknown> = {}) {
      return {
        id: 'target-1',
        is_active: true,
        role: { code: RoleCode.admin },
        ...overrides,
      };
    }

    it('throws NotFound when the target user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.update('missing', {}, 'actor-1'),
      ).rejects.toThrow('Utilisateur introuvable.');
    });

    it('throws BadRequest when the new role does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      prisma.role.findUnique.mockResolvedValue(null);

      await expect(
        service.update('target-1', { roleId: 'bad-role' }, 'actor-1'),
      ).rejects.toThrow('Le rôle sélectionné est introuvable.');
    });

    it('throws Forbidden when an admin tries to demote themself', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-2',
        code: RoleCode.chef_chantier,
      } as never);

      await expect(
        service.update('target-1', { roleId: 'role-2' }, 'target-1'),
      ).rejects.toThrow(
        'Vous ne pouvez pas modifier votre propre rôle administrateur ni désactiver votre propre compte.',
      );
    });

    it('throws Forbidden when an admin tries to deactivate themself', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);

      await expect(
        service.update('target-1', { isActive: false }, 'target-1'),
      ).rejects.toThrow(
        'Vous ne pouvez pas modifier votre propre rôle administrateur ni désactiver votre propre compte.',
      );
    });

    it('throws Forbidden when demoting the last active admin (someone else acting)', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-2',
        code: RoleCode.chef_chantier,
      } as never);
      prisma.user.count.mockResolvedValue(0);

      await expect(
        service.update('target-1', { roleId: 'role-2' }, 'actor-1'),
      ).rejects.toThrow(
        'Impossible de rétrograder ou désactiver le dernier administrateur actif du système.',
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('throws Forbidden when deactivating the last active admin', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);
      prisma.user.count.mockResolvedValue(0);

      await expect(
        service.update('target-1', { isActive: false }, 'actor-1'),
      ).rejects.toThrow(
        'Impossible de rétrograder ou désactiver le dernier administrateur actif du système.',
      );
    });

    it('allows demoting an admin when another active admin remains', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-2',
        code: RoleCode.chef_chantier,
      } as never);
      prisma.user.count.mockResolvedValue(1);
      prisma.user.update.mockResolvedValue({ id: 'target-1' } as never);

      await expect(
        service.update('target-1', { roleId: 'role-2' }, 'actor-1'),
      ).resolves.toEqual({ id: 'target-1' });
    });

    it('does not run the last-admin check for a non-admin target', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      prisma.user.update.mockResolvedValue({ id: 'target-1' } as never);

      await service.update('target-1', { isActive: false }, 'actor-1');

      expect(prisma.user.count).not.toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalled();
    });

    it('throws BadRequest when the new email is already used by another user', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      prisma.user.findFirst.mockResolvedValue({ id: 'other' } as never);

      await expect(
        service.update('target-1', { email: 'taken@example.com' }, 'actor-1'),
      ).rejects.toThrow('Cette adresse e-mail est déjà utilisée.');
    });

    it('never touches the password hash', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      prisma.user.update.mockResolvedValue({ id: 'target-1' } as never);

      await service.update('target-1', { firstName: 'Nouveau' }, 'actor-1');

      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ password_hash: expect.anything() }),
        }),
      );
    });
  });

  describe('resetPassword()', () => {
    it('throws NotFound when the target user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.resetPassword('missing', { password: 'new-pass' }),
      ).rejects.toThrow('Utilisateur introuvable.');
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('hashes and stores the new password', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'target-1',
        is_active: true,
        role: { code: RoleCode.chef_chantier },
      } as never);
      bcrypt.hash.mockResolvedValue('hashed-new');
      prisma.user.update.mockResolvedValue({ id: 'target-1' } as never);

      const result = await service.resetPassword('target-1', {
        password: 'new-pass',
      });

      expect(result).toEqual({ success: true });
      expect(bcrypt.hash).toHaveBeenCalledWith('new-pass', 10);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'target-1' },
        data: { password_hash: 'hashed-new' },
      });
    });
  });

  describe('remove()', () => {
    function activeAdmin(overrides: Record<string, unknown> = {}) {
      return {
        id: 'target-1',
        is_active: true,
        role: { code: RoleCode.admin },
        ...overrides,
      };
    }

    it('throws NotFound when the target user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.remove('missing', 'actor-1')).rejects.toThrow(
        'Utilisateur introuvable.',
      );
    });

    it('throws Forbidden when a user tries to delete themself', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);

      await expect(service.remove('target-1', 'target-1')).rejects.toThrow(
        'Vous ne pouvez pas supprimer votre propre compte.',
      );
    });

    it('throws Forbidden when deleting the last active admin', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);
      prisma.user.count.mockResolvedValue(0);

      await expect(service.remove('target-1', 'actor-1')).rejects.toThrow(
        'Impossible de supprimer le dernier administrateur actif du système.',
      );
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('deletes a non-last admin when another active admin remains', async () => {
      prisma.user.findUnique.mockResolvedValue(activeAdmin() as never);
      prisma.user.count.mockResolvedValue(1);
      prisma.user.delete.mockResolvedValue({} as never);

      await expect(service.remove('target-1', 'actor-1')).resolves.toEqual({
        success: true,
      });
    });

    it('does not run the last-admin check for a non-admin target', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      prisma.user.delete.mockResolvedValue({} as never);

      await service.remove('target-1', 'actor-1');

      expect(prisma.user.count).not.toHaveBeenCalled();
    });

    it('maps a foreign-key constraint violation (P2003) to a 400', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      const { Prisma } = require('@prisma/client') as typeof import('@prisma/client');
      prisma.user.delete.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', {
          code: 'P2003',
          clientVersion: 'test',
        }),
      );

      await expect(service.remove('target-1', 'actor-1')).rejects.toThrow(
        'Impossible de supprimer cet utilisateur',
      );
    });

    it('rethrows an unrelated error from the delete call', async () => {
      prisma.user.findUnique.mockResolvedValue(
        activeAdmin({ role: { code: RoleCode.chef_chantier } }) as never,
      );
      prisma.user.delete.mockRejectedValue(new Error('connection lost'));

      await expect(service.remove('target-1', 'actor-1')).rejects.toThrow(
        'connection lost',
      );
    });
  });
});
