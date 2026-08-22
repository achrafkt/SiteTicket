import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import {
  addProjectMember,
  getAdminUsers,
  getProjectMembers,
  removeProjectMember,
  type ApiAdminUser,
  type ApiProjectMember,
} from '@/lib/admin-api';
import { ProjectMembersPanel } from './ProjectMembersPanel';

// ProjectMembersPanel talks to lib/admin-api.ts directly (getProjectMembers,
// getAdminUsers, addProjectMember, removeProjectMember), so that module is
// mocked here, mirroring how ProjectHubFormPanel.spec.tsx stubs its API module.
vi.mock('@/lib/admin-api', () => ({
  getProjectMembers: vi.fn(),
  getAdminUsers: vi.fn(),
  addProjectMember: vi.fn(),
  removeProjectMember: vi.fn(),
}));

const mockedGetMembers = vi.mocked(getProjectMembers);
const mockedGetUsers = vi.mocked(getAdminUsers);
const mockedAdd = vi.mocked(addProjectMember);
const mockedRemove = vi.mocked(removeProjectMember);

function makeUser(overrides: Partial<ApiAdminUser> = {}): ApiAdminUser {
  return {
    id: 'user-1',
    first_name: 'Alice',
    last_name: 'Martin',
    email: 'alice@example.com',
    phone: null,
    avatar_url: null,
    is_active: true,
    last_login_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    role: { id: 'role-1', code: 'moe', name: 'MOE' },
    ...overrides,
  };
}

function makeMember(overrides: Partial<ApiProjectMember> = {}): ApiProjectMember {
  return {
    id: 'member-1',
    role_on_project: null,
    added_at: '2026-01-01T00:00:00.000Z',
    user: {
      id: 'user-1',
      first_name: 'Alice',
      last_name: 'Martin',
      email: 'alice@example.com',
      avatar_url: null,
      role: { code: 'moe', name: 'MOE' },
    },
    ...overrides,
  };
}

function renderPanel(onClose = vi.fn(), onMemberCountChange = vi.fn()) {
  render(
    <ProjectMembersPanel
      projectId="project-1"
      projectName="Résidence Les Terrasses"
      onClose={onClose}
      onMemberCountChange={onMemberCountChange}
    />,
  );
  return { onClose, onMemberCountChange };
}

beforeEach(() => {
  mockedGetMembers.mockReset();
  mockedGetUsers.mockReset();
  mockedAdd.mockReset();
  mockedRemove.mockReset();
});

describe('ProjectMembersPanel — loading', () => {
  it('shows a loading indicator while members and users load', () => {
    mockedGetMembers.mockReturnValue(new Promise(() => {}));
    mockedGetUsers.mockReturnValue(new Promise(() => {}));
    renderPanel();

    expect(screen.getByText('Chargement...')).toBeInTheDocument();
  });

  it('shows an error message when loading fails', async () => {
    mockedGetMembers.mockRejectedValue(new ApiError('Accès refusé.', 403));
    mockedGetUsers.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();
  });

  it('shows a generic error message for a non-ApiError load failure', async () => {
    mockedGetMembers.mockRejectedValue(new Error('network down'));
    mockedGetUsers.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByText('Impossible de charger les membres.')).toBeInTheDocument();
  });
});

describe('ProjectMembersPanel — member list', () => {
  it('lists loaded members and reports the count via onMemberCountChange', async () => {
    const members = [makeMember(), makeMember({ id: 'member-2', user: { ...makeMember().user, id: 'user-2', first_name: 'Bob', last_name: 'Durand' } })];
    mockedGetMembers.mockResolvedValue(members);
    mockedGetUsers.mockResolvedValue([]);
    const { onMemberCountChange } = renderPanel();

    expect(await screen.findByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('Bob Durand')).toBeInTheDocument();
    expect(screen.getByText('Accès accordé (2)')).toBeInTheDocument();
    expect(onMemberCountChange).toHaveBeenCalledWith(2);
  });

  it('shows an empty state when there are no members', async () => {
    mockedGetMembers.mockResolvedValue([]);
    mockedGetUsers.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByText(/Aucun membre/)).toBeInTheDocument();
    expect(screen.getByText('Accès accordé (0)')).toBeInTheDocument();
  });

  it('shows the role and role-on-project label for each member', async () => {
    mockedGetMembers.mockResolvedValue([makeMember({ role_on_project: 'Chef de chantier' })]);
    mockedGetUsers.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByText('MOE · Chef de chantier')).toBeInTheDocument();
  });
});

