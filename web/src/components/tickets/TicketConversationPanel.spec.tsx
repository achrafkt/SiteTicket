import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Person, Ticket, TicketMessage } from '@/types/ticket';
import { makePerson, makeTicket } from '@/test-utils/fixtures';
import { useTicketStore } from '@/store/ticket-store';
import { TicketConversationPanel } from './TicketConversationPanel';

// TicketConversationPanel talks only to the Zustand store (not lib/api.ts
// directly), so its async actions are stubbed here rather than mocking a
// network layer — the same approach as TicketDetailsPanel.spec.tsx.
//
// Two dependencies outside the store are mocked wholesale:
// - useTicketCollaboration: a socket.io-backed hook: not relevant here, and
//   socket.io-client would try to open a real connection under jsdom.
// - getProjectMembers (lib/admin-api): a real network call used only to
//   populate the @mention candidate list.
//
// NOT covered here (documented rather than chased): the rich-text toolbar
// (bold/italic/underline, link/template/macro insertion, inline image
// insert) and the @mention autocomplete popover. All of that relies on
// document.execCommand / Selection.getRangeAt / Range.getBoundingClientRect
// behaving like a real contenteditable, which jsdom does not implement
// (execCommand and queryCommandState are no-op stubs). Exercising them
// would test jsdom's stub, not the component. Instead, composer content is
// driven directly (set innerHTML + fire an `input` event), which exercises
// the same onInput -> syncBodyFromEditor -> setBody path the toolbar would
// otherwise go through, so send/attach/knowledge behavior is still covered.

const collaborationMock = vi.hoisted(() => ({
  activeEditor: null as { userId: string; userName: string } | null,
  announceEditing: vi.fn(),
  takeControl: vi.fn(),
  simulateRemoteEditor: vi.fn(),
}));

vi.mock('@/hooks/useTicketCollaboration', () => ({
  useTicketCollaboration: () => ({
    connected: true,
    activeEditor: collaborationMock.activeEditor,
    announceEditing: collaborationMock.announceEditing,
    takeControl: collaborationMock.takeControl,
    simulateRemoteEditor: collaborationMock.simulateRemoteEditor,
  }),
}));

vi.mock('@/lib/admin-api', () => ({
  getProjectMembers: vi.fn(() => Promise.resolve([])),
}));

const admin = makePerson({ id: 'admin-1', name: 'Admin User', roleCode: 'admin' });

function makeMessage(overrides: Partial<TicketMessage> = {}): TicketMessage {
  return {
    id: overrides.id ?? 'msg-1',
    authorId: 'admin-1',
    authorName: 'Admin User',
    authorInitials: 'AU',
    authorAvatarUrl: null,
    isInternal: false,
    body: 'Bonjour, ceci est un commentaire.',
    createdAt: new Date().toISOString(),
    editedAt: null,
    deletedAt: null,
    attachments: [],
    ...overrides,
  };
}

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    users: [admin] as Person[],
    currentUser: admin,
    isSubmittingComment: false,
    commentError: null,
    isDetailsPanelOpen: true,
    addComment: vi.fn(async () => makeMessage({ id: 'new-comment' })),
    updateComment: vi.fn(async () => makeMessage()),
    deleteComment: vi.fn(async () => true),
    uploadTicketAttachment: vi.fn(async () => null),
    deleteTicketAttachment: vi.fn(async () => undefined),
    deleteTicket: vi.fn(async () => true),
    toggleKnowledgePanel: vi.fn(),
    toggleDetailsPanel: vi.fn(),
    tickets: [] as Ticket[],
    ...overrides,
  };

  useTicketStore.setState(state);
  return state;
}

// Drives the contenteditable composer without relying on execCommand: sets
// the DOM content directly and fires the `input` event the component
// listens on, exactly as a real input would after the browser applied it.
function typeIntoComposer(html: string) {
  const editor = screen.getByRole('textbox');
  editor.innerHTML = html;
  fireEvent.input(editor);
  return editor;
}

