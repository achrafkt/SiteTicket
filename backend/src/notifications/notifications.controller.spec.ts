import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

// Thin delegation layer over NotificationsService.
describe('NotificationsController', () => {
  let service: jest.Mocked<NotificationsService>;
  let controller: NotificationsController;

  const user: AuthenticatedUser = {
    sub: 'user-1',
    email: 'user@example.com',
    role: 'chef_chantier',
  };

  beforeEach(() => {
    service = {
      findForUser: jest.fn(),
      countUnread: jest.fn(),
      markRead: jest.fn(),
      markAllRead: jest.fn(),
    } as unknown as jest.Mocked<NotificationsService>;

    controller = new NotificationsController(service);
  });

  it('findAll delegates to the service with the user id and query', () => {
    const query = { unreadOnly: true } as never;
    service.findForUser.mockReturnValue(['notif'] as never);

    const result = controller.findAll(query, user);

    expect(service.findForUser).toHaveBeenCalledWith('user-1', query);
    expect(result).toEqual(['notif']);
  });

  it('unreadCount delegates to the service with the user id', () => {
    service.countUnread.mockReturnValue(3 as never);

    const result = controller.unreadCount(user);

    expect(service.countUnread).toHaveBeenCalledWith('user-1');
    expect(result).toEqual(3);
  });

  it('markRead delegates to the service with the notification id and user id', () => {
    service.markRead.mockReturnValue({ success: true } as never);

    const result = controller.markRead('notif-1', user);

    expect(service.markRead).toHaveBeenCalledWith('notif-1', 'user-1');
    expect(result).toEqual({ success: true });
  });

  it('markAllRead delegates to the service with the user id', () => {
    service.markAllRead.mockReturnValue({ success: true } as never);

    const result = controller.markAllRead(user);

    expect(service.markAllRead).toHaveBeenCalledWith('user-1');
    expect(result).toEqual({ success: true });
  });
});
