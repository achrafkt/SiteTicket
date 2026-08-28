import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';
import { searchProjects, searchTickets } from './tickets-api';

vi.mock('./api', () => ({
  apiFetch: vi.fn(),
}));

const mockedApiFetch = vi.mocked(apiFetch);

beforeEach(() => {
  mockedApiFetch.mockReset();
  mockedApiFetch.mockResolvedValue(undefined);
});

describe('tickets-api global search helpers', () => {
  it('searchTickets fetches /tickets/search with the URL-encoded query', () => {
    searchTickets('fuite toit');
    expect(mockedApiFetch).toHaveBeenCalledWith('/tickets/search?q=fuite%20toit');
  });

  it('searchProjects fetches /projects/search with the URL-encoded query', () => {
    searchProjects('tour nord');
    expect(mockedApiFetch).toHaveBeenCalledWith('/projects/search?q=tour%20nord');
  });
});
