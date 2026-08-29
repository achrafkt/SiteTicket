import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { createAdminProject, type ApiAdminProject } from '@/lib/admin-api';
import { CreateProjectPanel } from './CreateProjectPanel';

vi.mock('@/lib/admin-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/admin-api')>('@/lib/admin-api');
  return { ...actual, createAdminProject: vi.fn() };
});

const mockedCreate = vi.mocked(createAdminProject);

function apiProject(overrides: Partial<ApiAdminProject> = {}): ApiAdminProject {
  return {
    id: 'project-new',
    name: 'Résidence Les Terrasses',
    code: 'RESIDENCE-LES-TE-AB12',
    address: null,
    client_name: null,
    status: 'preparation',
    start_date: null,
    end_date_planned: null,
    end_date_actual: null,
    created_at: '2026-01-01T00:00:00.000Z',
    _count: { members: 0 },
    ...overrides,
  };
}

beforeEach(() => {
  mockedCreate.mockReset();
});

function renderPanel(onClose = vi.fn(), onCreated = vi.fn()) {
  render(<CreateProjectPanel onClose={onClose} onCreated={onCreated} />);
  return { onClose, onCreated };
}

describe('CreateProjectPanel — validation', () => {
  it('désactive la soumission tant que le nom est vide', () => {
    renderPanel();
    expect(screen.getByRole('button', { name: 'Créer le chantier' })).toBeDisabled();
  });

  it('active la soumission une fois un nom saisi', async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByPlaceholderText('ex : Résidence Les Terrasses'), 'Résidence Les Terrasses');
    expect(screen.getByRole('button', { name: 'Créer le chantier' })).toBeEnabled();
  });
});

describe('CreateProjectPanel — création', () => {
  it('crée le chantier avec un code généré à partir du nom, en majuscules et sans accents', async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiProject());
    renderPanel();

    await user.type(screen.getByPlaceholderText('ex : Résidence Les Terrasses'), 'Résidence Été');
    await user.click(screen.getByRole('button', { name: 'Créer le chantier' }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const payload = mockedCreate.mock.calls[0][0];
    expect(payload.name).toBe('Résidence Été');
    expect(payload.code).toMatch(/^RESIDENCE-ETE-[A-Z0-9]{4}$/);
    expect(payload.status).toBe('preparation');
    expect(payload.address).toBeUndefined();
  });

  it("inclut l'adresse quand elle est saisie et transmet le statut choisi", async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiProject());
    renderPanel();

    await user.type(screen.getByPlaceholderText('ex : Résidence Les Terrasses'), 'Chantier A');
    await user.type(screen.getByPlaceholderText('Adresse du chantier ou description courte'), '12 rue des Lilas');
    await user.click(screen.getByText('En préparation'));
    await user.click(screen.getByText('Actif'));
    await user.click(screen.getByRole('button', { name: 'Créer le chantier' }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const payload = mockedCreate.mock.calls[0][0];
    expect(payload.address).toBe('12 rue des Lilas');
    expect(payload.status).toBe('actif');
  });

  it('appelle onCreated avec le chantier créé', async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiProject({ id: 'project-created' }));
    const { onCreated } = renderPanel();

    await user.type(screen.getByPlaceholderText('ex : Résidence Les Terrasses'), 'Chantier A');
    await user.click(screen.getByRole('button', { name: 'Créer le chantier' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'project-created' })));
  });

  it("affiche le message de l'ApiError si la création échoue", async () => {
    const user = userEvent.setup();
    mockedCreate.mockRejectedValue(new ApiError('Code déjà utilisé.', 409));
    renderPanel();

    await user.type(screen.getByPlaceholderText('ex : Résidence Les Terrasses'), 'Chantier A');
    await user.click(screen.getByRole('button', { name: 'Créer le chantier' }));

    expect(await screen.findByText('Code déjà utilisé.')).toBeInTheDocument();
  });

  it("affiche un message d'erreur générique pour une erreur non-ApiError", async () => {
    const user = userEvent.setup();
    mockedCreate.mockRejectedValue(new Error('network down'));
    renderPanel();

    await user.type(screen.getByPlaceholderText('ex : Résidence Les Terrasses'), 'Chantier A');
    await user.click(screen.getByRole('button', { name: 'Créer le chantier' }));

    expect(await screen.findByText('Impossible de créer le chantier.')).toBeInTheDocument();
  });
});

describe('CreateProjectPanel — fermeture', () => {
  it('appelle onClose au clic sur le bouton de fermeture', async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur Annuler', async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    await user.click(screen.getByText('Annuler'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur le fond, mais pas au clic dans le panneau', async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    await user.click(screen.getByText('Nouveau chantier'));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(document.querySelector('.fixed.inset-0')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
