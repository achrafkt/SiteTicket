import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Notification } from '@/types/notification';
import { useTicketStore } from '@/store/ticket-store';
import { NotificationsMenu } from './NotificationsMenu';

// NotificationsMenu reads/writes the store like TicketDetailsPanel.spec.tsx,
// and also calls next/navigation's useRouter directly, which must be mocked
// per web/AGENTS.md (this app pins a Next.js version with routing changes
// vs. training-data assumptions, so useRouter is stubbed rather than relying
// on any implicit App Router test harness).
const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'notif-1',
    type: 'TICKET_ASSIGNED',
    title: 'Ticket assigné',
    message: 'Un ticket vous a été assigné.',
    createdAt: '2026-01-01T00:00:00.000Z',
    read: false,
    target: null,
    ...overrides,
  };
}

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    notifications: [] as Notification[],
    markNotificationRead: vi.fn(),
    markAllNotificationsRead: vi.fn(),
    refreshNotifications: vi.fn(),
    setActiveTicketId: vi.fn(),
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  pushMock.mockReset();
  setupStore();
});

describe('NotificationsMenu — badge', () => {
  it('shows no badge when there are no unread notifications', () => {
    setupStore({ notifications: [makeNotification({ read: true })] });
    render(<NotificationsMenu />);

    expect(screen.queryByText('1')).not.toBeInTheDocument();
  });

  it('shows the unread count badge', () => {
    setupStore({
      notifications: [makeNotification({ id: 'n-1', read: false }), makeNotification({ id: 'n-2', read: false })],
    });
    render(<NotificationsMenu />);

    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('caps the badge at "9+" for more than 9 unread notifications', () => {
    const notifications = Array.from({ length: 10 }, (_, i) => makeNotification({ id: `n-${i}`, read: false }));
    setupStore({ notifications });
    render(<NotificationsMenu />);

    expect(screen.getByText('9+')).toBeInTheDocument();
  });
});

describe('NotificationsMenu — opening the menu', () => {
  it('shows the empty state when there are no notifications', async () => {
    const user = userEvent.setup();
    setupStore({ notifications: [] });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));

    expect(screen.getByText('Aucune notification pour le moment.')).toBeInTheDocument();
  });

  it('lists unread and read notifications under separate section labels', async () => {
    const user = userEvent.setup();
    setupStore({
      notifications: [
        makeNotification({ id: 'n-1', title: 'Non lue', read: false }),
        makeNotification({ id: 'n-2', title: 'Déjà lue', read: true }),
      ],
    });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));

    expect(screen.getByText('Non lues')).toBeInTheDocument();
    expect(screen.getByText('Précédentes')).toBeInTheDocument();
    expect(screen.getByText('Non lue')).toBeInTheDocument();
    expect(screen.getByText('Déjà lue')).toBeInTheDocument();
  });

  it('does not show section labels when all notifications share the same read state', async () => {
    const user = userEvent.setup();
    setupStore({ notifications: [makeNotification({ read: false })] });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));

    expect(screen.queryByText('Non lues')).not.toBeInTheDocument();
    expect(screen.queryByText('Précédentes')).not.toBeInTheDocument();
  });

  it('closes the menu when clicking outside', async () => {
    const user = userEvent.setup();
    setupStore({ notifications: [makeNotification()] });
    render(
      <div>
        <NotificationsMenu />
        <button type="button">Ailleurs</button>
      </div>,
    );

    await user.click(screen.getByTitle('Notifications'));
    expect(screen.queryByText('Aucune notification pour le moment.')).not.toBeInTheDocument();
    expect(screen.getByText('Ticket assigné')).toBeInTheDocument();

    await user.click(screen.getByText('Ailleurs'));
    expect(screen.queryByText('Ticket assigné')).not.toBeInTheDocument();
  });
});

describe('NotificationsMenu — marking as read', () => {
  it('marks all notifications as read via the "Tout marquer comme lu" button', async () => {
    const user = userEvent.setup();
    const { markAllNotificationsRead } = setupStore({
      notifications: [makeNotification({ read: false })],
    });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByText('Tout marquer comme lu'));

    expect(markAllNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it('hides "Tout marquer comme lu" when there are no unread notifications', async () => {
    const user = userEvent.setup();
    setupStore({ notifications: [makeNotification({ read: true })] });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));

    expect(screen.queryByText('Tout marquer comme lu')).not.toBeInTheDocument();
  });
});

describe('NotificationsMenu — opening a notification', () => {
  it('marks the notification read, closes the menu, and navigates for a ticket target', async () => {
    const user = userEvent.setup();
    const { markNotificationRead, setActiveTicketId } = setupStore({
      notifications: [
        makeNotification({
          id: 'n-1',
          title: 'Ticket assigné',
          target: { kind: 'ticket', ticketId: 'ticket-42', reference: 'T-42' },
        }),
      ],
    });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByText('Ticket assigné'));

    expect(markNotificationRead).toHaveBeenCalledWith('n-1');
    expect(pushMock).toHaveBeenCalledWith('/helpdesk');
    expect(setActiveTicketId).toHaveBeenCalledWith('ticket-42');
    expect(screen.queryByText('Aucune notification pour le moment.')).not.toBeInTheDocument();
    expect(screen.queryByText('Ticket assigné', { selector: 'span.truncate' })).not.toBeInTheDocument();
  });

  it('navigates to the project page for a project target', async () => {
    const user = userEvent.setup();
    const { setActiveTicketId } = setupStore({
      notifications: [
        makeNotification({
          id: 'n-2',
          type: 'PROJECT_MEMBER_ADDED',
          title: 'Nouveau membre',
          target: { kind: 'project', projectId: 'project-7', name: 'Chantier A' },
        }),
      ],
    });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByText('Nouveau membre'));

    expect(pushMock).toHaveBeenCalledWith('/projects/project-7');
    expect(setActiveTicketId).not.toHaveBeenCalled();
  });

  it('does not navigate when the notification has no target', async () => {
    const user = userEvent.setup();
    setupStore({ notifications: [makeNotification({ title: 'Sans cible', target: null })] });
    render(<NotificationsMenu />);

    await user.click(screen.getByTitle('Notifications'));
    await user.click(screen.getByText('Sans cible'));

    expect(pushMock).not.toHaveBeenCalled();
  });
});
