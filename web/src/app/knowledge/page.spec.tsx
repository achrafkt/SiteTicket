import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { useTicketStore } from '@/store/ticket-store';
import { makePerson } from '@/test-utils/fixtures';
import type { ApiRole } from '@/lib/admin-api';
import { getRoles } from '@/lib/admin-api';
import type { ApiKnowledgeArticle, ApiKnowledgeCategory } from '@/lib/knowledge-api';
import {
  deleteKnowledgeArticle,
  getKnowledgeArticles,
  getKnowledgeCategories,
  removeKnowledgeArticleFile,
  uploadKnowledgeArticleFile,
} from '@/lib/knowledge-api';
import type { KnowledgeArticle } from '@/types/knowledge';
import KnowledgePage from './page';

// KnowledgePage loads from lib/admin-api.ts (getRoles) and lib/knowledge-api.ts,
// so those modules are mocked here instead of hitting the network — mirrors
// PlansPage.spec.tsx's approach for lib/project-hub-api.ts. The mapper
// functions (mapKnowledgeArticle/mapKnowledgeCategory) are left real since
// they're simple, pure data transforms rather than a heavy subtree.
vi.mock('@/lib/admin-api', () => ({
  getRoles: vi.fn(),
}));
vi.mock('@/lib/knowledge-api', () => ({
  getKnowledgeCategories: vi.fn(),
  getKnowledgeArticles: vi.fn(),
  deleteKnowledgeArticle: vi.fn(),
  uploadKnowledgeArticleFile: vi.fn(),
  removeKnowledgeArticleFile: vi.fn(),
}));

// CategorySidebar, ArticleList, ArticleDetail and ArticleEditorPanel are
// heavy presentational subtrees; they're replaced with light stubs exposing
// just enough of their props to drive KnowledgePage's own logic.
vi.mock('@/components/knowledge/CategorySidebar', () => ({
  CategorySidebar: (props: {
    categories: { id: string; name: string }[];
    articles: { id: string }[];
    activeCategoryId: string | null;
    onSelect: (id: string | null) => void;
  }) => (
    <div data-testid="category-sidebar">
      <span>Catégories : {props.categories.length}</span>
      <span>Catégorie active : {props.activeCategoryId ?? 'toutes'}</span>
      <button onClick={() => props.onSelect(null)}>Toutes les catégories</button>
      {props.categories.map((category) => (
        <button key={category.id} onClick={() => props.onSelect(category.id)}>
          {category.name}
        </button>
      ))}
    </div>
  ),
}));
vi.mock('@/components/knowledge/ArticleList', () => ({
  ArticleList: (props: {
    articles: { id: string; title: string }[];
    activeArticleId: string | null;
    onSelect: (id: string) => void;
    canManage: boolean;
    onCreate: () => void;
  }) => (
    <div data-testid="article-list">
      <span>Articles visibles : {props.articles.length}</span>
      {props.canManage ? <button onClick={props.onCreate}>Nouvel article</button> : null}
      {props.articles.map((article) => (
        <button key={article.id} onClick={() => props.onSelect(article.id)}>
          {article.title}
        </button>
      ))}
    </div>
  ),
}));
vi.mock('@/components/knowledge/ArticleDetail', () => ({
  ArticleDetail: (props: {
    article: KnowledgeArticle | null;
    roles: ApiRole[];
    canManage: boolean;
    onEdit: () => void;
    onDelete: () => void;
    isDeleting: boolean;
    onUploadFile: (file: File) => void;
    onRemoveFile: () => void;
    isUploadingFile: boolean;
    fileError: string | null;
  }) => (
    <div data-testid="article-detail">
      <span>Article actif : {props.article?.title ?? 'aucun'}</span>
      <span>Rôles : {props.roles.length}</span>
      <span>Peut gérer : {String(props.canManage)}</span>
      {props.canManage ? (
        <>
          <button onClick={props.onEdit}>Modifier l'article</button>
          <button onClick={props.onDelete} disabled={props.isDeleting}>
            Supprimer l'article
          </button>
          <button onClick={() => props.onUploadFile(new File(['contenu'], 'doc.pdf'))} disabled={props.isUploadingFile}>
            Envoyer un fichier
          </button>
          <button onClick={props.onRemoveFile}>Retirer le fichier</button>
        </>
      ) : null}
      {props.fileError ? <span>Erreur fichier : {props.fileError}</span> : null}
    </div>
  ),
}));
vi.mock('@/components/knowledge/ArticleEditorPanel', () => ({
  ArticleEditorPanel: (props: {
    categories: { id: string }[];
    roles: ApiRole[];
    article: KnowledgeArticle | null;
    onClose: () => void;
    onSaved: (article: KnowledgeArticle) => void;
  }) => (
    <div data-testid="article-editor-panel">
      <span>Édition de : {props.article?.title ?? 'nouveau'}</span>
      <button onClick={props.onClose}>Fermer l'éditeur</button>
      <button
        onClick={() =>
          props.onSaved(
            props.article
              ? { ...props.article, title: `${props.article.title} (modifié)` }
              : makeApiKnowledgeArticleMapped({ id: 'article-new', title: 'Article tout neuf' }),
          )
        }
      >
        Enregistrer
      </button>
    </div>
  ),
}));

