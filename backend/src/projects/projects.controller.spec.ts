import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

// Thin delegation layer over ProjectsService. These tests check the wiring
// (correct service call + argument shape) and the controller's own guard
// logic (blank search query), not ProjectsService's business rules.
describe('ProjectsController', () => {
  let service: jest.Mocked<ProjectsService>;
  let controller: ProjectsController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: 'chef_chantier',
  };

  beforeEach(() => {
    service = {
      findAll: jest.fn(),
      search: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      findMembers: jest.fn(),
      addMember: jest.fn(),
      removeMember: jest.fn(),
    } as unknown as jest.Mocked<ProjectsService>;

    controller = new ProjectsController(service);
  });

  it('findAll delegates to the service with the actor', async () => {
    service.findAll.mockResolvedValue(['project'] as never);

    const result = await controller.findAll(user);

    expect(service.findAll).toHaveBeenCalledWith({ id: 'user-1', role: 'chef_chantier' });
    expect(result).toEqual(['project']);
  });

  it('search returns an empty array without calling the service when the query is blank', async () => {
    const result = await controller.search('   ', user);

    expect(result).toEqual([]);
    expect(service.search).not.toHaveBeenCalled();
  });

  it('search delegates to the service when a query is given', async () => {
    service.search.mockResolvedValue(['match'] as never);

    const result = await controller.search('béton', user);

    expect(service.search).toHaveBeenCalledWith('béton', { id: 'user-1', role: 'chef_chantier' });
    expect(result).toEqual(['match']);
  });

  it('findOne delegates to the service with the actor', async () => {
    service.findOne.mockResolvedValue({ id: 'p1' } as never);

    const result = await controller.findOne('p1', user);

    expect(service.findOne).toHaveBeenCalledWith('p1', { id: 'user-1', role: 'chef_chantier' });
    expect(result).toEqual({ id: 'p1' });
  });

  it('create delegates to the service with the dto', async () => {
    const dto = { name: 'Chantier X' } as never;
    service.create.mockResolvedValue({ id: 'p1' } as never);

    const result = await controller.create(dto);

    expect(service.create).toHaveBeenCalledWith(dto);
    expect(result).toEqual({ id: 'p1' });
  });

  it('update delegates to the service with id and dto', async () => {
    const dto = { name: 'Nouveau nom' } as never;
    service.update.mockResolvedValue({ id: 'p1' } as never);

    const result = await controller.update('p1', dto);

    expect(service.update).toHaveBeenCalledWith('p1', dto);
    expect(result).toEqual({ id: 'p1' });
  });

  it('remove delegates to the service', async () => {
    service.remove.mockResolvedValue({ success: true } as never);

    const result = await controller.remove('p1');

    expect(service.remove).toHaveBeenCalledWith('p1');
    expect(result).toEqual({ success: true });
  });

  it('findMembers delegates to the service with the actor', async () => {
    service.findMembers.mockResolvedValue(['member'] as never);

    const result = await controller.findMembers('p1', user);

    expect(service.findMembers).toHaveBeenCalledWith('p1', { id: 'user-1', role: 'chef_chantier' });
    expect(result).toEqual(['member']);
  });

  it('addMember delegates to the service with the requester id', async () => {
    const dto = { userId: 'user-2', roleOnProject: 'Chef' } as never;
    service.addMember.mockResolvedValue({ id: 'member-1' } as never);

    const result = await controller.addMember('p1', dto, user);

    expect(service.addMember).toHaveBeenCalledWith('p1', dto, 'user-1');
    expect(result).toEqual({ id: 'member-1' });
  });

  it('removeMember delegates to the service with the requester id', async () => {
    service.removeMember.mockResolvedValue({ success: true } as never);

    const result = await controller.removeMember('p1', 'user-2', user);

    expect(service.removeMember).toHaveBeenCalledWith('p1', 'user-2', 'user-1');
    expect(result).toEqual({ success: true });
  });
});