describe('ProjectMembersPanel — adding a member', () => {
  it('only offers users who are not already members in the dropdown', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([makeMember({ user: { ...makeMember().user, id: 'user-1' } })]);
    mockedGetUsers.mockResolvedValue([makeUser({ id: 'user-1' }), makeUser({ id: 'user-2', first_name: 'Carla', last_name: 'Petit' })]);
    renderPanel();

    await screen.findByText('Alice Martin');
    await user.click(screen.getByText('Choisir un utilisateur'));

    expect(screen.getByText('Carla Petit')).toBeInTheDocument();
    expect(screen.queryByText('Alice Martin', { selector: 'span.font-medium' })).not.toBeInTheDocument();
  });

  it('disables the add button until a user is selected', async () => {
    mockedGetMembers.mockResolvedValue([]);
    mockedGetUsers.mockResolvedValue([makeUser()]);
    renderPanel();

    await screen.findByText('Choisir un utilisateur');
    expect(screen.getByRole('button', { name: /Ajouter au chantier/ })).toBeDisabled();
  });

  it('adds the selected user with the optional role and refreshes the list', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([]);
    mockedGetUsers.mockResolvedValue([makeUser()]);
    const newMember = makeMember();
    mockedAdd.mockResolvedValue(newMember);
    const { onMemberCountChange } = renderPanel();

    await screen.findByText('Choisir un utilisateur');
    await user.click(screen.getByText('Choisir un utilisateur'));
    await user.click(screen.getByText('Alice Martin'));
    await user.type(screen.getByPlaceholderText('Rôle sur le chantier (optionnel)'), 'Chef de chantier');
    await user.click(screen.getByRole('button', { name: /Ajouter au chantier/ }));

    await waitFor(() =>
      expect(mockedAdd).toHaveBeenCalledWith('project-1', { userId: 'user-1', roleOnProject: 'Chef de chantier' }),
    );
    expect(onMemberCountChange).toHaveBeenCalledWith(1);
  });

  it('shows an error message when adding a member fails', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([]);
    mockedGetUsers.mockResolvedValue([makeUser()]);
    mockedAdd.mockRejectedValue(new ApiError('Utilisateur déjà membre.', 409));
    renderPanel();

    await screen.findByText('Choisir un utilisateur');
    await user.click(screen.getByText('Choisir un utilisateur'));
    await user.click(screen.getByText('Alice Martin'));
    await user.click(screen.getByRole('button', { name: /Ajouter au chantier/ }));

    expect(await screen.findByText('Utilisateur déjà membre.')).toBeInTheDocument();
  });
});

describe('ProjectMembersPanel — removing a member', () => {
  it('removes a member and updates the list and count', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([makeMember()]);
    mockedGetUsers.mockResolvedValue([]);
    mockedRemove.mockResolvedValue({ success: true });
    const { onMemberCountChange } = renderPanel();

    await screen.findByText('Alice Martin');
    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    await waitFor(() => expect(mockedRemove).toHaveBeenCalledWith('project-1', 'user-1'));
    await waitFor(() => expect(screen.queryByText('Alice Martin')).not.toBeInTheDocument());
    expect(onMemberCountChange).toHaveBeenCalledWith(0);
  });

  it('shows an error message when removal fails', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([makeMember()]);
    mockedGetUsers.mockResolvedValue([]);
    mockedRemove.mockRejectedValue(new ApiError('Impossible de retirer cet utilisateur.', 403));
    renderPanel();

    await screen.findByText('Alice Martin');
    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    expect(await screen.findByText('Impossible de retirer cet utilisateur.')).toBeInTheDocument();
  });
});

describe('ProjectMembersPanel — closing', () => {
  it('calls onClose when clicking the close (X) button', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([]);
    mockedGetUsers.mockResolvedValue([]);
    const { onClose } = renderPanel();

    await screen.findByText(/Aucun membre/);
    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when clicking the backdrop, but not when clicking inside the panel', async () => {
    const user = userEvent.setup();
    mockedGetMembers.mockResolvedValue([]);
    mockedGetUsers.mockResolvedValue([]);
    const { onClose } = renderPanel();

    await screen.findByText(/Aucun membre/);
    await user.click(screen.getByText('Membres du chantier'));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(document.querySelector('.fixed.inset-0')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