const mockedGetRoles = vi.mocked(getRoles);
const mockedGetCategories = vi.mocked(getKnowledgeCategories);
const mockedGetArticles = vi.mocked(getKnowledgeArticles);
const mockedDeleteArticle = vi.mocked(deleteKnowledgeArticle);
const mockedUploadFile = vi.mocked(uploadKnowledgeArticleFile);
const mockedRemoveFile = vi.mocked(removeKnowledgeArticleFile);

function apiCategory(overrides: Partial<ApiKnowledgeCategory> = {}): ApiKnowledgeCategory {
  return {
    id: 'cat-1',
    code: 'PROCEDURE',
    name: 'Procédures',
    sort_order: 0,
    ...overrides,
  };
}

function apiArticle(overrides: Partial<ApiKnowledgeArticle> = {}): ApiKnowledgeArticle {
  return {
    id: 'article-1',
    title: 'Consignes de sécurité',
    content: 'Contenu de test',
    category: { id: 'cat-1', code: 'PROCEDURE', name: 'Procédures' },
    visible_roles: [],
    needs_review: false,
    valid_until: null,
    file_url: null,
    file_name: null,
    file_type: null,
    file_size: null,
    source_ticket_id: null,
    source_ticket_reference: null,
    author: {
      id: 'author-1',
      first_name: 'Amina',
      last_name: 'Benali',
      email: 'amina@example.com',
      avatar_url: null,
    },
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// Mirrors mapKnowledgeArticle's output shape for use inside the
// ArticleEditorPanel stub's "create" branch above.
function makeApiKnowledgeArticleMapped(overrides: Partial<KnowledgeArticle> = {}): KnowledgeArticle {
  return {
    id: 'article-new',
    title: 'Nouvel article',
    content: 'Contenu',
    category: { id: 'cat-1', code: 'PROCEDURE', name: 'Procédures' },
    visibleRoles: [],
    needsReview: false,
    validUntil: null,
    fileUrl: null,
    fileName: null,
    fileType: null,
    fileSize: null,
    sourceTicketId: null,
    sourceTicketReference: null,
    author: { id: 'author-1', name: 'Amina Benali', initials: 'AB', avatarUrl: null },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function apiRole(overrides: Partial<ApiRole> = {}): ApiRole {
  return { id: 'role-1', code: 'admin', name: 'Admin', description: null, ...overrides };
}

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    currentUser: makePerson({ id: 'me', roleCode: 'admin' }),
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  mockedGetRoles.mockReset().mockResolvedValue([apiRole()]);
  mockedGetCategories.mockReset().mockResolvedValue([apiCategory()]);
  mockedGetArticles.mockReset().mockResolvedValue([apiArticle()]);
  mockedDeleteArticle.mockReset().mockResolvedValue(undefined);
  mockedUploadFile.mockReset().mockResolvedValue(apiArticle({ file_url: '/uploads/doc.pdf', file_name: 'doc.pdf' }));
  mockedRemoveFile.mockReset().mockResolvedValue(apiArticle());
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  setupStore();
});

describe('KnowledgePage — loading', () => {
  it('shows a loading indicator, then the loaded categories/articles', async () => {
    render(<KnowledgePage />);
    expect(screen.getByText('Chargement de la base de connaissances...')).toBeInTheDocument();

    expect(await screen.findByText('Articles visibles : 1')).toBeInTheDocument();
    expect(screen.getByText('Catégories : 1')).toBeInTheDocument();
  });

  it('auto-selects the first loaded article', async () => {
    render(<KnowledgePage />);

    expect(await screen.findByText('Article actif : Consignes de sécurité')).toBeInTheDocument();
  });

  it('shows the API error message when loading fails and no articles are loaded', async () => {
    mockedGetArticles.mockRejectedValue(new ApiError('Accès refusé.', 403));
    render(<KnowledgePage />);

    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();
  });

  it('shows a generic error message for a non-ApiError failure', async () => {
    mockedGetCategories.mockRejectedValue(new Error('network down'));
    render(<KnowledgePage />);

    expect(await screen.findByText('Impossible de charger la base de connaissances.')).toBeInTheDocument();
  });

  it('reloads via the retry button', async () => {
    mockedGetArticles.mockRejectedValueOnce(new ApiError('Accès refusé.', 403));
    render(<KnowledgePage />);
    await screen.findByText('Accès refusé.');

    mockedGetArticles.mockResolvedValue([apiArticle()]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByText('Articles visibles : 1')).toBeInTheDocument();
    expect(mockedGetArticles).toHaveBeenCalledTimes(2);
  });
});

describe('KnowledgePage — permissions', () => {
  it('shows management controls when the current user can manage knowledge', async () => {
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    expect(screen.getByText('Peut gérer : true')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nouvel article' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Modifier l'article" })).toBeInTheDocument();
  });

  it('hides management controls for a role that cannot manage knowledge', async () => {
    setupStore({ currentUser: makePerson({ id: 'me', roleCode: 'sous_traitant' }) });
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    expect(screen.getByText('Peut gérer : false')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nouvel article' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Modifier l'article" })).not.toBeInTheDocument();
  });
});

describe('KnowledgePage — category and article selection', () => {
  it('filters visible articles by the selected category', async () => {
    mockedGetCategories.mockResolvedValue([apiCategory(), apiCategory({ id: 'cat-2', name: 'FAQ', code: 'FAQ' })]);
    mockedGetArticles.mockResolvedValue([
      apiArticle({ id: 'article-1', title: 'Article Procédures', category: { id: 'cat-1', code: 'PROCEDURE', name: 'Procédures' } }),
      apiArticle({ id: 'article-2', title: 'Article FAQ', category: { id: 'cat-2', code: 'FAQ', name: 'FAQ' } }),
    ]);
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Articles visibles : 2');

    await user.click(screen.getByRole('button', { name: 'FAQ' }));

    expect(screen.getByText('Articles visibles : 1')).toBeInTheDocument();
    expect(screen.getByText('Article FAQ')).toBeInTheDocument();
  });

  it('shows all articles again once "Toutes les catégories" is selected', async () => {
    mockedGetCategories.mockResolvedValue([apiCategory(), apiCategory({ id: 'cat-2', name: 'FAQ', code: 'FAQ' })]);
    mockedGetArticles.mockResolvedValue([
      apiArticle({ id: 'article-1', category: { id: 'cat-1', code: 'PROCEDURE', name: 'Procédures' } }),
      apiArticle({ id: 'article-2', category: { id: 'cat-2', code: 'FAQ', name: 'FAQ' } }),
    ]);
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Articles visibles : 2');

    await user.click(screen.getByRole('button', { name: 'FAQ' }));
    expect(screen.getByText('Articles visibles : 1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Toutes les catégories' }));
    expect(screen.getByText('Articles visibles : 2')).toBeInTheDocument();
  });

  it('selecting an article from the list shows it as active', async () => {
    mockedGetArticles.mockResolvedValue([
      apiArticle({ id: 'article-1', title: 'Premier article' }),
      apiArticle({ id: 'article-2', title: 'Second article' }),
    ]);
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Premier article');

    await user.click(screen.getByText('Second article'));

    expect(screen.getByText('Article actif : Second article')).toBeInTheDocument();
  });
});

describe('KnowledgePage — creating and editing an article', () => {
  it('opens the editor panel in create mode and adds the saved article to the list', async () => {
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: 'Nouvel article' }));
    expect(screen.getByText('Édition de : nouveau')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(screen.queryByTestId('article-editor-panel')).not.toBeInTheDocument();
    expect(screen.getByText('Articles visibles : 2')).toBeInTheDocument();
    expect(screen.getByText('Article actif : Article tout neuf')).toBeInTheDocument();
  });

  it('opens the editor panel in edit mode for the active article and updates it in place', async () => {
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: "Modifier l'article" }));
    expect(screen.getByText('Édition de : Consignes de sécurité')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(screen.getByText('Articles visibles : 1')).toBeInTheDocument();
    expect(screen.getByText('Article actif : Consignes de sécurité (modifié)')).toBeInTheDocument();
  });

  it('closes the editor panel without saving', async () => {
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: 'Nouvel article' }));
    await user.click(screen.getByRole('button', { name: "Fermer l'éditeur" }));

    expect(screen.queryByTestId('article-editor-panel')).not.toBeInTheDocument();
    expect(screen.getByText('Articles visibles : 1')).toBeInTheDocument();
  });
});

