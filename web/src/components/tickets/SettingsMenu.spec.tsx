import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore } from '@/store/ticket-store';
import { clearStoredUser } from '@/lib/current-user';
import { getMe, updateProfile } from '@/lib/profile-api';
import { SettingsMenu } from './SettingsMenu';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/current-user', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/current-user')>()),
  clearStoredUser: vi.fn(),
}));

vi.mock('@/lib/profile-api', () => ({
  getMe: vi.fn(),
  updateProfile: vi.fn(),
}));

const mockedGetMe = vi.mocked(getMe);
const mockedUpdateProfile = vi.mocked(updateProfile);
const mockedClearStoredUser = vi.mocked(clearStoredUser);

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    currentUser: { name: 'Karim Tazi', roleName: 'MOA', roleCode: 'moa' },
    compactView: false,
    setCompactView: vi.fn(),
    resetSession: vi.fn(),
    ...overrides,
  };
  useTicketStore.setState(state as never);
  return state;
}

beforeEach(() => {
  pushMock.mockReset();
  mockedGetMe.mockReset();
  mockedUpdateProfile.mockReset();
  mockedClearStoredUser.mockReset();
  mockedGetMe.mockResolvedValue({ email_notifications_enabled: true } as never);
  localStorage.clear();
  setupStore();
});

async function openMenu() {
  const user = userEvent.setup();
  render(<SettingsMenu />);
  await user.click(screen.getByTitle('Réglages'));
  return user;
}

describe('SettingsMenu — opening the menu', () => {
  it('is closed by default', () => {
    render(<SettingsMenu />);

    expect(screen.queryByText('Profil')).not.toBeInTheDocument();
  });

  it('shows the current user name and role once opened', async () => {
    await openMenu();

    expect(await screen.findByText('Karim Tazi · MOA')).toBeInTheDocument();
  });

  it('closes the menu when clicking outside', async () => {
    const user = await openMenu();
    expect(screen.getByText('Profil')).toBeInTheDocument();

    await user.click(document.body);

    expect(screen.queryByText('Profil')).not.toBeInTheDocument();
  });
});

describe('SettingsMenu — email notification preference', () => {
  it('reflects the value fetched from getMe once loaded', async () => {
    mockedGetMe.mockResolvedValue({ email_notifications_enabled: true } as never);
    await openMenu();

    const toggle = await screen.findByRole('switch', { name: /Notifications par e-mail/ });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
  });

  it('defaults to unchecked when getMe fails', async () => {
    mockedGetMe.mockRejectedValue(new Error('network down'));
    await openMenu();

    const toggle = await screen.findByRole('switch', { name: /Notifications par e-mail/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('optimistically toggles and persists the change via updateProfile', async () => {
    mockedUpdateProfile.mockResolvedValue({ email_notifications_enabled: false } as never);
    const user = await openMenu();

    const toggle = await screen.findByRole('switch', { name: /Notifications par e-mail/ });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(mockedUpdateProfile).toHaveBeenCalledWith({ emailNotificationsEnabled: false });
  });

  it('reverts the toggle when updateProfile fails', async () => {
    mockedUpdateProfile.mockRejectedValue(new Error('network down'));
    const user = await openMenu();

    const toggle = await screen.findByRole('switch', { name: /Notifications par e-mail/ });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));

    await user.click(toggle);

    // The optimistic flip to false gets reverted once updateProfile rejects.
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
  });
});

describe('SettingsMenu — compact view preference', () => {
  it('calls setCompactView directly, without an API call', async () => {
    const state = setupStore({ compactView: false });
    const user = await openMenu();

    await user.click(screen.getByRole('switch', { name: /Vue compacte des tickets/ }));

    expect(state.setCompactView).toHaveBeenCalledWith(true);
    expect(mockedUpdateProfile).not.toHaveBeenCalled();
  });
});

describe('SettingsMenu — admin-only settings', () => {
  it('hides the Paramètres section for a non-admin role', async () => {
    setupStore({ currentUser: { name: 'Karim Tazi', roleName: 'MOA', roleCode: 'moa' } });
    await openMenu();

    expect(screen.queryByText('Utilisateurs')).not.toBeInTheDocument();
    expect(screen.queryByText('Chantiers')).not.toBeInTheDocument();
  });

  it('shows Utilisateurs/Chantiers and navigates for an admin role', async () => {
    setupStore({ currentUser: { name: 'Admin', roleName: 'Administrateur', roleCode: 'admin' } });
    const user = await openMenu();

    await user.click(screen.getByText('Utilisateurs'));
    expect(pushMock).toHaveBeenCalledWith('/settings/users');

    await user.click(screen.getByTitle('Réglages'));
    await user.click(screen.getByText('Chantiers'));
    expect(pushMock).toHaveBeenCalledWith('/settings/projects');
  });
});

describe('SettingsMenu — navigation actions', () => {
  it('navigates to /profile and closes the menu when clicking Profil', async () => {
    const user = await openMenu();

    await user.click(screen.getByText('Profil'));

    expect(pushMock).toHaveBeenCalledWith('/profile');
    expect(screen.queryByText('Profil')).not.toBeInTheDocument();
  });

  it('logs out: clears the token, clears the stored user, resets the session, and redirects to /login', async () => {
    localStorage.setItem('site-ticket-token', 'jwt-token');
    const state = setupStore();
    const user = await openMenu();

    await user.click(screen.getByText('Déconnexion'));

    expect(localStorage.getItem('site-ticket-token')).toBeNull();
    expect(mockedClearStoredUser).toHaveBeenCalledTimes(1);
    expect(state.resetSession).toHaveBeenCalledWith(null);
    expect(pushMock).toHaveBeenCalledWith('/login');
    expect(screen.queryByText('Déconnexion')).not.toBeInTheDocument();
  });
});
