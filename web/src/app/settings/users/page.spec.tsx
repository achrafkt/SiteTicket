import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { useTicketStore } from '@/store/ticket-store';
import { makePerson } from '@/test-utils/fixtures';
import type { ApiAdminUser, ApiRole } from '@/lib/admin-api';
import {
  createAdminUser,
  deleteAdminUser,
  getAdminUsers,
  getRoles,
  resetAdminUserPassword,
  updateAdminUser,
} from '@/lib/admin-api';
import UsersSettingsPage from './page';

// UsersSettingsPage (and the CreateUserPanel/ResetPasswordPanel it opens) talk
// to lib/admin-api.ts directly (getAdminUsers/getRoles/updateAdminUser/
// deleteAdminUser/createAdminUser/resetAdminUserPassword), so that module is
// mocked here instead of hitting the network, mirroring ProjectMembersPanel.spec.tsx's
// approach to the same module.
vi.mock('@/lib/admin-api', () => ({
  getAdminUsers: vi.fn(),
  getRoles: vi.fn(),
  updateAdminUser: vi.fn(),
  deleteAdminUser: vi.fn(),
  createAdminUser: vi.fn(),
  resetAdminUserPassword: vi.fn(),
}));

const mockedGetUsers = vi.mocked(getAdminUsers);
const mockedGetRoles = vi.mocked(getRoles);
const mockedUpdateUser = vi.mocked(updateAdminUser);
const mockedDeleteUser = vi.mocked(deleteAdminUser);
const mockedCreateUser = vi.mocked(createAdminUser);
const mockedResetPassword = vi.mocked(resetAdminUserPassword);

const roles: ApiRole[] = [
  { id: 'role-admin', code: 'admin', name: 'Admin', description: null },
  { id: 'role-moe', code: 'moe', name: 'MOE', description: null },
];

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
    role: { id: 'role-moe', code: 'moe', name: 'MOE' },
    ...overrides,
  };
}

beforeEach(() => {
  mockedGetUsers.mockReset().mockResolvedValue([makeUser()]);
  mockedGetRoles.mockReset().mockResolvedValue(roles);
  mockedUpdateUser.mockReset().mockResolvedValue(makeUser());
  mockedDeleteUser.mockReset().mockResolvedValue({ success: true });
  mockedCreateUser.mockReset().mockResolvedValue(makeUser());
  mockedResetPassword.mockReset().mockResolvedValue({ success: true });
  useTicketStore.setState({ currentUser: makePerson({ id: 'me', roleCode: 'admin' }) });
});

describe('UsersSettingsPage — loading', () => {
  it('shows a loading indicator while users and roles load', () => {
    mockedGetUsers.mockReturnValue(new Promise(() => {}));
    mockedGetRoles.mockReturnValue(new Promise(() => {}));
    render(<UsersSettingsPage />);

    expect(screen.getByText('Chargement...')).toBeInTheDocument();
  });

  it('shows the API error message when loading fails, with a retry button', async () => {
    const user = userEvent.setup();
    mockedGetUsers.mockRejectedValueOnce(new ApiError('Accès refusé.', 403));
    render(<UsersSettingsPage />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();

    mockedGetUsers.mockResolvedValue([makeUser()]);
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByText('Alice Martin')).toBeInTheDocument();
  });

  it('shows a generic error message for a non-ApiError load failure', async () => {
    mockedGetUsers.mockRejectedValue(new Error('network down'));
    render(<UsersSettingsPage />);

    expect(await screen.findByText('Impossible de charger les utilisateurs.')).toBeInTheDocument();
  });
});

describe('UsersSettingsPage — user list', () => {
  it('lists loaded users with their email, role and status', async () => {
    mockedGetUsers.mockResolvedValue([
      makeUser(),
      makeUser({ id: 'user-2', first_name: 'Bob', last_name: 'Durand', email: 'bob@example.com', is_active: false }),
    ]);
    render(<UsersSettingsPage />);

    expect(await screen.findByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText('Bob Durand')).toBeInTheDocument();
    expect(screen.getByText('Actif')).toBeInTheDocument();
    expect(screen.getByText('Inactif')).toBeInTheDocument();
  });

  it('shows an empty state when there are no users', async () => {
    mockedGetUsers.mockResolvedValue([]);
    render(<UsersSettingsPage />);

    expect(await screen.findByText('Aucun utilisateur.')).toBeInTheDocument();
  });

  it('marks the current user\'s own row with "(vous)"', async () => {
    mockedGetUsers.mockResolvedValue([makeUser({ id: 'me', role: { id: 'role-admin', code: 'admin', name: 'Admin' } })]);
    render(<UsersSettingsPage />);

    expect(await screen.findByText('(vous)')).toBeInTheDocument();
  });
});

