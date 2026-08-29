import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { KnowledgeArticle } from '@/types/knowledge';
import { ArticleList } from './ArticleList';

function makeArticle(overrides: Partial<KnowledgeArticle> = {}): KnowledgeArticle {
  return {
    id: 'article-1',
    title: 'Consignes chantier',
    content: 'Contenu de test',
    category: { id: 'cat-1', code: 'SAFETY_SHEET', name: 'Sécurité' },
    visibleRoles: [],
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

function renderList(props: Partial<Parameters<typeof ArticleList>[0]> = {}) {
  const onSelect = props.onSelect ?? vi.fn();
  const onCreate = props.onCreate ?? vi.fn();
  render(
    <ArticleList
      articles={props.articles ?? []}
      activeArticleId={props.activeArticleId ?? null}
      onSelect={onSelect}
      canManage={props.canManage ?? true}
      onCreate={onCreate}
    />,
  );
  return { onSelect, onCreate };
}

describe('ArticleList — état vide', () => {
  it('affiche "Aucun article." sans article', () => {
    renderList({ articles: [] });
    expect(screen.getByText('Aucun article.')).toBeInTheDocument();
    expect(screen.getByText('0 article(s)')).toBeInTheDocument();
  });
});

describe('ArticleList — liste', () => {
  it('affiche le titre, la catégorie et la date de mise à jour de chaque article', () => {
    renderList({
      articles: [makeArticle({ title: 'Procédure incendie', category: { id: 'cat-1', code: 'SAFETY_SHEET', name: 'Sécurité' } })],
    });

    expect(screen.getByText('Procédure incendie')).toBeInTheDocument();
    expect(screen.getByText('Sécurité')).toBeInTheDocument();
    expect(screen.getByText(/Mis à jour le/)).toBeInTheDocument();
    expect(screen.getByText('1 article(s)')).toBeInTheDocument();
  });

  it('trie les articles du plus récemment mis à jour au plus ancien', () => {
    renderList({
      articles: [
        makeArticle({ id: 'a1', title: 'Ancien', updatedAt: '2026-01-01T00:00:00.000Z' }),
        makeArticle({ id: 'a2', title: 'Récent', updatedAt: '2026-02-01T00:00:00.000Z' }),
      ],
    });

    const titles = screen.getAllByRole('button').map((button) => button.textContent);
    expect(titles.findIndex((text) => text?.includes('Récent'))).toBeLessThan(
      titles.findIndex((text) => text?.includes('Ancien')),
    );
  });

  it('met en évidence l\'article actif', () => {
    renderList({ articles: [makeArticle({ id: 'a1', title: 'Sélectionné' })], activeArticleId: 'a1' });

    const button = screen.getByText('Sélectionné').closest('button')!;
    expect(button.className).toContain('bg-blue-50');
  });

  it('appelle onSelect avec l\'id au clic sur un article', async () => {
    const user = userEvent.setup();
    const { onSelect } = renderList({ articles: [makeArticle({ id: 'a1', title: 'Consignes' })] });

    await user.click(screen.getByText('Consignes'));
    expect(onSelect).toHaveBeenCalledWith('a1');
  });
});

describe('ArticleList — recherche', () => {
  it('filtre par titre', async () => {
    const user = userEvent.setup();
    renderList({
      articles: [
        makeArticle({ id: 'a1', title: 'Fuite au sous-sol', content: 'texte a' }),
        makeArticle({ id: 'a2', title: 'Fissure façade', content: 'texte b' }),
      ],
    });

    await user.type(screen.getByPlaceholderText('Rechercher un article...'), 'fissure');

    expect(screen.getByText('Fissure façade')).toBeInTheDocument();
    expect(screen.queryByText('Fuite au sous-sol')).not.toBeInTheDocument();
    expect(screen.getByText('1 article(s)')).toBeInTheDocument();
  });

  it('filtre par contenu quand le titre ne correspond pas', async () => {
    const user = userEvent.setup();
    renderList({
      articles: [
        makeArticle({ id: 'a1', title: 'Article A', content: 'mention spéciale ici' }),
        makeArticle({ id: 'a2', title: 'Article B', content: 'rien de pertinent' }),
      ],
    });

    await user.type(screen.getByPlaceholderText('Rechercher un article...'), 'spéciale');

    expect(screen.getByText('Article A')).toBeInTheDocument();
    expect(screen.queryByText('Article B')).not.toBeInTheDocument();
  });

  it('affiche l\'état vide quand aucun article ne correspond à la recherche', async () => {
    const user = userEvent.setup();
    renderList({ articles: [makeArticle({ title: 'Article A' })] });

    await user.type(screen.getByPlaceholderText('Rechercher un article...'), 'introuvable');

    expect(screen.getByText('Aucun article.')).toBeInTheDocument();
  });

  it('la recherche ignore la casse et les espaces superflus', async () => {
    const user = userEvent.setup();
    renderList({ articles: [makeArticle({ title: 'Consignes Chantier' })] });

    await user.type(screen.getByPlaceholderText('Rechercher un article...'), '  CONSIGNES  ');

    expect(screen.getByText('Consignes Chantier')).toBeInTheDocument();
  });
});

describe('ArticleList — création (RBAC)', () => {
  it('affiche "Nouvel article" quand canManage est vrai', () => {
    renderList({ canManage: true });
    expect(screen.getByText('Nouvel article')).toBeInTheDocument();
  });

  it('masque "Nouvel article" quand canManage est faux', () => {
    renderList({ canManage: false });
    expect(screen.queryByText('Nouvel article')).not.toBeInTheDocument();
  });

  it('appelle onCreate au clic sur "Nouvel article"', async () => {
    const user = userEvent.setup();
    const { onCreate } = renderList({ canManage: true });

    await user.click(screen.getByText('Nouvel article'));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });
});
