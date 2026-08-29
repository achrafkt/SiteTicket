import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import {
  createProjectExpense,
  deleteProjectExpense,
  type ApiProjectHubExpense,
} from '@/lib/project-hub-api';
import type { ProjectHubExpense } from '@/types/project-hub';
import { ProjectBudgetPanel } from './ProjectBudgetPanel';

vi.mock('@/lib/project-hub-api', () => ({
  createProjectExpense: vi.fn(),
  deleteProjectExpense: vi.fn(),
}));

const mockedCreate = vi.mocked(createProjectExpense);
const mockedDelete = vi.mocked(deleteProjectExpense);

function apiExpense(overrides: Partial<ApiProjectHubExpense> = {}): ApiProjectHubExpense {
  return {
    id: 'expense-1',
    label: 'Achat ciment',
    amount: 5000,
    category: null,
    expense_date: '2026-01-01T00:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
    creator: { id: 'user-1', first_name: 'Alice', last_name: 'Martin', avatar_url: null },
    ...overrides,
  };
}

function makeExpense(overrides: Partial<ProjectHubExpense> = {}): ProjectHubExpense {
  return {
    id: 'expense-1',
    label: 'Achat ciment',
    amount: 5000,
    category: null,
    expenseDate: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    creator: { id: 'user-1', name: 'Alice Martin', initials: 'AM', avatarUrl: null },
    ...overrides,
  };
}

function statCardText(label: string) {
  return screen.getByText(label).closest('div')!.textContent ?? '';
}

beforeEach(() => {
  mockedCreate.mockReset();
  mockedDelete.mockReset();
});

function renderPanel(
  props: Partial<{
    budgetPlanned: number | null;
    expenses: ProjectHubExpense[];
    canEdit: boolean;
    onChange: (expenses: ProjectHubExpense[]) => void;
  }> = {},
) {
  const onChange = props.onChange ?? vi.fn();
  render(
    <ProjectBudgetPanel
      projectId="project-1"
      budgetPlanned={props.budgetPlanned === undefined ? 100000 : props.budgetPlanned}
      expenses={props.expenses ?? []}
      canEdit={props.canEdit ?? true}
      onChange={onChange}
    />,
  );
  return { onChange };
}

describe('ProjectBudgetPanel — synthèse budgétaire', () => {
  it('affiche le prévisionnel, le dépensé et un écart positif en vert', () => {
    renderPanel({ budgetPlanned: 100000, expenses: [makeExpense({ amount: 40000 })] });

    expect(statCardText('Prévisionnel')).toContain('100');
    expect(statCardText('Dépensé')).toContain('40');
    const varianceCard = screen.getByText('Écart').closest('div')!;
    expect(varianceCard.textContent).toContain('60');
    expect(varianceCard.querySelector('p:last-child')!.className).toContain('text-emerald-600');
  });

  it('affiche un écart négatif en rouge quand les dépenses dépassent le prévisionnel', () => {
    renderPanel({ budgetPlanned: 10000, expenses: [makeExpense({ amount: 40000 })] });

    const varianceCard = screen.getByText('Écart').closest('div')!;
    expect(varianceCard.textContent).toContain('30');
    expect(varianceCard.querySelector('p:last-child')!.className).toContain('text-red-600');
  });

  it('affiche un tiret quand il n\'y a pas de budget prévisionnel', () => {
    renderPanel({ budgetPlanned: null, expenses: [] });
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('ProjectBudgetPanel — liste des dépenses', () => {
  it('affiche un état vide sans dépense', () => {
    renderPanel({ expenses: [] });
    expect(screen.getByText('Aucune dépense enregistrée.')).toBeInTheDocument();
  });

  it('affiche le libellé, la catégorie et le montant de chaque dépense', () => {
    renderPanel({ expenses: [makeExpense({ label: 'Achat ciment', category: 'Matériaux', amount: 7500 })] });

    expect(screen.getByText('Achat ciment')).toBeInTheDocument();
    expect(screen.getByText(/Matériaux/)).toBeInTheDocument();
  });

  it('masque le bouton de suppression et le bouton d\'ajout quand canEdit est faux', () => {
    renderPanel({ expenses: [makeExpense()], canEdit: false });
    expect(document.querySelector('svg.lucide-trash-2')).not.toBeInTheDocument();
    expect(screen.queryByText('Ajouter une dépense')).not.toBeInTheDocument();
  });
});

describe('ProjectBudgetPanel — suppression', () => {
  it('supprime une dépense et met à jour la liste via onChange', async () => {
    const user = userEvent.setup();
    mockedDelete.mockResolvedValue({ success: true });
    const { onChange } = renderPanel({ expenses: [makeExpense()] });

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith('project-1', 'expense-1'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("affiche le message de l'ApiError si la suppression échoue", async () => {
    const user = userEvent.setup();
    mockedDelete.mockRejectedValue(new ApiError('Suppression interdite.', 403));
    renderPanel({ expenses: [makeExpense()] });

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    expect(await screen.findByText('Suppression interdite.')).toBeInTheDocument();
  });
});

describe('ProjectBudgetPanel — création', () => {
  it('affiche et annule le formulaire de création', async () => {
    const user = userEvent.setup();
    renderPanel({ expenses: [] });

    await user.click(screen.getByText('Ajouter une dépense'));
    expect(screen.getByPlaceholderText('Libellé de la dépense')).toBeInTheDocument();

    await user.click(screen.getByText('Annuler'));
    expect(screen.queryByPlaceholderText('Libellé de la dépense')).not.toBeInTheDocument();
  });

  it('désactive le bouton Ajouter tant que le libellé ou le montant est vide', async () => {
    const user = userEvent.setup();
    renderPanel({ expenses: [] });

    await user.click(screen.getByText('Ajouter une dépense'));
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeDisabled();

    await user.type(screen.getByPlaceholderText('Libellé de la dépense'), 'Achat sable');
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeDisabled();
  });

  it('crée une dépense avec le libellé, le montant et la catégorie saisis', async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiExpense({ id: 'expense-new', label: 'Achat sable', amount: 1200 }));
    const { onChange } = renderPanel({ expenses: [makeExpense({ id: 'expense-old' })] });

    await user.click(screen.getByText('Ajouter une dépense'));
    await user.type(screen.getByPlaceholderText('Libellé de la dépense'), 'Achat sable');
    await user.type(screen.getByPlaceholderText('Montant (MAD)'), '1200');
    await user.type(screen.getByPlaceholderText('Catégorie (optionnel)'), 'Matériaux');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith('project-1', {
        label: 'Achat sable',
        amount: 1200,
        category: 'Matériaux',
      }),
    );
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'expense-new' }),
      expect.objectContaining({ id: 'expense-old' }),
    ]);
    expect(screen.queryByPlaceholderText('Libellé de la dépense')).not.toBeInTheDocument();
  });

  it("affiche un message d'erreur générique si la création échoue", async () => {
    const user = userEvent.setup();
    mockedCreate.mockRejectedValue(new Error('network down'));
    renderPanel({ expenses: [] });

    await user.click(screen.getByText('Ajouter une dépense'));
    await user.type(screen.getByPlaceholderText('Libellé de la dépense'), 'Achat sable');
    await user.type(screen.getByPlaceholderText('Montant (MAD)'), '1200');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));

    expect(await screen.findByText('Impossible d’ajouter la dépense.')).toBeInTheDocument();
  });
});
