import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { PlansService } from './plans.service';

describe('PlansService', () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let storage: jest.Mocked<StorageService>;
  let service: PlansService;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    storage = {
      save: jest.fn(),
      remove: jest.fn(),
    } as unknown as jest.Mocked<StorageService>;
    service = new PlansService(prisma as unknown as PrismaService, storage);
  });

  describe('findAllForProject()', () => {
    it('throws NotFound when the project does not exist', async () => {
      prisma.project.findUnique.mockResolvedValue(null as never);

      await expect(service.findAllForProject('missing')).rejects.toThrow(NotFoundException);
    });

    it('returns the plans for an existing project', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      prisma.plan.findMany.mockResolvedValue([{ id: 'plan-1' }] as never);

      const result = await service.findAllForProject('p1');

      expect(prisma.plan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { project_id: 'p1' } }),
      );
      expect(result).toEqual([{ id: 'plan-1' }]);
    });
  });

  describe('create()', () => {
    const file = {
      buffer: Buffer.from('data'),
      mimetype: 'application/pdf',
      originalname: 'plan.pdf',
    } as Express.Multer.File;

    it('throws NotFound when the project does not exist', async () => {
      prisma.project.findUnique.mockResolvedValue(null as never);

      await expect(
        service.create('missing', file, { name: 'Plan' }, 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequest when the name is blank', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);

      await expect(
        service.create('p1', file, { name: '   ' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(storage.save).not.toHaveBeenCalled();
    });

    it('saves the file and creates the plan record', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'p1' } as never);
      storage.save.mockResolvedValue('https://cdn/plan.pdf');
      prisma.plan.create.mockResolvedValue({ id: 'plan-1' } as never);

      const result = await service.create(
        'p1',
        file,
        { name: ' Plan A ', discipline: '  ', version: undefined },
        'user-1',
      );

      expect(storage.save).toHaveBeenCalledWith(file.buffer, file.mimetype, file.originalname);
      expect(prisma.plan.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            project_id: 'p1',
            name: 'Plan A',
            discipline: null,
            version: null,
            file_url: 'https://cdn/plan.pdf',
            file_type: file.mimetype,
            uploaded_by: 'user-1',
          }),
        }),
      );
      expect(result).toEqual({ id: 'plan-1' });
    });
  });

  describe('remove()', () => {
    it('throws NotFound when the plan does not exist', async () => {
      prisma.plan.findUnique.mockResolvedValue(null as never);

      await expect(service.remove('p1', 'plan-1')).rejects.toThrow(NotFoundException);
    });

    it('throws NotFound when the plan belongs to a different project', async () => {
      prisma.plan.findUnique.mockResolvedValue({
        id: 'plan-1',
        project_id: 'other-project',
        file_url: 'url',
      } as never);

      await expect(service.remove('p1', 'plan-1')).rejects.toThrow(NotFoundException);
    });

    it('unpins tickets, deletes the plan, and removes the stored file', async () => {
      prisma.plan.findUnique.mockResolvedValue({
        id: 'plan-1',
        project_id: 'p1',
        file_url: 'https://cdn/plan.pdf',
      } as never);
      prisma.$transaction.mockResolvedValue([{ count: 3 }, { id: 'plan-1' }] as never);

      const result = await service.remove('p1', 'plan-1');

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(storage.remove).toHaveBeenCalledWith('https://cdn/plan.pdf');
      expect(result).toEqual({ success: true, unpinnedTicketCount: 3 });
    });
  });
});
