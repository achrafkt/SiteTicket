import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { useTicketStore } from '@/store/ticket-store';
import type { ApiProfileUser } from '@/lib/profile-api';
import {
  changePassword,
  getMe,
  removeAvatar,
  updateProfile,
  uploadAvatar,
} from '@/lib/profile-api';
import ProfilePage from './page';

// ProfilePage talks to lib/profile-api.ts (getMe/updateProfile/uploadAvatar/
// removeAvatar/changePassword), so that module is mocked here instead of
// hitting the network, mirroring ProjectHubFormPanel.spec.tsx. The store's
// setCurrentUser and lib/current-user's storeUser are left real (they just
// write to Zustand state / localStorage, cheap to let run for real).
vi.mock('@/lib/profile-api', () => ({
  getMe: vi.fn(),
  updateProfile: vi.fn(),
  uploadAvatar: vi.fn(),
  removeAvatar: vi.fn(),
  changePassword: vi.fn(),
}));

const mockedGetMe = vi.mocked(getMe);
const mockedUpdateProfile = vi.mocked(updateProfile);
const mockedUploadAvatar = vi.mocked(uploadAvatar);
const mockedRemoveAvatar = vi.mocked(removeAvatar);
const mockedChangePassword = vi.mocked(changePassword);

const baseUser: ApiProfileUser = {
  id: 'user-1',
  first_name: 'Amina',
  last_name: 'Benali',
  email: 'amina.benali@example.com',
  role: { code: 'admin', name: 'Admin' },
  phone: null,
  avatar_url: null,
  is_active: true,
  email_notifications_enabled: true,
  last_login_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  mockedGetMe.mockReset().mockResolvedValue({ ...baseUser });
  mockedUpdateProfile.mockReset().mockResolvedValue({ ...baseUser });
  mockedUploadAvatar.mockReset().mockResolvedValue({ ...baseUser, avatar_url: '/avatars/new.png' });
  mockedRemoveAvatar.mockReset().mockResolvedValue({ ...baseUser, avatar_url: null });
  mockedChangePassword.mockReset().mockResolvedValue({ success: true });

  // Avoid noisy jsdom "not implemented" errors from object URL APIs used by
  // the avatar preview flow.
  URL.createObjectURL = vi.fn(() => 'blob:preview-url');
  URL.revokeObjectURL = vi.fn();
});

describe('ProfilePage — loading', () => {
  it('shows a loading state, then the profile form once loaded', async () => {
    render(<ProfilePage />);
    expect(screen.getByText('Chargement du profil...')).toBeInTheDocument();

    expect(await screen.findByText('Mon profil')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Amina')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Benali')).toBeInTheDocument();
    expect(screen.getByDisplayValue('amina.benali@example.com')).toBeInTheDocument();
  });

  it('shows the API error message when loading fails', async () => {
    mockedGetMe.mockRejectedValue(new ApiError('Session expirée.', 401));
    render(<ProfilePage />);

    expect(await screen.findByText('Session expirée.')).toBeInTheDocument();
  });

  it('shows a generic error for a non-ApiError load failure', async () => {
    mockedGetMe.mockRejectedValue(new Error('network down'));
    render(<ProfilePage />);

    expect(await screen.findByText('Impossible de charger le profil.')).toBeInTheDocument();
  });
});

describe('ProfilePage — editing profile info', () => {
  it('saves updated first name, last name and email, then shows a success message', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const firstNameInput = screen.getByDisplayValue('Amina');
    await user.clear(firstNameInput);
    await user.type(firstNameInput, 'Sara');

    mockedUpdateProfile.mockResolvedValue({ ...baseUser, first_name: 'Sara' });
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(mockedUpdateProfile).toHaveBeenCalledWith({
      firstName: 'Sara',
      lastName: 'Benali',
      email: 'amina.benali@example.com',
    });
    expect(await screen.findByText('Profil mis à jour.')).toBeInTheDocument();
  });

  it('disables the save button when a required field is emptied', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const firstNameInput = screen.getByDisplayValue('Amina');
    await user.clear(firstNameInput);

    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  });

  it('shows the API error message when saving the profile fails', async () => {
    const user = userEvent.setup();
    mockedUpdateProfile.mockRejectedValue(new ApiError('E-mail déjà utilisé.', 409));
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(await screen.findByText('E-mail déjà utilisé.')).toBeInTheDocument();
  });

  it('syncs the ticket store current user after a successful save', async () => {
    const user = userEvent.setup();
    mockedUpdateProfile.mockResolvedValue({ ...baseUser, first_name: 'Sara' });
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await screen.findByText('Profil mis à jour.');

    expect(useTicketStore.getState().currentUser?.name).toContain('Sara');
  });
});

