import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { getProjectPlans, type ApiPlan } from '@/lib/plans-api';
import type { PlanPin } from './PlanViewer';
import { TicketPinModal, type PlanPinValue } from './TicketPinModal';

vi.mock('@/lib/plans-api', () => ({
  getProjectPlans: vi.fn(),
}));

// PlanViewer renders the plan on a <canvas> via pdfjs, which jsdom can't
// meaningfully exercise — it's stubbed here so TicketPinModal's own logic
// (plan selection, pin state, save/remove) can be tested without mocking
// canvas/pdf.js internals. PlanViewer itself is intentionally left untested
// for that reason (see coverage audit notes).
vi.mock('./PlanViewer', () => ({
  PlanViewer: ({
    onPageCountChange,
    onPick,
    pins,
  }: {
    onPageCountChange?: (count: number) => void;
    onPick?: (x: number, y: number) => void;
    pins: PlanPin[];
  }) => (
    <div data-testid="plan-viewer">
      <button type="button" onClick={() => onPick?.(0.4, 0.6)}>
        Simuler un clic sur le plan
      </button>
      <button type="button" onClick={() => onPageCountChange?.(3)}>
        Simuler un PDF de 3 pages
      </button>
      {pins.length > 0 ? <span data-testid="pin-count">{pins.length}</span> : null}
    </div>
  ),
}));

const mockedGetPlans = vi.mocked(getProjectPlans);

function apiPlan(overrides: Partial<ApiPlan> = {}): ApiPlan {
  return {
    id: 'plan-1',
    project_id: 'project-1',
    name: 'Plan RDC',
    discipline: null,
    file_url: '/uploads/plan-1.png',
    file_type: 'image/png',
    version: null,
    uploaded_at: '2026-01-01T00:00:00.000Z',
    uploader: { id: 'user-1', first_name: 'Alice', last_name: 'Martin', email: 'alice@example.com', avatar_url: null },
    ...overrides,
  };
}

beforeEach(() => {
  mockedGetPlans.mockReset();
});

function renderModal(
  props: Partial<{ currentPin: PlanPinValue | null; onClose: () => void; onSave: (pin: PlanPinValue) => void; onRemove: () => void }> = {},
) {
  const onClose = props.onClose ?? vi.fn();
  const onSave = props.onSave ?? vi.fn();
  const onRemove = props.onRemove;
  render(
    <TicketPinModal
      projectId="project-1"
      currentPin={props.currentPin === undefined ? null : props.currentPin}
      onClose={onClose}
      onSave={onSave}
      onRemove={onRemove}
    />,
  );
  return { onClose, onSave, onRemove };
}

describe('TicketPinModal — chargement des plans', () => {
  it('affiche un indicateur de chargement', () => {
    mockedGetPlans.mockReturnValue(new Promise(() => {}));
    renderModal();
    expect(screen.getByText('Chargement des plans...')).toBeInTheDocument();
  });

  it("affiche le message de l'ApiError en cas d'échec", async () => {
    mockedGetPlans.mockRejectedValue(new ApiError('Accès refusé.', 403));
    renderModal();
    expect(await screen.findByText('Accès refusé.')).toBeInTheDocument();
  });

  it('affiche un état vide sans plan disponible', async () => {
    mockedGetPlans.mockResolvedValue([]);
    renderModal();
    expect(await screen.findByText('Aucun plan disponible pour ce chantier.')).toBeInTheDocument();
  });

  it('sélectionne le premier plan par défaut', async () => {
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-1', name: 'Plan RDC' }), apiPlan({ id: 'plan-2', name: 'Plan R+1' })]);
    renderModal();

    expect(await screen.findByText('Plan RDC')).toBeInTheDocument();
    expect(await screen.findByTestId('plan-viewer')).toBeInTheDocument();
  });
});

