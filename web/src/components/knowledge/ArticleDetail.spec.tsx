import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore } from '@/store/ticket-store';
import type { ApiRole } from '@/lib/admin-api';
import type { KnowledgeArticle } from '@/types/knowledge';
import { ArticleDetail } from './ArticleDetail';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

const ROLES: ApiRole[] = [
  { id: 'role-1', code: 'moe', name: 'MOE', description: null },
  { id: 'role-2', code: 'qse', name: 'QSE', description: null },
];

function makeArticle(overrides: Partial<KnowledgeArticle> = {}): KnowledgeArticle {
  return {
    id: 'article-1',
    title: 'Consignes chantier',
    content: 'Contenu de test\nsur plusieurs lignes',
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
    updatedAt: '2026-01-05T10:00:00.000Z',
    ...overrides,
  };
}

function fileOf(name: string, type: string, sizeBytes: number): File {
  const file = new File(['x'.repeat(Math.min(sizeBytes, 1024))], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

beforeEach(() => {
  pushMock.mockReset();
  useTicketStore.setState({ setActiveTicketId: vi.fn() });
});

function renderDetail(props: Partial<Parameters<typeof ArticleDetail>[0]> = {}) {
  const onEdit = props.onEdit ?? vi.fn();
  const onDelete = props.onDelete ?? vi.fn();
  const onUploadFile = props.onUploadFile ?? vi.fn();
  const onRemoveFile = props.onRemoveFile ?? vi.fn();
  render(
    <ArticleDetail
      article={props.article === undefined ? makeArticle() : props.article}
      roles={props.roles ?? ROLES}
      canManage={props.canManage ?? true}
      onEdit={onEdit}
      onDelete={onDelete}
      isDeleting={props.isDeleting ?? false}
      onUploadFile={onUploadFile}
      onRemoveFile={onRemoveFile}
      isUploadingFile={props.isUploadingFile ?? false}
      fileError={props.fileError ?? null}
    />,
  );
  return { onEdit, onDelete, onUploadFile, onRemoveFile };
}

describe('ArticleDetail — état vide', () => {
  it("invite à sélectionner un article quand aucun n'est fourni", () => {
    renderDetail({ article: null });
    expect(screen.getByText('Sélectionnez un article pour afficher son contenu.')).toBeInTheDocument();
  });
});

describe('ArticleDetail — contenu', () => {
  it("affiche le titre, l'auteur et le contenu de l'article", () => {
    renderDetail({ article: makeArticle({ title: 'Procédure incendie', content: 'Ne pas paniquer' }) });

    expect(screen.getByText('Procédure incendie')).toBeInTheDocument();
    expect(screen.getByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('Ne pas paniquer')).toBeInTheDocument();
  });

  it("affiche 'Tous les rôles' quand aucune visibilité restreinte", () => {
    renderDetail({ article: makeArticle({ visibleRoles: [] }) });
    expect(screen.getByText('Tous les rôles')).toBeInTheDocument();
  });

  it('résout les codes de rôles visibles en noms lisibles', () => {
    renderDetail({ article: makeArticle({ visibleRoles: ['moe', 'qse'] }) });
    expect(screen.getByText('MOE, QSE')).toBeInTheDocument();
  });

  it('retombe sur le code brut si le rôle est introuvable', () => {
    renderDetail({ article: makeArticle({ visibleRoles: ['unknown_role'] }), roles: [] });
    expect(screen.getByText('unknown_role')).toBeInTheDocument();
  });

  it("affiche la date de validité quand elle est définie", () => {
    renderDetail({ article: makeArticle({ validUntil: '2026-06-15T00:00:00.000Z' }) });
    expect(screen.getByText(/Valide jusqu'au/)).toBeInTheDocument();
  });
});

describe('ArticleDetail — actions de gestion', () => {
  it('masque les actions de gestion quand canManage est faux', () => {
    renderDetail({ canManage: false });
    expect(screen.queryByText('Modifier')).not.toBeInTheDocument();
    expect(screen.queryByText('Supprimer')).not.toBeInTheDocument();
  });

  it('appelle onEdit au clic sur Modifier', async () => {
    const user = userEvent.setup();
    const { onEdit } = renderDetail();

    await user.click(screen.getByText('Modifier'));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('appelle onDelete au clic sur Supprimer', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderDetail();

    await user.click(screen.getByText('Supprimer'));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('désactive le bouton Supprimer pendant la suppression', () => {
    renderDetail({ isDeleting: true });
    expect(screen.getByRole('button', { name: /Supprimer/ })).toBeDisabled();
  });
});

describe('ArticleDetail — fichier joint', () => {
  it("affiche 'Aucun fichier joint' sans droits de gestion et sans fichier", () => {
    renderDetail({ canManage: false, article: makeArticle({ fileUrl: null }) });
    expect(screen.getByText('Aucun fichier joint.')).toBeInTheDocument();
  });

  it('affiche le nom et la taille du fichier joint existant', () => {
    renderDetail({
      article: makeArticle({ fileUrl: '/files/plan.pdf', fileName: 'plan.pdf', fileSize: 2048 }),
    });

    expect(screen.getByText('plan.pdf')).toBeInTheDocument();
    expect(screen.getByText('2 Ko')).toBeInTheDocument();
  });

  it('appelle onRemoveFile au clic sur retirer le fichier', async () => {
    const user = userEvent.setup();
    const { onRemoveFile } = renderDetail({
      article: makeArticle({ fileUrl: '/files/plan.pdf', fileName: 'plan.pdf' }),
    });

    await user.click(screen.getByTitle('Retirer le fichier'));
    expect(onRemoveFile).toHaveBeenCalledTimes(1);
  });

  it('rejette un type de fichier non supporté', () => {
    renderDetail({ article: makeArticle({ fileUrl: null }) });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [fileOf('malware.exe', 'application/x-msdownload', 1024)] } });

    expect(screen.getByText('Type de fichier non supporté.')).toBeInTheDocument();
  });

  it('rejette un fichier dépassant la taille maximale', () => {
    renderDetail({ article: makeArticle({ fileUrl: null }) });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [fileOf('plan.pdf', 'application/pdf', 21 * 1024 * 1024)] } });

    expect(screen.getByText('Taille maximale : 20 Mo.')).toBeInTheDocument();
  });

  it('appelle onUploadFile pour un fichier valide', () => {
    const { onUploadFile } = renderDetail({ article: makeArticle({ fileUrl: null }) });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = fileOf('plan.pdf', 'application/pdf', 1024);
    fireEvent.change(input, { target: { files: [file] } });

    expect(onUploadFile).toHaveBeenCalledWith(file);
  });

  it("affiche l'erreur d'upload transmise via fileError", () => {
    renderDetail({ article: makeArticle({ fileUrl: null }), fileError: 'Le serveur a refusé le fichier.' });
    expect(screen.getByText('Le serveur a refusé le fichier.')).toBeInTheDocument();
  });
});

describe('ArticleDetail — origine (ticket source)', () => {
  it("n'affiche pas de section origine sans ticket source", () => {
    renderDetail({ article: makeArticle({ sourceTicketId: null }) });
    expect(screen.queryByText(/Créé depuis le ticket/)).not.toBeInTheDocument();
  });

  it('navigue vers le ticket source au clic', async () => {
    const user = userEvent.setup();
    const store = useTicketStore.getState();
    renderDetail({
      article: makeArticle({ sourceTicketId: 'ticket-1', sourceTicketReference: 'T-42' }),
    });

    await user.click(screen.getByText(/Créé depuis le ticket T-42/));

    expect(store.setActiveTicketId).toHaveBeenCalledWith('ticket-1');
    expect(pushMock).toHaveBeenCalledWith('/helpdesk');
  });
});