beforeEach(() => {
  setupStore();
  collaborationMock.activeEditor = null;
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  // jsdom does not implement Element.scrollTo — the panel calls it to
  // auto-scroll to the newest message.
  Element.prototype.scrollTo = vi.fn();
  // jsdom does not implement document.execCommand / queryCommandState (used
  // by the rich-text toolbar) or Range.getBoundingClientRect (used to
  // position the @mention popover). Stub them as no-ops so those code paths
  // run without throwing — the actual browser-level text mutation they'd
  // normally perform isn't what's under test here, the surrounding component
  // logic (validation, state updates, store calls) is.
  document.execCommand = vi.fn(() => false);
  (document as unknown as { queryCommandState: (command: string) => boolean }).queryCommandState = vi.fn(
    () => false,
  );
  Range.prototype.getBoundingClientRect = vi.fn(
    () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
  );
});

describe('TicketConversationPanel — comment list', () => {
  it('renders public messages with author, timestamp and body', () => {
    const ticket = makeTicket({ messages: [makeMessage({ body: 'Salut équipe' })] });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText('Admin User')).toBeInTheDocument();
    expect(screen.getByText('Salut équipe')).toBeInTheDocument();
  });

  it('shows the "modifié" suffix when the message has been edited', () => {
    const ticket = makeTicket({
      messages: [makeMessage({ editedAt: '2026-02-01T10:00:00.000Z' })],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText(/modifié/)).toBeInTheDocument();
  });

  it('hides internal comments from a role that cannot view them', () => {
    setupStore({ currentUser: makePerson({ id: 'sub-1', roleCode: 'sous_traitant' }) });
    const ticket = makeTicket({
      messages: [
        makeMessage({ id: 'pub-1', body: 'Message public', isInternal: false }),
        makeMessage({ id: 'priv-1', body: 'Message privé', isInternal: true }),
      ],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText('Message public')).toBeInTheDocument();
    expect(screen.queryByText('Message privé')).not.toBeInTheDocument();
    // and the private-reply tab itself is hidden for this role
    expect(screen.queryByText('Commentaire privé')).not.toBeInTheDocument();
  });

  it('shows internal comments with a private badge to a role that can view them', () => {
    const ticket = makeTicket({
      messages: [makeMessage({ body: 'Note interne', isInternal: true })],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText('Note interne')).toBeInTheDocument();
    // "Commentaire privé" appears both as the composer tab label and as the
    // message's private badge.
    expect(screen.getAllByText('Commentaire privé').length).toBeGreaterThanOrEqual(2);
  });

  it('renders a deleted message as a placeholder without body or attachments', () => {
    const ticket = makeTicket({
      messages: [makeMessage({ body: 'Corps original', deletedAt: '2026-02-01T10:00:00.000Z' })],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText('Commentaire supprimé')).toBeInTheDocument();
    expect(screen.queryByText('Corps original')).not.toBeInTheDocument();
  });

  it('collapses a long message behind a toggle', async () => {
    const user = userEvent.setup();
    const longBody = 'x'.repeat(300);
    const ticket = makeTicket({ messages: [makeMessage({ body: longBody })] });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText(longBody)).toBeInTheDocument();
    const toggle = document.querySelector('svg.lucide-chevron-down')!.closest('button')!;
    await user.click(toggle);
    expect(screen.queryByText(longBody)).not.toBeInTheDocument();
  });

  it('renders rich-text HTML bodies via dangerouslySetInnerHTML', () => {
    const ticket = makeTicket({
      messages: [makeMessage({ body: '<p>Bonjour <b>monde</b></p>' })],
    });
    const { container } = render(<TicketConversationPanel ticket={ticket} />);

    expect(container.querySelector('.rich-message-body')).toBeInTheDocument();
    expect(container.querySelector('.rich-message-body b')).toHaveTextContent('monde');
  });
});

describe('TicketConversationPanel — editing and deleting a comment', () => {
  it('lets the author edit their own recent comment and calls updateComment', async () => {
    const user = userEvent.setup();
    const { updateComment } = setupStore();
    const ticket = makeTicket({ messages: [makeMessage({ authorId: admin.id, body: 'Ancien texte' })] });
    render(<TicketConversationPanel ticket={ticket} />);

    // Two "Actions" buttons exist: the ticket header's and the comment's —
    // the comment's is the one rendered second.
    await user.click(screen.getAllByTitle('Actions')[1]);
    await user.click(screen.getByText('Modifier'));

    const textarea = screen.getByDisplayValue('Ancien texte');
    await user.clear(textarea);
    await user.type(textarea, 'Nouveau texte');
    await user.click(screen.getByText('Enregistrer'));

    expect(updateComment).toHaveBeenCalledWith(ticket.id, 'msg-1', 'Nouveau texte');
  });

  it('cancels editing without calling updateComment', async () => {
    const user = userEvent.setup();
    const { updateComment } = setupStore();
    const ticket = makeTicket({ messages: [makeMessage({ authorId: admin.id })] });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getAllByTitle('Actions')[1]);
    await user.click(screen.getByText('Modifier'));
    await user.click(screen.getByText('Annuler'));

    expect(updateComment).not.toHaveBeenCalled();
    expect(screen.queryByText('Enregistrer')).not.toBeInTheDocument();
  });

  it('deletes a comment after confirmation', async () => {
    const user = userEvent.setup();
    const { deleteComment } = setupStore();
    const ticket = makeTicket({ messages: [makeMessage({ authorId: admin.id })] });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getAllByTitle('Actions')[1]);
    await user.click(screen.getByText('Supprimer'));

    expect(window.confirm).toHaveBeenCalled();
    expect(deleteComment).toHaveBeenCalledWith(ticket.id, 'msg-1');
  });

  it('does not delete the comment when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    const { deleteComment } = setupStore();
    const ticket = makeTicket({ messages: [makeMessage({ authorId: admin.id })] });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getAllByTitle('Actions')[1]);
    await user.click(screen.getByText('Supprimer'));

    expect(deleteComment).not.toHaveBeenCalled();
  });

  it('hides the actions menu for a comment the current user cannot edit or delete', () => {
    setupStore({ currentUser: makePerson({ id: 'other-user', roleCode: 'sous_traitant' }) });
    const ticket = makeTicket({
      messages: [makeMessage({ authorId: admin.id })],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    // Only the ticket header's "Actions" button remains — the comment has none.
    expect(screen.getAllByTitle('Actions')).toHaveLength(1);
  });

  it('an admin can delete any comment, even authored by someone else', async () => {
    const user = userEvent.setup();
    const { deleteComment } = setupStore({ currentUser: admin });
    const ticket = makeTicket({
      messages: [makeMessage({ authorId: 'someone-else', createdAt: '2020-01-01T00:00:00.000Z' })],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getAllByTitle('Actions')[1]);
    // Admin can delete but not edit someone else's comment (edit is author-only).
    expect(screen.queryByText('Modifier')).not.toBeInTheDocument();
    await user.click(screen.getByText('Supprimer'));

    expect(deleteComment).toHaveBeenCalledWith(ticket.id, 'msg-1');
  });
});

describe('TicketConversationPanel — comment attachments', () => {
  it('removes an attachment uploaded by the current user via deleteTicketAttachment', async () => {
    const user = userEvent.setup();
    const { deleteTicketAttachment } = setupStore();
    const ticket = makeTicket({
      messages: [
        makeMessage({
          attachments: [
            {
              id: 'att-1',
              fileUrl: 'http://example.com/a.png',
              fileName: 'a.png',
              fileType: 'image/png',
              fileSize: 1024,
              uploadedAt: '2026-01-01T00:00:00.000Z',
              uploadedBy: admin,
            },
          ],
        }),
      ],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getByTitle('Retirer'));
    expect(deleteTicketAttachment).toHaveBeenCalledWith(ticket.id, 'att-1');
  });

  it('disables removing an attachment uploaded by someone else per canDeleteAttachment', () => {
    setupStore({ currentUser: makePerson({ id: 'sub-1', roleCode: 'sous_traitant' }) });
    const ticket = makeTicket({
      messages: [
        makeMessage({
          attachments: [
            {
              id: 'att-1',
              fileUrl: 'http://example.com/a.png',
              fileName: 'a.png',
              fileType: 'image/png',
              fileSize: 1024,
              uploadedAt: '2026-01-01T00:00:00.000Z',
              uploadedBy: makePerson({ id: 'someone-else' }),
            },
          ],
        }),
      ],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(
      screen.getByTitle('Votre rôle ne permet pas de supprimer cette pièce jointe.'),
    ).toBeDisabled();
  });
});

describe('TicketConversationPanel — sending a comment', () => {
  it('sends a public comment with the composer body', async () => {
    const user = userEvent.setup();
    const { addComment } = setupStore();
    const ticket = makeTicket({ messages: [] });
    render(<TicketConversationPanel ticket={ticket} />);

    typeIntoComposer('Bonjour le monde');
    await user.click(screen.getByTitle('Envoyer'));

    await waitFor(() => expect(addComment).toHaveBeenCalledWith(ticket.id, 'Bonjour le monde', false));
  });

  it('sends an internal comment when the private tab is selected', async () => {
    const user = userEvent.setup();
    const { addComment } = setupStore();
    const ticket = makeTicket({ messages: [] });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getByText('Commentaire privé'));
    typeIntoComposer('Note interne');
    await user.click(screen.getByTitle('Envoyer'));

    await waitFor(() => expect(addComment).toHaveBeenCalledWith(ticket.id, 'Note interne', true));
  });

  it('the private tab is not offered to a role without internal-comment visibility', () => {
    setupStore({ currentUser: makePerson({ id: 'sub-1', roleCode: 'sous_traitant' }) });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    expect(screen.queryByText('Commentaire privé')).not.toBeInTheDocument();
  });

  it('disables the send button while the composer is empty', () => {
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);
    expect(screen.getByTitle('Envoyer')).toBeDisabled();
  });

  it('does not call addComment when the composer only contains whitespace markup', async () => {
    const user = userEvent.setup();
    const { addComment } = setupStore();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    typeIntoComposer('<p><br></p>');
    expect(screen.getByTitle('Envoyer')).toBeDisabled();
    await user.click(screen.getByTitle('Envoyer'));

    expect(addComment).not.toHaveBeenCalled();
  });

  it('shows a spinner and disables sending while a comment is submitting', () => {
    setupStore({ isSubmittingComment: true });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const sendButton = screen.getByTitle('Envoyer');
    expect(sendButton).toBeDisabled();
    expect(sendButton.querySelector('svg.lucide-refresh-cw')).toBeInTheDocument();
  });

  it('shows the comment error message from the store', () => {
    setupStore({ commentError: "Échec de l'envoi du commentaire." });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    expect(screen.getByText("Échec de l'envoi du commentaire.")).toBeInTheDocument();
  });

  it('uploads pending attachments against the newly created comment after sending', async () => {
    const user = userEvent.setup();
    const addComment = vi.fn(async () => makeMessage({ id: 'created-comment' }));
    const uploadTicketAttachment = vi.fn(async () => null);
    setupStore({ addComment, uploadTicketAttachment });
    const ticket = makeTicket({ messages: [] });
    render(<TicketConversationPanel ticket={ticket} />);

    const file = new File(['content'], 'photo.png', { type: 'image/png' });
    const attachInput = screen.getByTitle('Pièce jointe').parentElement!.querySelector(
      'input[accept="image/jpeg,image/png,image/webp,application/pdf"]',
    ) as HTMLInputElement;
    await user.upload(attachInput, file);

    typeIntoComposer('Voici un fichier');
    await user.click(screen.getByTitle('Envoyer'));

    await waitFor(() =>
      expect(uploadTicketAttachment).toHaveBeenCalledWith(ticket.id, file, 'created-comment'),
    );
  });

  it('shows the "add to knowledge base" checkbox for a role that can manage knowledge', () => {
    setupStore({ currentUser: makePerson({ id: 'moe-1', roleCode: 'moe' }) });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    expect(screen.getByText('Ajouter à la base de connaissances')).toBeInTheDocument();
  });

  it('hides the "add to knowledge base" checkbox for a role that cannot manage knowledge', () => {
    setupStore({ currentUser: makePerson({ id: 'sub-1', roleCode: 'sous_traitant' }) });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    expect(screen.queryByText('Ajouter à la base de connaissances')).not.toBeInTheDocument();
  });

  it('opens the knowledge panel after sending when "add to knowledge base" is checked', async () => {
    const user = userEvent.setup();
    const { toggleKnowledgePanel } = setupStore({ currentUser: makePerson({ id: 'moe-1', roleCode: 'moe' }) });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByRole('checkbox'));
    typeIntoComposer('À garder en mémoire');
    await user.click(screen.getByTitle('Envoyer'));

    await waitFor(() => expect(toggleKnowledgePanel).toHaveBeenCalledWith(true));
  });
});

describe('TicketConversationPanel — attachment validation', () => {
  function getAttachInput(): HTMLInputElement {
    return screen.getByTitle('Pièce jointe').parentElement!.querySelector(
      'input[accept="image/jpeg,image/png,image/webp,application/pdf"]',
    ) as HTMLInputElement;
  }

  it('accepts a valid attachment and lists it as pending', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const file = new File(['content'], 'plan.pdf', { type: 'application/pdf' });
    await user.upload(getAttachInput(), file);

    expect(screen.getByText('plan.pdf')).toBeInTheDocument();
  });

  it('rejects a file with a disallowed MIME type', async () => {
    // applyAccept: false — user-event normally filters uploads against the
    // input's `accept` attribute itself, which would silently drop this file
    // before it ever reaches the component's own MIME validation.
    const user = userEvent.setup({ applyAccept: false });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const file = new File(['content'], 'malware.exe', { type: 'application/x-msdownload' });
    await user.upload(getAttachInput(), file);

    expect(screen.getByText('Types acceptés : images (JPEG, PNG, WebP) ou PDF.')).toBeInTheDocument();
    expect(screen.queryByText('malware.exe')).not.toBeInTheDocument();
  });

  it('rejects a file larger than the maximum size', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const bigFile = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(bigFile, 'size', { value: 11 * 1024 * 1024 });
    await user.upload(getAttachInput(), bigFile);

    expect(screen.getByText('Taille maximale : 10 Mo par fichier.')).toBeInTheDocument();
    expect(screen.queryByText('big.png')).not.toBeInTheDocument();
  });

  it('removes a pending attachment from the list before sending', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const file = new File(['content'], 'plan.pdf', { type: 'application/pdf' });
    await user.upload(getAttachInput(), file);
    expect(screen.getByText('plan.pdf')).toBeInTheDocument();

    await user.click(screen.getByTitle('Retirer'));
    expect(screen.queryByText('plan.pdf')).not.toBeInTheDocument();
  });
});

