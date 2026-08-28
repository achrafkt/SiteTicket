import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useTicketStore } from '@/store/ticket-store';
import LoginPage from './page';

// next/navigation's useRouter must be mocked per web/AGENTS.md — this app
// pins a Next.js version whose routing APIs differ from training-data
// assumptions, so the router is stubbed rather than relying on any implicit
// App Router test harness (same approach as AppHeader.spec.tsx).
const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

function loginResponse(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const { ok = true, status = 200 } = init;
  return { ok, status, json: () => Promise.resolve(body) };
}

async function fillAndSubmit(email = 'jean@example.com', password = 'secret') {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
}

describe('LoginPage', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    pushMock.mockReset();
    localStorage.clear();
    useTicketStore.setState({ resetSession: vi.fn() });
  });

  it('logs in, stores the session and redirects to the helpdesk', async () => {
    fetchMock.mockResolvedValue(
      loginResponse({
        accessToken: 'token-123',
        user: {
          id: 'user-1',
          email: 'jean@example.com',
          first_name: 'Jean',
          last_name: 'Dupont',
          role: { code: 'chef_chantier', name: 'Chef de chantier' },
        },
      }),
    );

    render(<LoginPage />);
    await fillAndSubmit();

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/helpdesk'));

    expect(localStorage.getItem('site-ticket-token')).toBe('token-123');
    expect(useTicketStore.getState().resetSession).toHaveBeenCalled();
  });

  it('shows the server error message when login fails', async () => {
    fetchMock.mockResolvedValue(loginResponse({ message: 'Identifiants invalides' }, { ok: false, status: 401 }));

    render(<LoginPage />);
    await fillAndSubmit();

    expect(await screen.findByText('Identifiants invalides')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('falls back to a generic error message when the network call rejects', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    render(<LoginPage />);
    await fillAndSubmit();

    expect(await screen.findByText('network down')).toBeInTheDocument();
  });

  it('toggles password visibility', () => {
    render(<LoginPage />);
    const passwordInput = screen.getByLabelText('Mot de passe') as HTMLInputElement;
    expect(passwordInput.type).toBe('password');

    fireEvent.click(screen.getByTitle('Afficher le mot de passe'));
    expect(passwordInput.type).toBe('text');

    fireEvent.click(screen.getByTitle('Masquer le mot de passe'));
    expect(passwordInput.type).toBe('password');
  });
});
