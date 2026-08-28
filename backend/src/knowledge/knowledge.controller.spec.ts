import { BadRequestException } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { KnowledgeController } from './knowledge.controller';
import { KnowledgeService } from './knowledge.service';

// Thin delegation layer over KnowledgeService. These tests check the wiring
// (correct service call + argument shape) and the controller's own guard
// logic (missing file on upload), not KnowledgeService's business rules.
describe('KnowledgeController', () => {
  let service: jest.Mocked<KnowledgeService>;
  let controller: KnowledgeController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: RoleCode.qse,
  };
  const expectedActor = { id: 'user-1', role: RoleCode.qse };

  beforeEach(() => {
    service = {
      findCategories: jest.fn(),
      findAllArticles: jest.fn(),
      search: jest.fn(),
      findOneArticle: jest.fn(),
      createArticle: jest.fn(),
      updateArticle: jest.fn(),
      removeArticle: jest.fn(),
      setArticleFile: jest.fn(),
      removeArticleFile: jest.fn(),
    } as unknown as jest.Mocked<KnowledgeService>;

    controller = new KnowledgeController(service);
  });

  it('findCategories delegates to the service', async () => {
    service.findCategories.mockResolvedValue(['category'] as never);

    const result = await controller.findCategories();

    expect(service.findCategories).toHaveBeenCalledWith();
    expect(result).toEqual(['category']);
  });

  it('findAllArticles delegates with the built actor', async () => {
    service.findAllArticles.mockResolvedValue(['article'] as never);

    const result = await controller.findAllArticles(user);

    expect(service.findAllArticles).toHaveBeenCalledWith(expectedActor);
    expect(result).toEqual(['article']);
  });

  it('searchArticles delegates to the service with the query and actor', async () => {
    service.search.mockResolvedValue(['article'] as never);

    const result = await controller.searchArticles('fuite', user);

    expect(service.search).toHaveBeenCalledWith('fuite', expectedActor);
    expect(result).toEqual(['article']);
  });

  it('searchArticles defaults to an empty query when none is provided', async () => {
    service.search.mockResolvedValue([] as never);

    await controller.searchArticles(undefined, user);

    expect(service.search).toHaveBeenCalledWith('', expectedActor);
  });

  it('findOneArticle delegates with the article id and actor', async () => {
    service.findOneArticle.mockResolvedValue({ id: 'article-1' } as never);

    const result = await controller.findOneArticle('article-1', user);

    expect(service.findOneArticle).toHaveBeenCalledWith(
      'article-1',
      expectedActor,
    );
    expect(result).toEqual({ id: 'article-1' });
  });

  it('createArticle delegates with the dto and actor', async () => {
    const dto = { title: 'Procedure X' } as never;
    service.createArticle.mockResolvedValue({ id: 'article-1' } as never);

    const result = await controller.createArticle(dto, user);

    expect(service.createArticle).toHaveBeenCalledWith(dto, expectedActor);
    expect(result).toEqual({ id: 'article-1' });
  });

  it('updateArticle delegates with the article id and dto (no actor)', async () => {
    const dto = { title: 'Procedure X modifiee' } as never;
    service.updateArticle.mockResolvedValue({ id: 'article-1' } as never);

    const result = await controller.updateArticle('article-1', dto);

    expect(service.updateArticle).toHaveBeenCalledWith('article-1', dto);
    expect(result).toEqual({ id: 'article-1' });
  });

  it('removeArticle delegates with the article id', async () => {
    service.removeArticle.mockResolvedValue(undefined as never);

    const result = await controller.removeArticle('article-1');

    expect(service.removeArticle).toHaveBeenCalledWith('article-1');
    expect(result).toBeUndefined();
  });

  it('setArticleFile delegates with the article id and file', async () => {
    const file = { originalname: 'doc.pdf' } as Express.Multer.File;
    service.setArticleFile.mockResolvedValue({ id: 'article-1' } as never);

    const result = await controller.setArticleFile('article-1', file);

    expect(service.setArticleFile).toHaveBeenCalledWith('article-1', file);
    expect(result).toEqual({ id: 'article-1' });
  });

  it('setArticleFile rejects when no file is provided', () => {
    expect(() =>
      controller.setArticleFile(
        'article-1',
        undefined as unknown as Express.Multer.File,
      ),
    ).toThrow(BadRequestException);

    expect(service.setArticleFile).not.toHaveBeenCalled();
  });

  it('removeArticleFile delegates with the article id', async () => {
    service.removeArticleFile.mockResolvedValue(undefined as never);

    const result = await controller.removeArticleFile('article-1');

    expect(service.removeArticleFile).toHaveBeenCalledWith('article-1');
    expect(result).toBeUndefined();
  });
});
