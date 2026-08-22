import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makePerson, makeTicket } from '@/test-utils/fixtures';
import { useTicketStore } from '@/store/ticket-store';
import { ApiError } from '@/lib/api';
import { createKnowledgeArticle, getKnowledgeCategories } from '@/lib/knowledge-api';
import { CreateKnowledgePanel } from './CreateKnowledgePanel';

// CreateKnowledgePanel talks to lib/knowledge-api.ts directly (not through
// the store), so that module is mocked here — mirroring how
// ProjectHubFormPanel.spec.tsx stubs lib/project-hub-api.ts.
vi.mock('@/lib/knowledge-api', () => ({
  createKnowledgeArticle: vi.fn(),
  getKnowledgeCategories: vi.fn(),
}));

const mockedCreate = vi.mocked(createKnowledgeArticle);
const mockedGetCategories = vi.mocked(getKnowledgeCategories);

const admin = makePerson({ id: 'admin-1', roleCode: 'admin' });

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    currentUser: admin,
    toggleKnowledgePanel: vi.fn(),
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  window.localStorage.clear();
  mockedCreate.mockReset();
  mockedGetCategories.mockReset().mockResolvedValue([
    { id: 'cat-1', code: 'GENERAL', name: 'Général', sort_order: 0 },
    { id: 'cat-2', code: 'SECURITE', name: 'Sécurité', sort_order: 1 },
  ]);
  setupStore();
});

describe('CreateKnowledgePanel — permissions', () => {
  it('shows a permission message and hides the form when the role cannot manage knowledge', () => {
    const { toggleKnowledgePanel } = setupStore({ currentUser: makePerson({ roleCode: 'sous_traitant' }) });
    render(<CreateKnowledgePanel ticket={makeTicket()} />);

    expect(
      screen.getByText('Votre rôle ne permet pas de créer des articles dans la base de connaissances.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Créer une nouvelle fiche')).not.toBeInTheDocument();
    expect(mockedGetCategories).not.toHaveBeenCalled();
  });

  it('lets a user without permission go back via the "Retour" button', async () => {
    const user = userEvent.setup();
    const { toggleKnowledgePanel } = setupStore({ currentUser: makePerson({ roleCode: 'sous_traitant' }) });
    render(<CreateKnowledgePanel ticket={makeTicket()} />);

    await user.click(screen.getByRole('button', { name: 'Retour' }));
    expect(toggleKnowledgePanel).toHaveBeenCalledWith(false);
  });
});

describe('CreateKnowledgePanel — categories loading', () => {
  it('loads categories and pre-selects the first one', async () => {
    setupStore();
    render(<CreateKnowledgePanel ticket={makeTicket()} />);

    expect(await screen.findByText('Général')).toBeInTheDocument();
  });

  it('leaves the category dropdown empty when loading categories fails', async () => {
    mockedGetCategories.mockReset().mockRejectedValue(new Error('network down'));
    setupStore();
    render(<CreateKnowledgePanel ticket={makeTicket()} />);

    await waitFor(() => expect(mockedGetCategories).toHaveBeenCalled());
    expect(screen.getByText('Sélectionner une catégorie')).toBeInTheDocument();
  });
});

