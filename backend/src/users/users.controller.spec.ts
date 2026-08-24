import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

// Thin delegation layer over UsersService. These tests check the wiring
// (correct service call + argument shape) and the controller's own guard
// logic (missing file / missing actor id), not UsersService's business
// rules, which are covered in users.service.spec.ts.
describe('UsersController', () => {
  let service: jest.Mocked<UsersService>;
  let controller: UsersController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: 'admin',
  };

  beforeEach(() => {
    service = {
      findAll: jest.fn(),
      findAssignable: jest.fn(),
      findOne: jest.fn(),
      updateProfile: jest.fn(),
      updateAvatar: jest.fn(),
      removeAvatar: jest.fn(),
      changePassword: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      resetPassword: jest.fn(),
      remove: jest.fn(),
    } as unknown as jest.Mocked<UsersService>;

    controller = new UsersController(service);
  });

  it('findAll delegates to the service', async () => {
    service.findAll.mockResolvedValue(['user'] as never);

    const result = await controller.findAll();

    expect(service.findAll).toHaveBeenCalledWith();
    expect(result).toEqual(['user']);
  });

  it('findAssignable delegates to the service', async () => {
    service.findAssignable.mockResolvedValue(['user'] as never);

    const result = await controller.findAssignable();

    expect(service.findAssignable).toHaveBeenCalledWith();
    expect(result).toEqual(['user']);
  });

  it('findMe delegates to findOne with the current user id', async () => {
    service.findOne.mockResolvedValue({ id: 'user-1' } as never);

    const result = await controller.findMe(user);

    expect(service.findOne).toHaveBeenCalledWith('user-1');
    expect(result).toEqual({ id: 'user-1' });
  });

  it('updateProfile delegates with the current user id and dto', async () => {
    const dto = { name: 'New name' } as never;
    service.updateProfile.mockResolvedValue({ id: 'user-1' } as never);

    const result = await controller.updateProfile(dto, user);

    expect(service.updateProfile).toHaveBeenCalledWith('user-1', dto);
    expect(result).toEqual({ id: 'user-1' });
  });

  it('uploadAvatar delegates with the current user id and file', async () => {
    const file = { originalname: 'avatar.png' } as Express.Multer.File;
    service.updateAvatar.mockResolvedValue({ avatar_url: '/x' } as never);

    const result = await controller.uploadAvatar(file, user);

    expect(service.updateAvatar).toHaveBeenCalledWith('user-1', file);
    expect(result).toEqual({ avatar_url: '/x' });
  });

  it('uploadAvatar rejects when no file is provided', () => {
    expect(() =>
      controller.uploadAvatar(
        undefined as unknown as Express.Multer.File,
        user,
      ),
    ).toThrow(BadRequestException);

    expect(service.updateAvatar).not.toHaveBeenCalled();
  });

  it('removeAvatar delegates with the current user id', async () => {
    service.removeAvatar.mockResolvedValue(undefined as never);

    const result = await controller.removeAvatar(user);

    expect(service.removeAvatar).toHaveBeenCalledWith('user-1');
    expect(result).toBeUndefined();
  });

  it('changePassword delegates with the current user id and dto', async () => {
    const dto = { currentPassword: 'a', newPassword: 'b' } as never;
    service.changePassword.mockResolvedValue(undefined as never);

    const result = await controller.changePassword(dto, user);

    expect(service.changePassword).toHaveBeenCalledWith('user-1', dto);
    expect(result).toBeUndefined();
  });

  it('findOne delegates with the requested id', async () => {
    service.findOne.mockResolvedValue({ id: 'user-2' } as never);

    const result = await controller.findOne('user-2');

    expect(service.findOne).toHaveBeenCalledWith('user-2');
    expect(result).toEqual({ id: 'user-2' });
  });

  it('create delegates with the dto', async () => {
    const dto = { email: 'new@example.com' } as never;
    service.create.mockResolvedValue({ id: 'user-3' } as never);

    const result = await controller.create(dto);

    expect(service.create).toHaveBeenCalledWith(dto);
    expect(result).toEqual({ id: 'user-3' });
  });

  it('update delegates with id, dto and the actor id resolved from the request', async () => {
    const dto = { role: 'qse' } as never;
    const req = { user: { sub: 'admin-1' } } as unknown as Request;
    service.update.mockResolvedValue({ id: 'user-2' } as never);

    const result = await controller.update('user-2', dto, req);

    expect(service.update).toHaveBeenCalledWith('user-2', dto, 'admin-1');
    expect(result).toEqual({ id: 'user-2' });
  });

  it('update throws when the request has no authenticated user', () => {
    const req = {} as unknown as Request;

    expect(() => controller.update('user-2', {} as never, req)).toThrow(
      'Authenticated user required',
    );
    expect(service.update).not.toHaveBeenCalled();
  });

  it('resetPassword delegates with id and dto', async () => {
    const dto = { password: 'new-pass' } as never;
    service.resetPassword.mockResolvedValue({ success: true } as never);

    const result = await controller.resetPassword('user-2', dto);

    expect(service.resetPassword).toHaveBeenCalledWith('user-2', dto);
    expect(result).toEqual({ success: true });
  });

  it('remove delegates with id and the actor id resolved from the request', async () => {
    const req = { user: { sub: 'admin-1' } } as unknown as Request;
    service.remove.mockResolvedValue(undefined as never);

    const result = await controller.remove('user-2', req);

    expect(service.remove).toHaveBeenCalledWith('user-2', 'admin-1');
    expect(result).toBeUndefined();
  });

  it('remove throws when the request has no authenticated user', () => {
    const req = {} as unknown as Request;

    expect(() => controller.remove('user-2', req)).toThrow(
      'Authenticated user required',
    );
    expect(service.remove).not.toHaveBeenCalled();
  });
});
