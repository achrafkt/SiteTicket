import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { uploadProjectPlan, type ApiPlan } from '@/lib/plans-api';
import { PlanUploadModal } from './PlanUploadModal';

vi.mock('@/lib/plans-api', () => ({
  uploadProjectPlan: vi.fn(),
}));

const mockedUpload = vi.mocked(uploadProjectPlan);

function apiPlan(overrides: Partial<ApiPlan> = {}): ApiPlan {
  return {
    id: 'plan-1',
    project_id: 'project-1',
    name: 'Plan RDC',
    discipline: null,
    file_url: '/uploads/plan-1.pdf',
    file_type: 'application/pdf',
    version: null,
    uploaded_at: '2026-01-01T00:00:00.000Z',
    uploader: { id: 'user-1', first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com', avatar_url: null },
    ...overrides,
  };
}

function fileOf(name: string, type: string, sizeBytes: number): File {
  const file = new File(['x'.repeat(Math.min(sizeBytes, 1024))], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

function fileInput(): HTMLInputElement {
  return document.getElementById('plan-upload-file-input') as HTMLInputElement;
}

beforeEach(() => {
  mockedUpload.mockReset();
});

function renderModal(onClose = vi.fn(), onUploaded = vi.fn()) {
  render(<PlanUploadModal projectId="project-1" onClose={onClose} onUploaded={onUploaded} />);
  return { onClose, onUploaded };
}

describe('PlanUploadModal — sélection de fichier', () => {
  it('rejette un type de fichier non autorisé', () => {
    renderModal();

    fireEvent.change(fileInput(), { target: { files: [fileOf('malware.exe', 'application/x-msdownload', 1024)] } });

    expect(screen.getByText('Types acceptés : images (JPEG, PNG, WebP) ou PDF.')).toBeInTheDocument();
    expect(screen.queryByText('malware.exe')).not.toBeInTheDocument();
  });

  it('rejette un fichier dépassant la taille maximale', () => {
    renderModal();

    fireEvent.change(fileInput(), { target: { files: [fileOf('plan.pdf', 'application/pdf', 21 * 1024 * 1024)] } });

    expect(screen.getByText('Taille maximale : 20 Mo.')).toBeInTheDocument();
  });

  it('accepte un fichier valide et pré-remplit le nom depuis le nom de fichier', () => {
    renderModal();

    fireEvent.change(fileInput(), { target: { files: [fileOf('Plan RDC.pdf', 'application/pdf', 1024)] } });

    expect(screen.getByText('Plan RDC.pdf')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('ex : Plan RDC')).toHaveValue('Plan RDC');
  });

  it('ne remplace pas un nom déjà saisi manuellement', async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(screen.getByPlaceholderText('ex : Plan RDC'), 'Mon nom personnalisé');
    fireEvent.change(fileInput(), { target: { files: [fileOf('plan.pdf', 'application/pdf', 1024)] } });

    expect(screen.getByPlaceholderText('ex : Plan RDC')).toHaveValue('Mon nom personnalisé');
  });
});

describe('PlanUploadModal — soumission', () => {
  it('désactive le bouton Envoyer sans fichier ou sans nom', () => {
    renderModal();
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  });

  it('envoie le plan avec le fichier, le nom, la discipline et la version', async () => {
    const user = userEvent.setup();
    mockedUpload.mockResolvedValue(apiPlan({ id: 'plan-new', name: 'Plan RDC' }));
    const { onUploaded } = renderModal();

    fireEvent.change(fileInput(), { target: { files: [fileOf('plan.pdf', 'application/pdf', 1024)] } });
    await user.clear(screen.getByPlaceholderText('ex : Plan RDC'));
    await user.type(screen.getByPlaceholderText('ex : Plan RDC'), 'Plan RDC');
    await user.type(screen.getByPlaceholderText('ex : Architecture, Électricité, VRD...'), 'Architecture');
    await user.type(screen.getByPlaceholderText('ex : Indice C, Rev.2...'), 'Rev.1');
    await user.click(screen.getByRole('button', { name: 'Envoyer' }));

    await waitFor(() =>
      expect(mockedUpload).toHaveBeenCalledWith('project-1', {
        file: expect.any(File),
        name: 'Plan RDC',
        discipline: 'Architecture',
        version: 'Rev.1',
      }),
    );
    expect(onUploaded).toHaveBeenCalledWith(expect.objectContaining({ id: 'plan-new' }));
  });

  it("affiche le message de l'ApiError si l'envoi échoue", async () => {
    const user = userEvent.setup();
    mockedUpload.mockRejectedValue(new ApiError('Format de fichier invalide.', 422));
    renderModal();

    fireEvent.change(fileInput(), { target: { files: [fileOf('plan.pdf', 'application/pdf', 1024)] } });
    await user.click(screen.getByRole('button', { name: 'Envoyer' }));

    expect(await screen.findByText('Format de fichier invalide.')).toBeInTheDocument();
  });

  it("affiche un message d'erreur générique pour une erreur non-ApiError", async () => {
    const user = userEvent.setup();
    mockedUpload.mockRejectedValue(new Error('network down'));
    renderModal();

    fireEvent.change(fileInput(), { target: { files: [fileOf('plan.pdf', 'application/pdf', 1024)] } });
    await user.click(screen.getByRole('button', { name: 'Envoyer' }));

    expect(await screen.findByText('Impossible d’envoyer ce plan.')).toBeInTheDocument();
  });
});

describe('PlanUploadModal — fermeture', () => {
  it('appelle onClose au clic sur le bouton de fermeture', async () => {
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur le fond, mais pas au clic dans le panneau', async () => {
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(screen.getByText('Ajouter un plan'));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(document.querySelector('.fixed.inset-0')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur Annuler', async () => {
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(screen.getByText('Annuler'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