describe('TicketConversationPanel — ticket header actions', () => {
  it('renders the ticket title, reference, id and creation date', () => {
    const ticket = makeTicket({
      title: 'Fuite au 3e étage',
      reference: 'T-42',
      id: 'ticket-42',
      messages: [],
    });
    render(<TicketConversationPanel ticket={ticket} />);

    expect(screen.getByText('Fuite au 3e étage')).toBeInTheDocument();
    expect(screen.getByText(/T-42/)).toBeInTheDocument();
    expect(screen.getByText(/ticket-42/)).toBeInTheDocument();
  });

  it('closes the details panel via the header close button', async () => {
    const user = userEvent.setup();
    const { toggleDetailsPanel } = setupStore();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(toggleDetailsPanel).toHaveBeenCalled();
  });

  it('deletes the ticket after confirmation via the actions menu', async () => {
    const user = userEvent.setup();
    const { deleteTicket } = setupStore();
    const ticket = makeTicket({ title: 'Ticket à supprimer', messages: [] });
    render(<TicketConversationPanel ticket={ticket} />);

    await user.click(screen.getByTitle('Actions'));
    await user.click(screen.getByText('Supprimer le ticket'));

    expect(window.confirm).toHaveBeenCalled();
    expect(deleteTicket).toHaveBeenCalledWith(ticket.id);
  });

  it('does not delete the ticket when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    const { deleteTicket } = setupStore();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Actions'));
    await user.click(screen.getByText('Supprimer le ticket'));

    expect(deleteTicket).not.toHaveBeenCalled();
  });
});

