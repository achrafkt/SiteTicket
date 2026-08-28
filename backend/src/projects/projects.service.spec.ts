import { PrismaClient, RoleCode } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ProjectHubAccessService,
  ProjectHubActor,
} from '../project-hub/project-hub-access.service';
import { ProjectsService } from './projects.service';

describe('ProjectsService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let notifications: jest.Mocked<NotificationsService>;
  let access: jest.Mocked<ProjectHubAccessService>;
  let service: ProjectsService;

  const actor: ProjectHubActor = { id: 'actor-1', role: RoleCode.chef_chantier };

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    notifications = {
      notifyProjectMembership: jest.fn(),
    } as unknown as jest.Mocked<NotificationsService>;
    access = {
      assertCanView: jest.fn(),
      visibleProjectIdsFilter: jest.fn(),
    } as unknown as jest.Mocked<ProjectHubAccessService>;

    service = new ProjectsService(
      prisma as unknown as PrismaService,
      notifications,
      access,
    );
  });

  describe('findAll()', () => {
    it('scopes projects to the visibility filter for the actor', async () => {
      const filter = { members: { some: { user_id: actor.id } } };
      access.visibleProjectIdsFilter.mockResolvedValue(filter as never);
      prisma.project.findMany.mockResolvedValue([{ id: 'p1' }] as never);

      const result = await service.findAll(actor);

      expect(result).toEqual([{ id: 'p1' }]);
      expect(prisma.project.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: filter }),
      );
    });

    it('does not filter when the actor has broad visibility', async () => {
      access.visibleProjectIdsFilter.mockResolvedValue(undefined);
      prisma.project.findMany.mockResolvedValue([] as never);

      await service.findAll(actor);

      const call = prisma.project.findMany.mock.calls[0][0] as {
        where?: unknown;
      };
      expect(call.where).toBeUndefined();
    });
  });

  describe('search()', () => {
    it('scopes the search to the visibility filter and matches name/code/client', async () => {
      const filter = { members: { some: { user_id: actor.id } } };
      access.visibleProjectIdsFilter.mockResolvedValue(filter as never);
      prisma.project.findMany.mockResolvedValue([{ id: 'p1' }] as never);

      const result = await service.search('tour nord', actor);

      expect(result).toEqual([{ id: 'p1' }]);
      expect(prisma.project.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ...filter,
            OR: [
              { name: { contains: 'tour nord', mode: 'insensitive' } },
              { code: { contains: 'tour nord', mode: 'insensitive' } },
              { client_name: { contains: 'tour nord', mode: 'insensitive' } },
            ],
          }),
          take: 5,
        }),
      );
    });

    it('does not filter by visibility when the actor has broad access', async () => {
      access.visibleProjectIdsFilter.mockResolvedValue(undefined);
      prisma.project.findMany.mockResolvedValue([] as never);

      await service.search('tour', actor, 3);

      expect(prisma.project.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 3 }),
      );
    });
  });

  describe('findOne()', () => {
    it('checks chantier access before looking up the project', async () => {
      access.assertCanView.mockRejectedValue(new Error('forbidden'));

      await expect(service.findOne('p1', actor)).rejects.toThrow('forbidden');

      expect(prisma.project.findUnique).not.toHaveBeenCalled();
    });

    it('throws NotFound when the project does not exist', async () => {
      access.assertCanView.mockResolvedValue(undefined);
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(service.findOne('missing', actor)).rejects.toThrow(
        'Projet introuvable.',
      );
    });

    it('returns the project when found and accessible', async () => {
      access.assertCanView.mockResolvedValue(undefined);
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);

      await expect(service.findOne('p1', actor)).resolves.toEqual({ id: 'p1' });
    });
  });

  describe('create()', () => {
    function baseDto() {
      return {
        name: 'Chantier A',
        code: 'CA-01',
        address: '1 rue du Chantier',
        clientName: 'Client A',
        status: 'active',
      };
    }

    it('throws BadRequest when the project code is already used', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'existing' } as never);

      await expect(service.create(baseDto() as never)).rejects.toThrow(
        'Ce code projet est déjà utilisé.',
      );
      expect(prisma.project.create).not.toHaveBeenCalled();
    });

    it('creates the project, converting date strings and leaving unset dates undefined', async () => {
      prisma.project.findUnique.mockResolvedValue(null);
      prisma.project.create.mockResolvedValue({ id: 'p1' } as never);

      const result = await service.create({
        ...baseDto(),
        startDate: '2026-01-01',
      } as never);

      expect(result).toEqual({ id: 'p1' });
      const call = prisma.project.create.mock.calls[0][0] as {
        data: {
          start_date?: Date;
          end_date_planned?: Date;
          end_date_actual?: Date;
        };
      };
      expect(call.data.start_date).toEqual(new Date('2026-01-01'));
      expect(call.data.end_date_planned).toBeUndefined();
      expect(call.data.end_date_actual).toBeUndefined();
    });
  });

  describe('update()', () => {
    it('throws NotFound when the project does not exist', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(
        service.update('missing', { name: 'x' } as never),
      ).rejects.toThrow('Projet introuvable.');
    });

    it('throws BadRequest when the new code collides with another project', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      prisma.project.findFirst.mockResolvedValue({ id: 'other' } as never);

      await expect(
        service.update('p1', { code: 'TAKEN' } as never),
      ).rejects.toThrow('Ce code projet est déjà utilisé.');
      expect(prisma.project.update).not.toHaveBeenCalled();
    });

    it('skips the code uniqueness check when the code is not being changed', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      prisma.project.update.mockResolvedValue({ id: 'p1' } as never);

      await service.update('p1', { name: 'Nouveau nom' } as never);

      expect(prisma.project.findFirst).not.toHaveBeenCalled();
      expect(prisma.project.update).toHaveBeenCalled();
    });

    it('updates the project when the code is free', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      prisma.project.findFirst.mockResolvedValue(null);
      prisma.project.update.mockResolvedValue({ id: 'p1', code: 'NEW' } as never);

      const result = await service.update('p1', {
        code: 'NEW',
        endDateActual: '2026-06-01',
      } as never);

      expect(result).toEqual({ id: 'p1', code: 'NEW' });
      const call = prisma.project.update.mock.calls[0][0] as {
        data: { end_date_actual?: Date };
      };
      expect(call.data.end_date_actual).toEqual(new Date('2026-06-01'));
    });
  });

  describe('remove()', () => {
    it('throws NotFound when the project does not exist', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(service.remove('missing')).rejects.toThrow(
        'Projet introuvable.',
      );
      expect(prisma.project.delete).not.toHaveBeenCalled();
    });

    it('deletes the project and returns success', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      prisma.project.delete.mockResolvedValue({} as never);

      await expect(service.remove('p1')).resolves.toEqual({ success: true });
      expect(prisma.project.delete).toHaveBeenCalledWith({ where: { id: 'p1' } });
    });
  });

  describe('findMembers()', () => {
    it('checks chantier access before checking project existence', async () => {
      access.assertCanView.mockRejectedValue(new Error('forbidden'));

      await expect(service.findMembers('p1', actor)).rejects.toThrow('forbidden');
      expect(prisma.project.findUnique).not.toHaveBeenCalled();
    });

    it('throws NotFound when the project does not exist', async () => {
      access.assertCanView.mockResolvedValue(undefined);
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(service.findMembers('missing', actor)).rejects.toThrow(
        'Projet introuvable.',
      );
    });

    it('lists the project members ordered by join date', async () => {
      access.assertCanView.mockResolvedValue(undefined);
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      prisma.projectMember.findMany.mockResolvedValue([{ id: 'm1' }] as never);

      const result = await service.findMembers('p1', actor);

      expect(result).toEqual([{ id: 'm1' }]);
      expect(prisma.projectMember.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { project_id: 'p1' },
          orderBy: { added_at: 'asc' },
        }),
      );
    });
  });

  describe('addMember()', () => {
    beforeEach(() => {
      prisma.project.findUnique.mockResolvedValue({
        id: 'p1',
        name: 'Chantier A',
      } as never);
    });

    it('throws NotFound when the project does not exist', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(
        service.addMember('missing', { userId: 'u1' } as never, 'actor-1'),
      ).rejects.toThrow('Projet introuvable.');
    });

    it('throws BadRequest when the target user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.addMember('p1', { userId: 'missing' } as never, 'actor-1'),
      ).rejects.toThrow('Utilisateur introuvable.');
    });

    it('adds a new member, logs the activity, and notifies them', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        first_name: 'Jean',
        last_name: 'Dupont',
        role: { code: RoleCode.chef_chantier },
      } as never);
      prisma.projectMember.findUnique.mockResolvedValue(null);
      prisma.projectMember.upsert.mockResolvedValue({ id: 'member-1' } as never);
      prisma.projectActivityLogEntry.create.mockResolvedValue({} as never);

      const result = await service.addMember(
        'p1',
        { userId: 'u1' } as never,
        'actor-1',
      );

      expect(result).toEqual({ id: 'member-1' });
      expect(prisma.projectActivityLogEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            project_id: 'p1',
            actor_id: 'actor-1',
            action: 'member_added',
          }),
        }),
      );
      expect(notifications.notifyProjectMembership).toHaveBeenCalledWith(
        { id: 'p1', name: 'Chantier A' },
        'u1',
        'added',
        'actor-1',
      );
    });

    it('defaults the project role to the user global role when none is given', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        first_name: 'Jean',
        last_name: 'Dupont',
        role: { code: RoleCode.qse },
      } as never);
      prisma.projectMember.findUnique.mockResolvedValue(null);
      prisma.projectMember.upsert.mockResolvedValue({ id: 'member-1' } as never);

      await service.addMember('p1', { userId: 'u1' } as never, 'actor-1');

      const call = prisma.projectMember.upsert.mock.calls[0][0] as {
        create: { role_on_project: string };
      };
      expect(call.create.role_on_project).toBe(RoleCode.qse);
    });

    it('logs a role update (without notifying) when the member already exists with a different role', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        first_name: 'Jean',
        last_name: 'Dupont',
        role: { code: RoleCode.chef_chantier },
      } as never);
      prisma.projectMember.findUnique.mockResolvedValue({
        role_on_project: RoleCode.qse,
      } as never);
      prisma.projectMember.upsert.mockResolvedValue({ id: 'member-1' } as never);

      await service.addMember(
        'p1',
        { userId: 'u1', roleOnProject: RoleCode.chef_chantier } as never,
        'actor-1',
      );

      expect(prisma.projectActivityLogEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'member_role_updated' }),
        }),
      );
      expect(notifications.notifyProjectMembership).not.toHaveBeenCalled();
    });

    it('does nothing extra when the member already exists with the same role', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        first_name: 'Jean',
        last_name: 'Dupont',
        role: { code: RoleCode.chef_chantier },
      } as never);
      prisma.projectMember.findUnique.mockResolvedValue({
        role_on_project: RoleCode.chef_chantier,
      } as never);
      prisma.projectMember.upsert.mockResolvedValue({ id: 'member-1' } as never);

      await service.addMember(
        'p1',
        { userId: 'u1', roleOnProject: RoleCode.chef_chantier } as never,
        'actor-1',
      );

      expect(prisma.projectActivityLogEntry.create).not.toHaveBeenCalled();
      expect(notifications.notifyProjectMembership).not.toHaveBeenCalled();
    });
  });

  describe('removeMember()', () => {
    beforeEach(() => {
      prisma.project.findUnique.mockResolvedValue({
        id: 'p1',
        name: 'Chantier A',
      } as never);
    });

    it('throws NotFound when the project does not exist', async () => {
      prisma.project.findUnique.mockResolvedValue(null);

      await expect(
        service.removeMember('missing', 'u1', 'actor-1'),
      ).rejects.toThrow('Projet introuvable.');
    });

    it('throws NotFound when the user is not a member of the project', async () => {
      prisma.projectMember.findUnique.mockResolvedValue(null);

      await expect(
        service.removeMember('p1', 'u1', 'actor-1'),
      ).rejects.toThrow('Ce membre ne fait pas partie du chantier.');
      expect(prisma.projectMember.delete).not.toHaveBeenCalled();
    });

    it('removes the member, logs the activity, and notifies them', async () => {
      prisma.projectMember.findUnique.mockResolvedValue({
        id: 'member-1',
        user: { first_name: 'Jean', last_name: 'Dupont' },
      } as never);
      prisma.projectMember.delete.mockResolvedValue({} as never);
      prisma.projectActivityLogEntry.create.mockResolvedValue({} as never);

      const result = await service.removeMember('p1', 'u1', 'actor-1');

      expect(result).toEqual({ success: true });
      expect(prisma.projectMember.delete).toHaveBeenCalledWith({
        where: { id: 'member-1' },
      });
      expect(prisma.projectActivityLogEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'member_removed' }),
        }),
      );
      expect(notifications.notifyProjectMembership).toHaveBeenCalledWith(
        { id: 'p1', name: 'Chantier A' },
        'u1',
        'removed',
        'actor-1',
      );
    });
  });
});
