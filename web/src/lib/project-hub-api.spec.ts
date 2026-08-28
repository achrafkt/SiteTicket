import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetchBlob } from './api';
import { downloadProjectReport } from './project-hub-api';

vi.mock('./api', () => ({
  apiFetch: vi.fn(),
  apiFetchBlob: vi.fn(),
}));

const mockedApiFetchBlob = vi.mocked(apiFetchBlob);

beforeEach(() => {
  mockedApiFetchBlob.mockReset();
  mockedApiFetchBlob.mockResolvedValue({ blob: new Blob(['pdf']), filename: 'rapport.pdf' });
});

describe('downloadProjectReport', () => {
  it('fetches the PDF blob from /project-hub/:id/report', async () => {
    await downloadProjectReport('project-1');
    expect(mockedApiFetchBlob).toHaveBeenCalledWith('/project-hub/project-1/report');
  });
});