describe('ProfilePage — avatar upload', () => {
  function pngFile(name = 'photo.png', size = 1024, type = 'image/png') {
    const file = new File([new Uint8Array(size)], name, { type });
    return file;
  }

  it('rejects a file with an invalid MIME type', async () => {
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    // userEvent.upload() filters candidates against the input's `accept`
    // attribute, so a mismatched MIME type never reaches the change handler.
    // Firing the change event directly lets us exercise the component's own
    // MIME-type validation instead.
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = pngFile('doc.pdf', 100, 'application/pdf');
    fireEvent.change(input, { target: { files: [badFile] } });

    expect(screen.getByText('Types acceptés : JPEG, PNG ou WebP.')).toBeInTheDocument();
    expect(mockedUploadAvatar).not.toHaveBeenCalled();
  });

  it('rejects a file over the 2 Mo size limit', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const bigFile = pngFile('big.png', 3 * 1024 * 1024);
    await user.upload(input, bigFile);

    expect(screen.getByText('Taille maximale : 2 Mo.')).toBeInTheDocument();
    expect(mockedUploadAvatar).not.toHaveBeenCalled();
  });

  it('uploads a valid avatar file after confirmation', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, pngFile());

    await user.click(screen.getByRole('button', { name: 'Confirmer' }));

    expect(mockedUploadAvatar).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirmer' })).not.toBeInTheDocument());
  });

  it('cancels the pending avatar preview without uploading', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, pngFile());
    expect(screen.getByRole('button', { name: 'Confirmer' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Annuler' }));

    expect(mockedUploadAvatar).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirmer' })).not.toBeInTheDocument();
  });

  it('shows the API error message when the avatar upload fails', async () => {
    const user = userEvent.setup();
    mockedUploadAvatar.mockRejectedValue(new ApiError('Fichier invalide.', 422));
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, pngFile());
    await user.click(screen.getByRole('button', { name: 'Confirmer' }));

    expect(await screen.findByText('Fichier invalide.')).toBeInTheDocument();
  });
});

describe('ProfilePage — avatar removal', () => {
  it('shows a "Retirer" button only when an avatar is set, and removes it on click', async () => {
    const user = userEvent.setup();
    mockedGetMe.mockResolvedValue({ ...baseUser, avatar_url: '/avatars/current.png' });
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const removeButton = screen.getByRole('button', { name: /Retirer/ });
    await user.click(removeButton);

    expect(mockedRemoveAvatar).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument());
  });

  it('shows the API error message when removing the avatar fails', async () => {
    const user = userEvent.setup();
    mockedGetMe.mockResolvedValue({ ...baseUser, avatar_url: '/avatars/current.png' });
    mockedRemoveAvatar.mockRejectedValue(new ApiError('Suppression impossible.', 500));
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    await user.click(screen.getByRole('button', { name: /Retirer/ }));

    expect(await screen.findByText('Suppression impossible.')).toBeInTheDocument();
  });
});

describe('ProfilePage — change password', () => {
  it('rejects a new password shorter than 8 characters', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const passwordInputs = document.querySelectorAll('input[type="password"]');
    await user.type(passwordInputs[0], 'oldpass1');
    await user.type(passwordInputs[1], 'short');
    await user.type(passwordInputs[2], 'short');

    await user.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));

    expect(
      screen.getByText('Le nouveau mot de passe doit contenir au moins 8 caractères.'),
    ).toBeInTheDocument();
    expect(mockedChangePassword).not.toHaveBeenCalled();
  });

  it('rejects a confirmation that does not match the new password', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const passwordInputs = document.querySelectorAll('input[type="password"]');
    await user.type(passwordInputs[0], 'oldpass1');
    await user.type(passwordInputs[1], 'newpassword1');
    await user.type(passwordInputs[2], 'different1');

    await user.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));

    expect(
      screen.getByText('La confirmation ne correspond pas au nouveau mot de passe.'),
    ).toBeInTheDocument();
    expect(mockedChangePassword).not.toHaveBeenCalled();
  });

  it('submits a valid password change and shows a success message, clearing the fields', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const passwordInputs = document.querySelectorAll('input[type="password"]') as NodeListOf<HTMLInputElement>;
    await user.type(passwordInputs[0], 'oldpass1');
    await user.type(passwordInputs[1], 'newpassword1');
    await user.type(passwordInputs[2], 'newpassword1');

    await user.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));

    expect(mockedChangePassword).toHaveBeenCalledWith({
      currentPassword: 'oldpass1',
      newPassword: 'newpassword1',
    });
    expect(await screen.findByText('Mot de passe modifié.')).toBeInTheDocument();
    expect(passwordInputs[0].value).toBe('');
    expect(passwordInputs[1].value).toBe('');
    expect(passwordInputs[2].value).toBe('');
  });

  it('shows the API error message when the password change fails', async () => {
    const user = userEvent.setup();
    mockedChangePassword.mockRejectedValue(new ApiError('Mot de passe actuel incorrect.', 401));
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const passwordInputs = document.querySelectorAll('input[type="password"]');
    await user.type(passwordInputs[0], 'wrongpass');
    await user.type(passwordInputs[1], 'newpassword1');
    await user.type(passwordInputs[2], 'newpassword1');

    await user.click(screen.getByRole('button', { name: 'Modifier le mot de passe' }));

    expect(await screen.findByText('Mot de passe actuel incorrect.')).toBeInTheDocument();
  });

  it('disables the submit button until all three password fields are filled', async () => {
    const user = userEvent.setup();
    render(<ProfilePage />);
    await screen.findByText('Mon profil');

    const submit = screen.getByRole('button', { name: 'Modifier le mot de passe' });
    expect(submit).toBeDisabled();

    const passwordInputs = document.querySelectorAll('input[type="password"]');
    await user.type(passwordInputs[0], 'oldpass1');
    expect(submit).toBeDisabled();
    await user.type(passwordInputs[1], 'newpassword1');
    expect(submit).toBeDisabled();
    await user.type(passwordInputs[2], 'newpassword1');
    expect(submit).toBeEnabled();
  });
});
