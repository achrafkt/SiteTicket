import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

function makeContext(user: { role?: string } | undefined): ExecutionContext {
  return {
    getHandler: () => jest.fn(),
    getClass: () => jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: Reflector;
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() } as unknown as Reflector;
    guard = new RolesGuard(reflector);
  });

  it('autorise quand aucun rôle requis n\'est déclaré', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

    expect(guard.canActivate(makeContext({ role: 'moe' }))).toBe(true);
  });

  it('autorise quand la liste de rôles requis est vide', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([]);

    expect(guard.canActivate(makeContext({ role: 'moe' }))).toBe(true);
  });

  it("autorise quand le rôle de l'utilisateur figure dans les rôles requis", () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin', 'moe']);

    expect(guard.canActivate(makeContext({ role: 'moe' }))).toBe(true);
  });

  it("refuse quand le rôle de l'utilisateur ne figure pas dans les rôles requis", () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);

    expect(() => guard.canActivate(makeContext({ role: 'moe' }))).toThrow(ForbiddenException);
  });

  it("refuse quand la requête n'a pas d'utilisateur authentifié", () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);

    expect(() => guard.canActivate(makeContext(undefined))).toThrow(ForbiddenException);
  });
});