describe('KnowledgePage — deleting an article', () => {
  it('deletes the active article on confirmation and clears the selection', async () => {
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: "Supprimer l'article" }));

    await waitFor(() => expect(mockedDeleteArticle).toHaveBeenCalledWith('article-1'));
    expect(await screen.findByText('Article actif : aucun')).toBeInTheDocument();
    expect(screen.getByText('Articles visibles : 0')).toBeInTheDocument();
  });

  it('does nothing when the confirmation dialog is dismissed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: "Supprimer l'article" }));

    expect(mockedDeleteArticle).not.toHaveBeenCalled();
  });

  it('keeps the article selected and shows the error banner when deletion fails', async () => {
    mockedDeleteArticle.mockRejectedValue(new ApiError('Suppression impossible.', 500));
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: "Supprimer l'article" }));

    await waitFor(() => expect(mockedDeleteArticle).toHaveBeenCalledWith('article-1'));
    expect(screen.getByText('Article actif : Consignes de sécurité')).toBeInTheDocument();
    expect(screen.getByText('Articles visibles : 1')).toBeInTheDocument();
    expect(await screen.findByText('Suppression impossible.')).toBeInTheDocument();
  });
});

describe('KnowledgePage — attachments', () => {
  it('uploads a file for the active article', async () => {
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: 'Envoyer un fichier' }));

    await waitFor(() => expect(mockedUploadFile).toHaveBeenCalledWith('article-1', expect.any(File)));
  });

  it('shows the API error message when the upload fails', async () => {
    mockedUploadFile.mockRejectedValue(new ApiError("Fichier trop volumineux.", 413));
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: 'Envoyer un fichier' }));

    expect(await screen.findByText('Erreur fichier : Fichier trop volumineux.')).toBeInTheDocument();
  });

  it('removes the file attached to the active article', async () => {
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: 'Retirer le fichier' }));

    await waitFor(() => expect(mockedRemoveFile).toHaveBeenCalledWith('article-1'));
  });

  it('shows the API error message when removing the file fails', async () => {
    mockedRemoveFile.mockRejectedValue(new ApiError('Suppression impossible.', 500));
    const user = userEvent.setup();
    render(<KnowledgePage />);
    await screen.findByText('Article actif : Consignes de sécurité');

    await user.click(screen.getByRole('button', { name: 'Retirer le fichier' }));

    expect(await screen.findByText('Erreur fichier : Suppression impossible.')).toBeInTheDocument();
  });
});