describe('CreateKnowledgePanel — pre-filling', () => {
  it('pre-fills the title from the ticket and the content from the last non-deleted message', () => {
    setupStore();
    const ticket = makeTicket({
      title: 'Fuite au sous-sol',
      messages: [
        { id: 'm-1', body: '<p>Premier message</p>', author: admin, createdAt: '2026-01-01T00:00:00.000Z', isInternal: false, deletedAt: null, attachments: [] } as never,
        { id: 'm-2', body: '<p>Dernier message</p>', author: admin, createdAt: '2026-01-02T00:00:00.000Z', isInternal: false, deletedAt: null, attachments: [] } as never,
      ],
    });
    render(<CreateKnowledgePanel ticket={ticket} />);

    expect(screen.getByDisplayValue('Fuite au sous-sol')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Dernier message')).toBeInTheDocument();
  });
});

describe('CreateKnowledgePanel — submission', () => {
  it('disables submit until title, content and category are filled', async () => {
    const user = userEvent.setup();
    setupStore();
    const ticket = makeTicket({ title: '', messages: [] });
    render(<CreateKnowledgePanel ticket={ticket} />);

    const submit = screen.getByRole('button', { name: /Enregistrer dans la BDC/ });
    expect(submit).toBeDisabled();

    // Category loads asynchronously and pre-selects the first option, but
    // title and content are still empty so submit stays disabled.
    await screen.findByText('Général');
    expect(submit).toBeDisabled();

    const titleInput = screen.getAllByRole('textbox')[0];
    await user.type(titleInput, 'Fuite');
    await user.type(document.querySelector('textarea')!, 'Réponse');
    expect(submit).toBeEnabled();
  });

  it('submits the article with trimmed fields and closes the panel on success', async () => {
    const user = userEvent.setup();
    const { toggleKnowledgePanel } = setupStore();
    mockedCreate.mockResolvedValue({} as never);
    const ticket = makeTicket({ id: 'ticket-9', title: '  Fuite  ', messages: [] });
    render(<CreateKnowledgePanel ticket={ticket} />);

    await screen.findByText('Général');
    const textarea = document.querySelector('textarea')!;
    await user.type(textarea, 'Réponse détaillée');

    await user.click(screen.getByRole('button', { name: /Enregistrer dans la BDC/ }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate).toHaveBeenCalledWith({
      categoryId: 'cat-1',
      title: 'Fuite',
      content: 'Réponse détaillée',
      validUntil: undefined,
      sourceTicketId: 'ticket-9',
    });
    expect(toggleKnowledgePanel).toHaveBeenCalledWith(false);
  });

  it('shows the ApiError message when submission fails', async () => {
    const user = userEvent.setup();
    setupStore();
    mockedCreate.mockRejectedValue(new ApiError('Titre déjà utilisé.', 409));
    const ticket = makeTicket({ title: 'Fuite', messages: [] });
    render(<CreateKnowledgePanel ticket={ticket} />);

    await screen.findByText('Général');
    await user.type(document.querySelector('textarea')!, 'Réponse');
    await user.click(screen.getByRole('button', { name: /Enregistrer dans la BDC/ }));

    expect(await screen.findByText('Titre déjà utilisé.')).toBeInTheDocument();
  });

  it('shows a generic error message for a non-ApiError failure', async () => {
    const user = userEvent.setup();
    setupStore();
    mockedCreate.mockRejectedValue(new Error('network down'));
    const ticket = makeTicket({ title: 'Fuite', messages: [] });
    render(<CreateKnowledgePanel ticket={ticket} />);

    await screen.findByText('Général');
    await user.type(document.querySelector('textarea')!, 'Réponse');
    await user.click(screen.getByRole('button', { name: /Enregistrer dans la BDC/ }));

    expect(await screen.findByText("Impossible de créer l'article.")).toBeInTheDocument();
  });
});

describe('CreateKnowledgePanel — local draft', () => {
  it('saves a draft locally and shows a confirmation message', async () => {
    const user = userEvent.setup();
    setupStore();
    const ticket = makeTicket({ id: 'ticket-draft', title: 'Fuite', messages: [] });
    render(<CreateKnowledgePanel ticket={ticket} />);

    await user.click(screen.getByRole('button', { name: 'Enregistrer en brouillon local' }));

    expect(screen.getByText('Brouillon enregistré localement.')).toBeInTheDocument();
    expect(window.localStorage.getItem('kb-draft:ticket-draft')).toContain('Fuite');
  });

  it('reloads a previously saved draft on mount', () => {
    setupStore();
    window.localStorage.setItem(
      'kb-draft:ticket-restore',
      JSON.stringify({ title: 'Titre restauré', content: 'Contenu restauré', categoryId: 'cat-2', validUntil: '' }),
    );
    const ticket = makeTicket({ id: 'ticket-restore', title: 'Autre titre', messages: [] });
    render(<CreateKnowledgePanel ticket={ticket} />);

    expect(screen.getByDisplayValue('Titre restauré')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Contenu restauré')).toBeInTheDocument();
  });

  it('clicking "Retour" toggles the knowledge panel closed', async () => {
    const user = userEvent.setup();
    const { toggleKnowledgePanel } = setupStore();
    render(<CreateKnowledgePanel ticket={makeTicket()} />);

    await user.click(screen.getByRole('button', { name: 'Retour' }));
    expect(toggleKnowledgePanel).toHaveBeenCalledWith(false);
  });
});