describe('TicketConversationPanel — collaborative editing lock', () => {
  it('shows a banner and disables the composer when another user is editing', () => {
    collaborationMock.activeEditor = { userId: 'other-user', userName: 'Sophie Marchand' };
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    expect(screen.getByText(/Sophie Marchand est en train de modifier/)).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveAttribute('contenteditable', 'false');
  });

  it('does not show the banner when the active editor is the current user', () => {
    collaborationMock.activeEditor = { userId: admin.id, userName: admin.name };
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    expect(screen.queryByText(/est en train de modifier/)).not.toBeInTheDocument();
  });

  it('taking control calls takeControl from the collaboration hook', async () => {
    collaborationMock.activeEditor = { userId: 'other-user', userName: 'Sophie Marchand' };
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByText('Prendre le contrôle'));
    expect(collaborationMock.takeControl).toHaveBeenCalled();
  });

  it('the local collaboration demo button simulates a remote editor', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Démo locale : simuler un autre éditeur'));
    expect(collaborationMock.simulateRemoteEditor).toHaveBeenCalledWith({
      userId: 'demo-user',
      userName: 'Sophie Marchand',
    });
  });
});

// The remaining suites exercise the rich-text toolbar and editor-level
// handlers (formatting, link/template/macro insertion, paste, inline image,
// mentions). All of them funnel through document.execCommand /
// queryCommandState, which jsdom does not implement — it throws
// "not a function" unless stubbed (see beforeEach above). With the stub in
// place these handlers run end-to-end (validation, state updates, the calls
// they make), even though the stub means no actual DOM mutation happens —
// exactly the same tradeoff already made for the composer body in
// typeIntoComposer.