describe('TicketPinModal — sélection du point', () => {
  it('désactive Enregistrer tant qu\'aucun point n\'est choisi', async () => {
    mockedGetPlans.mockResolvedValue([apiPlan()]);
    renderModal();

    await screen.findByTestId('plan-viewer');
    expect(screen.getByRole('button', { name: 'Enregistrer la position' })).toBeDisabled();
  });

  it('active Enregistrer après un clic sur le plan et enregistre le point choisi', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-1', file_type: 'image/png' })]);
    const { onSave, onClose } = renderModal();

    await screen.findByTestId('plan-viewer');
    await user.click(screen.getByText('Simuler un clic sur le plan'));
    expect(screen.getByRole('button', { name: 'Enregistrer la position' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Enregistrer la position' }));

    expect(onSave).toHaveBeenCalledWith({ planId: 'plan-1', planX: 0.4, planY: 0.6, planPage: null });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('inclut le numéro de page pour un plan PDF', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-pdf', file_type: 'application/pdf' })]);
    const { onSave } = renderModal();

    await screen.findByTestId('plan-viewer');
    await user.click(screen.getByText('Simuler un clic sur le plan'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer la position' }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ planId: 'plan-pdf', planPage: 1 }));
  });

  it('affiche un pin en attente une fois un point choisi', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([apiPlan()]);
    renderModal();

    await screen.findByTestId('plan-viewer');
    await user.click(screen.getByText('Simuler un clic sur le plan'));

    expect(screen.getByTestId('pin-count')).toHaveTextContent('1');
  });
});

describe('TicketPinModal — pagination PDF', () => {
  it('affiche les contrôles de pagination une fois le nombre de pages connu pour un PDF', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([apiPlan({ file_type: 'application/pdf' })]);
    renderModal();

    await screen.findByTestId('plan-viewer');
    await user.click(screen.getByText('Simuler un PDF de 3 pages'));

    expect(screen.getByText('Page 1 / 3')).toBeInTheDocument();
  });

  it('navigue vers la page suivante puis précédente', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([apiPlan({ file_type: 'application/pdf' })]);
    renderModal();

    await screen.findByTestId('plan-viewer');
    await user.click(screen.getByText('Simuler un PDF de 3 pages'));

    const nextButton = document.querySelector('svg.lucide-chevron-right')!.closest('button')!;
    const prevButton = document.querySelector('svg.lucide-chevron-left')!.closest('button')!;
    expect(prevButton).toBeDisabled();

    await user.click(nextButton);
    expect(screen.getByText('Page 2 / 3')).toBeInTheDocument();

    await user.click(prevButton);
    expect(screen.getByText('Page 1 / 3')).toBeInTheDocument();
  });
});

describe('TicketPinModal — pin existant', () => {
  it('pré-remplit la position depuis currentPin', async () => {
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-1', file_type: 'application/pdf' })]);
    renderModal({ currentPin: { planId: 'plan-1', planX: 0.2, planY: 0.3, planPage: 2 } });

    await screen.findByTestId('plan-viewer');
    expect(screen.getByTestId('pin-count')).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: 'Enregistrer la position' })).toBeEnabled();
  });

  it('affiche "Retirer du plan" seulement si onRemove est fourni et un pin existe déjà', async () => {
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-1' })]);
    renderModal({ currentPin: { planId: 'plan-1', planX: 0.2, planY: 0.3, planPage: null }, onRemove: vi.fn() });

    await screen.findByTestId('plan-viewer');
    expect(screen.getByText('Retirer du plan')).toBeInTheDocument();
  });

  it("n'affiche pas \"Retirer du plan\" sans onRemove", async () => {
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-1' })]);
    renderModal({ currentPin: { planId: 'plan-1', planX: 0.2, planY: 0.3, planPage: null }, onRemove: undefined });

    await screen.findByTestId('plan-viewer');
    expect(screen.queryByText('Retirer du plan')).not.toBeInTheDocument();
  });

  it('appelle onRemove puis onClose au clic sur "Retirer du plan"', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([apiPlan({ id: 'plan-1' })]);
    const { onRemove, onClose } = renderModal({
      currentPin: { planId: 'plan-1', planX: 0.2, planY: 0.3, planPage: null },
      onRemove: vi.fn(),
    });

    await screen.findByTestId('plan-viewer');
    await user.click(screen.getByText('Retirer du plan'));

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('TicketPinModal — fermeture', () => {
  it('appelle onClose au clic sur le bouton de fermeture', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([]);
    const { onClose } = renderModal();

    await screen.findByText('Aucun plan disponible pour ce chantier.');
    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur Annuler', async () => {
    const user = userEvent.setup();
    mockedGetPlans.mockResolvedValue([]);
    const { onClose } = renderModal();

    await screen.findByText('Aucun plan disponible pour ce chantier.');
    await user.click(screen.getByText('Annuler'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