describe('UsersSettingsPage — changing a role', () => {
  it('changes the role and calls updateAdminUser', async () => {
    const user = userEvent.setup();
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByText('MOE'));
    await user.click(screen.getByText('Admin'));

    await waitFor(() => expect(mockedUpdateUser).toHaveBeenCalledWith('user-1', { roleId: 'role-admin' }));
  });

  it('reverts the optimistic update and shows an error when the API call fails', async () => {
    const user = userEvent.setup();
    mockedUpdateUser.mockRejectedValue(new ApiError('Rôle invalide.', 422));
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByText('MOE'));
    await user.click(screen.getByText('Admin'));

    expect(await screen.findByText('Rôle invalide.')).toBeInTheDocument();
    expect(screen.getByText('MOE')).toBeInTheDocument();
  });

  it('disables the role dropdown for the current user\'s own admin row', async () => {
    mockedGetUsers.mockResolvedValue([makeUser({ id: 'me', role: { id: 'role-admin', code: 'admin', name: 'Admin' } })]);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    expect(screen.getByText('Admin').closest('button')).toBeDisabled();
  });

  it('disables the role dropdown for the last active admin', async () => {
    mockedGetUsers.mockResolvedValue([
      makeUser({ id: 'user-admin', role: { id: 'role-admin', code: 'admin', name: 'Admin' } }),
      makeUser({ id: 'user-2', first_name: 'Bob', last_name: 'Durand' }),
    ]);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    expect(screen.getByText('Admin').closest('button')).toBeDisabled();
  });

  it('leaves the role dropdown enabled for a non-last active admin', async () => {
    mockedGetUsers.mockResolvedValue([
      makeUser({ id: 'user-admin-1', role: { id: 'role-admin', code: 'admin', name: 'Admin' } }),
      makeUser({ id: 'user-admin-2', first_name: 'Bob', last_name: 'Durand', role: { id: 'role-admin', code: 'admin', name: 'Admin' } }),
    ]);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    const adminButtons = screen.getAllByText('Admin').map((el) => el.closest('button'));
    expect(adminButtons.every((button) => !button?.disabled)).toBe(true);
  });
});

describe('UsersSettingsPage — toggling active status', () => {
  it('toggles a user from active to inactive and calls updateAdminUser', async () => {
    const user = userEvent.setup();
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByRole('button', { name: /Actif/ }));

    await waitFor(() => expect(mockedUpdateUser).toHaveBeenCalledWith('user-1', { isActive: false }));
    expect(await screen.findByRole('button', { name: /Inactif/ })).toBeInTheDocument();
  });

  it('reverts and shows an error when toggling status fails', async () => {
    const user = userEvent.setup();
    mockedUpdateUser.mockRejectedValue(new ApiError('Action impossible.', 403));
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByRole('button', { name: /Actif/ }));

    expect(await screen.findByText('Action impossible.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Actif/ })).toBeInTheDocument();
  });

  it('disables the status toggle for the last active admin', async () => {
    mockedGetUsers.mockResolvedValue([makeUser({ id: 'user-admin', role: { id: 'role-admin', code: 'admin', name: 'Admin' } })]);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    expect(screen.getByRole('button', { name: /Actif/ })).toBeDisabled();
  });
});

describe('UsersSettingsPage — deleting a user', () => {
  it('deletes the user after confirmation', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    await waitFor(() => expect(mockedDeleteUser).toHaveBeenCalledWith('user-1'));
    await waitFor(() => expect(screen.queryByText('Alice Martin')).not.toBeInTheDocument());
  });

  it('does nothing when the confirmation dialog is dismissed', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    expect(mockedDeleteUser).not.toHaveBeenCalled();
  });

  it('shows an error message when deletion fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockedDeleteUser.mockRejectedValue(new ApiError('Suppression impossible.', 500));
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-trash-2')!.closest('button')!);

    expect(await screen.findByText('Suppression impossible.')).toBeInTheDocument();
  });

  it('disables the delete button for the current user\'s own row', async () => {
    mockedGetUsers.mockResolvedValue([makeUser({ id: 'me', role: { id: 'role-admin', code: 'admin', name: 'Admin' } })]);
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    expect(document.querySelector('svg.lucide-trash-2')!.closest('button')).toBeDisabled();
  });
});