describe('TicketConversationPanel — formatting toolbar', () => {
  it('bold/italic/underline buttons call execCommand with the right command', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Gras'));
    expect(document.execCommand).toHaveBeenCalledWith('bold');

    await user.click(screen.getByTitle('Italique'));
    expect(document.execCommand).toHaveBeenCalledWith('italic');

    await user.click(screen.getByTitle('Souligné'));
    expect(document.execCommand).toHaveBeenCalledWith('underline');
  });

  it('rejects an invalid link URL with an error message', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Lien'));
    await user.type(screen.getByPlaceholderText('https://exemple.com'), 'not a valid url');
    await user.click(screen.getByText('Insérer'));

    expect(screen.getByText('URL invalide. Utilisez http(s):// ou mailto:.')).toBeInTheDocument();
  });

  it('inserts a valid link URL and closes the menu', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Lien'));
    await user.type(screen.getByPlaceholderText('https://exemple.com'), 'example.com');
    await user.click(screen.getByText('Insérer'));

    expect(screen.queryByPlaceholderText('https://exemple.com')).not.toBeInTheDocument();
  });

  it('cancelling the link menu clears the URL field without inserting', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Lien'));
    await user.type(screen.getByPlaceholderText('https://exemple.com'), 'example.com');
    await user.click(screen.getByText('Annuler'));

    expect(screen.queryByPlaceholderText('https://exemple.com')).not.toBeInTheDocument();
  });

  it('inserting a reply template closes the template menu', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Insérer un modèle de réponse'));
    await user.click(screen.getByText('Réserve levée — modèle standard'));

    expect(screen.queryByText('Réserve levée — modèle standard')).not.toBeInTheDocument();
  });

  it('inserting a macro variable closes the macro menu', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    await user.click(screen.getByTitle('Insérer une macro / variable'));
    await user.click(screen.getByText('Nom du chantier'));

    expect(screen.queryByText('Nom du chantier')).not.toBeInTheDocument();
  });
});

