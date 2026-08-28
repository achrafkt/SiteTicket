import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';
import { searchKnowledgeArticles } from './knowledge-api';

vi.mock('./api', () => ({
  apiFetch: vi.fn(),
}));

const mockedApiFetch = vi.mocked(apiFetch);

beforeEach(() => {
  mockedApiFetch.mockReset();
  mockedApiFetch.mockResolvedValue(undefined);
});

describe('searchKnowledgeArticles', () => {
  it('fetches /knowledge/articles/search with the URL-encoded query', () => {
    searchKnowledgeArticles('fuite d\'eau');
    expect(mockedApiFetch).toHaveBeenCalledWith("/knowledge/articles/search?q=fuite%20d'eau");
  });
});
