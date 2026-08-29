import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import type { ApiRole } from '@/lib/admin-api';
import { createKnowledgeArticle, updateKnowledgeArticle, type ApiKnowledgeArticle } from '@/lib/knowledge-api';
import type { KnowledgeArticle, KnowledgeCategory } from '@/types/knowledge';
import { ArticleEditorPanel } from './ArticleEditorPanel';

vi.mock('@/lib/knowledge-api', () => ({
  createKnowledgeArticle: vi.fn(),
  updateKnowledgeArticle: vi.fn(),
}));

const mockedCreate = vi.mocked(createKnowledgeArticle);
const mockedUpdate = vi.mocked(updateKnowledgeArticle);

const CATEGORIES: KnowledgeCategory[] = [
  { id: 'cat-1', code: 'SAFETY_SHEET', name: 'Sécurité', sortOrder: 0 },
  { id: 'cat-2', code: 'PROCEDURE', name: 'Procédures', sortOrder: 1 },
];

const ROLES: ApiRole[] = [
  { id: 'role-1', code: 'moe', name: 'MOE', description: null },
  { id: 'role-2', code: 'qse', name: 'QSE', description: null },
];

function apiArticle(overrides: Partial<ApiKnowledgeArticle> = {}): ApiKnowledgeArticle {
  return {
    id: 'article-1',
    title: 'Consignes chantier',
    content: 'Contenu de test',
    category: { id: 'cat-1', code: 'safety', name: 'Sécurité' },
    visible_roles: [],
    needs_review: false,
    valid_until: null,
    file_url: null,
    file_name: null,
    file_type: null,
    file_size: null,
    source_ticket_id: null,
    source_ticket_reference: null,
    author: { id: 'user-1', first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com', avatar_url: null },
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeArticle(overrides: Partial<KnowledgeArticle> = {}): KnowledgeArticle {
  return {
    id: 'article-1',
    title: 'Consignes chantier',
    content: 'Contenu existant',
    category: { id: 'cat-1', code: 'SAFETY_SHEET', name: 'Sécurité' },
    visibleRoles: ['moe'],
    needsReview: false,
    validUntil: null,
    fileUrl: null,
    fileName: null,
    fileType: null,
    fileSize: null,
    sourceTicketId: null,
    sourceTicketReference: null,
    author: { id: 'user-1', name: 'Alice Martin', initials: 'AM', avatarUrl: null },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  mockedCreate.mockReset();
  mockedUpdate.mockReset();
});

function renderPanel(
  props: Partial<{ article: KnowledgeArticle | null; onClose: () => void; onSaved: (article: KnowledgeArticle) => void }> = {},
) {
  const onClose = props.onClose ?? vi.fn();
  const onSaved = props.onSaved ?? vi.fn();
  render(
    <ArticleEditorPanel
      categories={CATEGORIES}
      roles={ROLES}
      article={props.article === undefined ? null : props.article}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  return { onClose, onSaved };
}

function titleInput(): HTMLInputElement {
  return document.querySelector('input:not([type])') as HTMLInputElement;
}

function contentTextarea(): HTMLTextAreaElement {
  return document.querySelector('textarea') as HTMLTextAreaElement;
}

describe('ArticleEditorPanel — mode création', () => {
  it('affiche le titre "Nouvel article" et le bouton "Créer l\'article"', () => {
    renderPanel();
    expect(screen.getByText('Nouvel article')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Créer l'article" })).toBeInTheDocument();
  });

  it('désactive la soumission tant que le titre ou le contenu est vide', async () => {
    const user = userEvent.setup();
    renderPanel();

    const submit = screen.getByRole('button', { name: "Créer l'article" });
    expect(submit).toBeDisabled();

    await user.type(titleInput(), 'Titre article');
    expect(submit).toBeDisabled();
  });

  it('crée un article avec les champs saisis', async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiArticle({ id: 'article-new' }));
    const { onSaved } = renderPanel();

    await user.type(titleInput(), 'Consignes chantier');
    await user.type(contentTextarea(), 'Contenu de test');
    await user.click(screen.getByRole('button', { name: "Créer l'article" }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith({
        categoryId: 'cat-1',
        title: 'Consignes chantier',
        content: 'Contenu de test',
        visibleRoles: [],
        needsReview: false,
        validUntil: undefined,
      }),
    );
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'article-new' }));
  });

  it('coche/décoche les rôles visibles', async () => {
    const user = userEvent.setup();
    mockedCreate.mockResolvedValue(apiArticle());
    renderPanel();

    await user.type(titleInput(), 'Titre');
    await user.type(contentTextarea(), 'Contenu');
    await user.click(screen.getByLabelText('MOE'));
    await user.click(screen.getByLabelText('QSE'));
    await user.click(screen.getByLabelText('MOE'));
    await user.click(screen.getByRole('button', { name: "Créer l'article" }));

    await waitFor(() =>
      expect(mockedCreate).toHaveBeenCalledWith(expect.objectContaining({ visibleRoles: ['qse'] })),
    );
  });

  it("affiche le message de l'ApiError si la création échoue", async () => {
    const user = userEvent.setup();
    mockedCreate.mockRejectedValue(new ApiError('Catégorie invalide.', 422));
    renderPanel();

    await user.type(titleInput(), 'Titre');
    await user.type(contentTextarea(), 'Contenu');
    await user.click(screen.getByRole('button', { name: "Créer l'article" }));

    expect(await screen.findByText('Catégorie invalide.')).toBeInTheDocument();
  });
});

describe('ArticleEditorPanel — mode édition', () => {
  it('pré-remplit les champs depuis l\'article existant et affiche "Enregistrer"', () => {
    renderPanel({ article: makeArticle({ title: 'Titre existant', content: 'Contenu existant' }) });

    expect(screen.getByText("Modifier l'article")).toBeInTheDocument();
    expect(screen.getByDisplayValue('Titre existant')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Contenu existant')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
  });

  it('met à jour un article existant', async () => {
    const user = userEvent.setup();
    mockedUpdate.mockResolvedValue(apiArticle({ title: 'Titre modifié' }));
    const { onSaved } = renderPanel({ article: makeArticle() });

    await user.clear(titleInput());
    await user.type(titleInput(), 'Titre modifié');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith(
        'article-1',
        expect.objectContaining({ title: 'Titre modifié' }),
      ),
    );
    expect(onSaved).toHaveBeenCalled();
  });
});

describe('ArticleEditorPanel — fermeture', () => {
  it('appelle onClose au clic sur le bouton de fermeture', async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur Annuler', async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    await user.click(screen.getByText('Annuler'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