describe('TicketConversationPanel — editor keyboard and paste', () => {
  it('pressing Enter without Shift sends the comment', async () => {
    const { addComment } = setupStore();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const editor = typeIntoComposer('Message rapide');
    fireEvent.keyDown(editor, { key: 'Enter', shiftKey: false });

    await waitFor(() => expect(addComment).toHaveBeenCalled());
  });

  it('pressing Shift+Enter does not send the comment', () => {
    const { addComment } = setupStore();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const editor = typeIntoComposer('Nouvelle ligne');
    fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true });

    expect(addComment).not.toHaveBeenCalled();
  });

  it('pasting plain text calls execCommand insertText', () => {
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);
    const editor = screen.getByRole('textbox');

    fireEvent.paste(editor, { clipboardData: { getData: () => 'Texte collé' } });

    expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'Texte collé');
  });
});

describe('TicketConversationPanel — inline image insertion', () => {
  function getImageInput(): HTMLInputElement {
    return document.querySelector('input[accept="image/jpeg,image/png,image/webp"]') as HTMLInputElement;
  }

  it('rejects an inline image with a disallowed MIME type', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const file = new File(['x'], 'anim.gif', { type: 'image/gif' });
    await user.upload(getImageInput(), file);

    expect(screen.getByText('Types acceptés pour une image insérée : JPEG, PNG, WebP.')).toBeInTheDocument();
  });

  it('rejects an inline image larger than 2 Mo', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const bigFile = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(bigFile, 'size', { value: 3 * 1024 * 1024 });
    await user.upload(getImageInput(), bigFile);

    expect(screen.getByText('Taille maximale pour une image insérée : 2 Mo.')).toBeInTheDocument();
  });

  it('inserts a valid inline image via the FileReader/execCommand path', async () => {
    const user = userEvent.setup();
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const file = new File(['x'], 'photo.png', { type: 'image/png' });
    await user.upload(getImageInput(), file);

    await waitFor(() => expect(document.execCommand).toHaveBeenCalledWith('insertHTML', false, expect.any(String)));
    expect(
      screen.queryByText('Types acceptés pour une image insérée : JPEG, PNG, WebP.'),
    ).not.toBeInTheDocument();
  });
});

