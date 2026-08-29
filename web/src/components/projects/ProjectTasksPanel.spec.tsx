import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore } from '@/store/ticket-store';
import { ApiError } from '@/lib/api';
import {
  createProjectTask,
  deleteProjectTask,
  updateProjectTask,
  type ApiProjectHubTask,
} from '@/lib/project-hub-api';
import type { ProjectHubTask } from '@/types/project-hub';
import { ProjectTasksPanel } from './ProjectTasksPanel';

vi.mock('@/lib/project-hub-api', () => ({
  createProjectTask: vi.fn(),
  updateProjectTask: vi.fn(),
  deleteProjectTask: vi.fn(),
}));

const mockedCreate = vi.mocked(createProjectTask);
const mockedUpdate = vi.mocked(updateProjectTask);
const mockedDelete = vi.mocked(deleteProjectTask);

function apiTask(overrides: Partial<ApiProjectHubTask> = {}): ApiProjectHubTask {
  return {
    id: 'task-1',
    title: 'Couler la dalle',
    description: null,
    status: 'todo',
    due_date: null,
    assignee: null,
    creator: { id: 'user-1', first_name: 'Alice', last_name: 'Martin', avatar_url: null },
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTask(overrides: Partial<ProjectHubTask> = {}): ProjectHubTask {
  return {
    id: 'task-1',
    title: 'Couler la dalle',
    description: null,
    status: 'todo',
    dueDate: null,
    assignee: null,
    creator: { id: 'user-1', name: 'Alice Martin', initials: 'AM', avatarUrl: null },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  mockedCreate.mockReset();
  mockedUpdate.mockReset();
  mockedDelete.mockReset();
  useTicketStore.setState({ users: [] });
});

function renderPanel(
  props: Partial<Parameters<typeof ProjectTasksPanel>[0]> & { onChange?: (tasks: ProjectHubTask[]) => void } = {},
) {
  const onChange = props.onChange ?? vi.fn();
  render(
    <ProjectTasksPanel
      projectId="project-1"
      tasks={props.tasks ?? []}
      canEdit={props.canEdit ?? true}
      onChange={onChange}
    />,
  );
  return { onChange };
}

describe('ProjectTasksPanel — liste', () => {
  it('affiche un état vide sans tâche', () => {
    renderPanel({ tasks: [] });
    expect(screen.getByText('Aucune tâche pour ce chantier.')).toBeInTheDocument();
  });

  it('affiche le titre, l\'assigné et l\'échéance de chaque tâche', () => {
    renderPanel({
      tasks: [
        makeTask({
          title: 'Couler la dalle',
          assignee: { id: 'user-2', name: 'Bob Durand', initials: 'BD', avatarUrl: null },
          dueDate: '2026-03-10T00:00:00.000Z',
        }),
      ],
    });

    expect(screen.getByText('Couler la dalle')).toBeInTheDocument();
    expect(screen.getByText(/Bob Durand/)).toBeInTheDocument();
    expect(screen.getByText(/échéance/)).toBeInTheDocument();
  });

  it('affiche "Non assigné" quand la tâche n\'a pas d\'assigné', () => {
    renderPanel({ tasks: [makeTask({ assignee: null })] });
    expect(screen.getByText('Non assigné')).toBeInTheDocument();
  });

  it('masque le bouton de suppression et le bouton d\'ajout quand canEdit est faux', () => {
    renderPanel({ tasks: [makeTask()], canEdit: false });
    expect(document.querySelector('svg.lucide-trash-2')).not.toBeInTheDocument();
    expect(screen.queryByText('Ajouter une tâche')).not.toBeInTheDocument();
  });
});

describe('ProjectTasksPanel — changement de statut', () => {
  it('met à jour le statut et propage la tâche mappée via onChange', async () => {
    const user = userEvent.setup();
    mockedUpdate.mockResolvedValue(apiTask({ status: 'in_progress' }));
    const { onChange } = renderPanel({ tasks: [makeTask({ status: 'todo' })] });

    await user.click(screen.getByText('À faire'));
    await user.click(screen.getByText('En cours'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith('project-1', 'task-1', { status: 'in_progress' }));
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ id: 'task-1', status: 'in_progress' })]);
  });

  it("affiche un message d'erreur générique si la mise à jour du statut échoue", async () => {
    const user = userEvent.setup();
    mockedUpdate.mockRejectedValue(new Error('network down'));
    renderPanel({ tasks: [makeTask({ status: 'todo' })] });

    await user.click(screen.getByText('À faire'));
    await user.click(screen.getByText('Terminée'));

    expect(await screen.findByText('Impossible de mettre à jour la tâche.')).toBeInTheDocument();
  });
});

describe('ProjectTasksPanel — suppression', () => {
  it('supprime une tâche et met à jour la liste via onChange', async () => {
    const user = userEvent.setup();
    mockedDelete.mockResolvedValue({ success: true });
    const { onChange } = renderPanel({ tasks: [makeTask()] });

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith('project-1', 'task-1'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("affiche le message de l'ApiError si la suppression échoue", async () => {
    const user = userEvent.setup();
    mockedDelete.mockRejectedValue(new ApiError('Suppression interdite.', 403));
    renderPanel({ tasks: [makeTask()] });

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    expect(await screen.findByText('Suppression interdite.')).toBeInTheDocument();
  });
});

describe('ProjectTasksPanel — création', () => {
  it('affiche et annule le formulaire de création', async () => {
    const user = userEvent.setup();
    renderPanel({ tasks: [] });

    await user.click(screen.getByText('Ajouter une tâche'));
    expect(screen.getByPlaceholderText('Titre de la tâche')).toBeInTheDocument();

    await user.click(screen.getByText('Annuler'));
    expect(screen.queryByPlaceholderText('Titre de la tâche')).not.toBeInTheDocument();
  });

  it('désactive le bouton Ajouter tant que le titre est vide', async () => {
    const user = userEvent.setup();
    renderPanel({ tasks: [] });

    await user.click(screen.getByText('Ajouter une tâche'));
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeDisabled();
  });

  it('crée une tâche avec le titre saisi et réinitialise le formulaire', async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiTask({ id: 'task-new', title: 'Nouvelle tâche' }));
    const { onChange } = renderPanel({ tasks: [makeTask({ id: 'task-old' })] });

    await user.click(screen.getByText('Ajouter une tâche'));
    await user.type(screen.getByPlaceholderText('Titre de la tâche'), 'Nouvelle tâche');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith('project-1', {
        title: 'Nouvelle tâche',
        assigneeId: undefined,
        dueDate: undefined,
      }),
    );
    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'task-new' }),
      expect.objectContaining({ id: 'task-old' }),
    ]);
    expect(screen.queryByPlaceholderText('Titre de la tâche')).not.toBeInTheDocument();
  });

  it("affiche un message d'erreur générique si la création échoue", async () => {
    const user = userEvent.setup();
    mockedCreate.mockRejectedValue(new Error('network down'));
    renderPanel({ tasks: [] });

    await user.click(screen.getByText('Ajouter une tâche'));
    await user.type(screen.getByPlaceholderText('Titre de la tâche'), 'Nouvelle tâche');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));

    expect(await screen.findByText('Impossible de créer la tâche.')).toBeInTheDocument();
  });
});
