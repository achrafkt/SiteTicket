import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApiError } from '@/lib/api';
import { getProjectActivityLog, type ApiProjectActivityEntry } from '@/lib/project-hub-api';
import { ProjectActivityLog } from './ProjectActivityLog';

vi.mock('@/lib/project-hub-api', () => ({
  getProjectActivityLog: vi.fn(),
}));

const mockedGetLog = vi.mocked(getProjectActivityLog);

function makeEntry(overrides: Partial<ApiProjectActivityEntry> = {}): ApiProjectActivityEntry {
  return {
    id: 'entry-1',
    action: 'info_updated',
    summary: 'a modifié les informations du chantier',
    created_at: new Date().toISOString(),
    actor: { id: 'user-1', first_name: 'Alice', last_name: 'Martin', avatar_url: null },
    ...overrides,
  };
}

beforeEach(() => {
  mockedGetLog.mockReset();
});

describe('ProjectActivityLog — chargement', () => {
  it('affiche un indicateur de chargement', () => {
    mockedGetLog.mockReturnValue(new Promise(() => {}));
    render(<ProjectActivityLog projectId="project-1" />);

    expect(screen.getByText("Chargement de l'activité...")).toBeInTheDocument();
  });

  it('affiche le message de l\'ApiError en cas d\'échec', async () => {
    mockedGetLog.mockRejectedValue(new ApiError('Accès refusé.', 403));
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();
  });

  it('affiche un message générique pour une erreur non-ApiError', async () => {
    mockedGetLog.mockRejectedValue(new Error('network down'));
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText("Impossible de charger l'activité.")).toBeInTheDocument();
  });

  it('affiche un état vide sans entrée', async () => {
    mockedGetLog.mockResolvedValue([]);
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText('Aucune activité pour ce chantier.')).toBeInTheDocument();
  });
});

describe('ProjectActivityLog — regroupement par jour', () => {
  it("regroupe les entrées d'aujourd'hui sous \"Aujourd'hui\"", async () => {
    mockedGetLog.mockResolvedValue([makeEntry({ created_at: new Date().toISOString() })]);
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText("Aujourd'hui")).toBeInTheDocument();
  });

  it('regroupe les entrées d\'hier sous "Hier"', async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    mockedGetLog.mockResolvedValue([makeEntry({ created_at: yesterday.toISOString() })]);
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText('Hier')).toBeInTheDocument();
  });

  it('affiche une date complète pour les entrées plus anciennes', async () => {
    mockedGetLog.mockResolvedValue([makeEntry({ created_at: '2026-01-05T10:00:00.000Z' })]);
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText('5 janvier 2026')).toBeInTheDocument();
  });

  it('regroupe deux entrées du même jour sous un seul groupe', async () => {
    const today = new Date().toISOString();
    mockedGetLog.mockResolvedValue([
      makeEntry({ id: 'entry-1', summary: 'a modifié les informations du chantier' }),
      makeEntry({ id: 'entry-2', summary: 'a ajouté une dépense', created_at: today }),
    ]);
    render(<ProjectActivityLog projectId="project-1" />);

    await screen.findByText(/a modifié les informations du chantier/);
    expect(screen.getAllByText("Aujourd'hui")).toHaveLength(1);
    expect(screen.getByText(/a ajouté une dépense/)).toBeInTheDocument();
  });
});

describe('ProjectActivityLog — contenu des entrées', () => {
  it("affiche le nom de l'auteur et le résumé de l'action", async () => {
    mockedGetLog.mockResolvedValue([makeEntry({ summary: 'a modifié le budget' })]);
    render(<ProjectActivityLog projectId="project-1" />);

    expect(await screen.findByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText(/a modifié le budget/)).toBeInTheDocument();
  });

  it.each([
    ['budget_updated'] as const,
    ['task_created'] as const,
    ['expense_created'] as const,
    ['member_added'] as const,
  ])('affiche une icône pour la catégorie d\'action %s', async (action) => {
    mockedGetLog.mockResolvedValue([makeEntry({ action })]);
    const { container } = render(<ProjectActivityLog projectId="project-1" />);

    await screen.findByText('Alice Martin');
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('recharge la liste quand projectId change', async () => {
    mockedGetLog.mockResolvedValue([]);
    const { rerender } = render(<ProjectActivityLog projectId="project-1" />);
    await screen.findByText('Aucune activité pour ce chantier.');

    mockedGetLog.mockResolvedValue([makeEntry()]);
    rerender(<ProjectActivityLog projectId="project-2" />);

    expect(await screen.findByText('Alice Martin')).toBeInTheDocument();
    expect(mockedGetLog).toHaveBeenCalledWith('project-2');
  });
});