describe('TicketConversationPanel — @mentions', () => {
  const bob = makePerson({ id: 'bob-1', name: 'Bob Dupont', roleCode: 'moe' });

  // Simulates typing "@bo" by directly placing a collapsed caret at the end
  // of the editor's text node — jsdom's Selection/Range implementation
  // supports this much (see beforeEach note above for what it does not).
  function typeMentionTrigger(text: string) {
    const editor = screen.getByRole('textbox');
    editor.innerHTML = '';
    editor.appendChild(document.createTextNode(text));
    const textNode = editor.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, text.length);
    range.setEnd(textNode, text.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.input(editor);
    return editor;
  }

  it('shows matching mention candidates while typing "@name"', () => {
    setupStore({ users: [admin, bob] });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    typeMentionTrigger('Salut @bo');

    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();
  });

  it('Escape closes the mention suggestion list', () => {
    setupStore({ users: [admin, bob] });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    const editor = typeMentionTrigger('Salut @bo');
    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();

    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(screen.queryByText('Bob Dupont')).not.toBeInTheDocument();
  });

  it('selecting a mention candidate inserts it via execCommand', () => {
    setupStore({ users: [admin, bob] });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    typeMentionTrigger('Salut @bo');
    fireEvent.mouseDown(screen.getByText('Bob Dupont'));

    expect(document.execCommand).toHaveBeenCalledWith(
      'insertHTML',
      false,
      expect.stringContaining('Bob Dupont'),
    );
    expect(screen.queryByText('Bob Dupont')).not.toBeInTheDocument();
  });

  it('does not suggest the current user themselves', () => {
    setupStore({ users: [admin, bob], currentUser: bob });
    render(<TicketConversationPanel ticket={makeTicket({ messages: [] })} />);

    typeMentionTrigger('Salut @bo');

    expect(screen.queryByText('Bob Dupont')).not.toBeInTheDocument();
  });
});