describe('UsersSettingsPage — creating a user', () => {
  it('opens the create-user panel and closes it', async () => {
    const user = userEvent.setup();
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByRole('button', { name: 'Nouvel utilisateur' }));
    expect(screen.getByText('Nouvel utilisateur', { selector: 'h2' })).toBeInTheDocument();

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(screen.queryByText('Nouvel utilisateur', { selector: 'h2' })).not.toBeInTheDocument();
  });

  it('adds a newly created user to the top of the list', async () => {
    const user = userEvent.setup();
    mockedCreateUser.mockResolvedValue(makeUser({ id: 'user-new', first_name: 'Carla', last_name: 'Petit' }));
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByRole('button', { name: 'Nouvel utilisateur' }));
    // firstName, lastName and email are the panel's plain text inputs (in DOM
    // order); the password field is pre-generated and excluded from the
    // "textbox" role, phone is left empty since it's optional.
    const [firstName, lastName, email] = screen.getAllByRole('textbox');
    await user.type(firstName, 'Carla');
    await user.type(lastName, 'Petit');
    await user.type(email, 'carla@example.com');
    await user.click(screen.getByRole('button', { name: 'Créer le compte' }));

    expect(await screen.findByText('Carla Petit')).toBeInTheDocument();
    expect(screen.queryByText('Nouvel utilisateur', { selector: 'h2' })).not.toBeInTheDocument();
  });

  it('regenerates the temporary password and reports a clipboard failure', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(screen.getByRole('button', { name: 'Nouvel utilisateur' }));
    const passwordInput = screen.getByTitle('Copier').closest('div')!.querySelector('input')!;
    const initialPassword = passwordInput.value;

    await user.click(screen.getByTitle('Régénérer'));
    expect(passwordInput.value).not.toBe(initialPassword);

    await user.click(screen.getByTitle('Copier'));
    expect(
      await screen.findByText('Impossible de copier le mot de passe dans le presse-papiers.'),
    ).toBeInTheDocument();
  });
});

describe('UsersSettingsPage — resetting a password', () => {
  it('opens the reset-password panel for a user and closes it', async () => {
    const user = userEvent.setup();
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-key-round')!.closest('button')!);
    expect(screen.getByText('Réinitialiser le mot de passe', { selector: 'h2' })).toBeInTheDocument();

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(screen.queryByText('Réinitialiser le mot de passe', { selector: 'h2' })).not.toBeInTheDocument();
  });

  it('resets the password with the pre-generated value', async () => {
    const user = userEvent.setup();
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-key-round')!.closest('button')!);
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }));

    await waitFor(() => expect(mockedResetPassword).toHaveBeenCalledTimes(1));
    expect(mockedResetPassword).toHaveBeenCalledWith('user-1', expect.any(String));
    expect(await screen.findByText('Mot de passe réinitialisé.')).toBeInTheDocument();
  });

  it('shows an error message when the reset fails', async () => {
    const user = userEvent.setup();
    mockedResetPassword.mockRejectedValue(new ApiError('Action impossible.', 403));
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-key-round')!.closest('button')!);
    await user.click(screen.getByRole('button', { name: 'Réinitialiser' }));

    expect(await screen.findByText('Action impossible.')).toBeInTheDocument();
  });

  it('regenerates the temporary password and reports a clipboard failure', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    render(<UsersSettingsPage />);
    await screen.findByText('Alice Martin');

    await user.click(document.querySelector('svg.lucide-key-round')!.closest('button')!);
    const passwordInput = screen.getByTitle('Copier').closest('div')!.querySelector('input')!;
    const initialPassword = passwordInput.value;

    await user.click(screen.getByTitle('Régénérer'));
    expect(passwordInput.value).not.toBe(initialPassword);

    await user.click(screen.getByTitle('Copier'));
    expect(
      await screen.findByText('Impossible de copier le mot de passe dans le presse-papiers.'),
    ).toBeInTheDocument();
  });
});
