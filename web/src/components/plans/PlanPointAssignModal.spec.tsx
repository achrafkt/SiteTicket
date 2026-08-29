import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTicketStore } from '@/store/ticket-store';
import { makeTicket } from '@/test-utils/fixtures';
import type { TicketType } from '@/types/ticket';
import { PlanPointAssignModal } from './PlanPointAssignModal';

function makeType(overrides: Partial<TicketType> = {}): TicketType {
  return {
    id: 'type-rfi',
    code: 'RFI',
    name: 'RFI',
    requiresApprovalChain: false,
    ...overrides,
  };
}

function setupStore(overrides: Partial<ReturnType<typeof useTicketStore.getState>> = {}) {
  const state = {
    tickets: [],
    types: [makeType()],
    setTicketPlanPin: vi.fn(),
    setActiveTicketId: vi.fn(),
    toggleDetailsPanel: vi.fn(),
    openCreateTicketPanel: vi.fn(),
    ...overrides,
  };
  useTicketStore.setState(state);
  return state;
}

beforeEach(() => {
  setupStore();
});

function renderModal(onClose = vi.fn()) {
  render(
    <PlanPointAssignModal
      projectId="project-1"
      planId="plan-1"
      planX={10}
      planY={20}
      planPage={1}
      onClose={onClose}
    />,
  );
  return { onClose };
}

describe('PlanPointAssignModal — recherche de tickets existants', () => {
  it("n'affiche que les tickets du chantier courant", () => {
    setupStore({
      tickets: [
        makeTicket({ id: 't1', reference: 'T-1', title: 'Fuite', project: { id: 'project-1', name: 'A', code: 'A' } }),
        makeTicket({ id: 't2', reference: 'T-2', title: 'Autre chantier', project: { id: 'project-2', name: 'B', code: 'B' } }),
      ],
    });
    renderModal();

    expect(screen.getByText('Fuite')).toBeInTheDocument();
    expect(screen.queryByText('Autre chantier')).not.toBeInTheDocument();
  });

  it('affiche un message quand aucun ticket ne correspond', () => {
    setupStore({ tickets: [] });
    renderModal();

    expect(screen.getByText('Aucun ticket trouvé.')).toBeInTheDocument();
  });

  it('filtre les tickets par titre ou référence saisis', async () => {
    const user = userEvent.setup();
    setupStore({
      tickets: [
        makeTicket({ id: 't1', reference: 'T-1', title: 'Fuite au sous-sol', project: { id: 'project-1', name: 'A', code: 'A' } }),
        makeTicket({ id: 't2', reference: 'T-2', title: 'Fissure façade', project: { id: 'project-1', name: 'A', code: 'A' } }),
      ],
    });
    renderModal();

    await user.type(screen.getByPlaceholderText('Rechercher un ticket de ce chantier...'), 'fissure');

    expect(screen.getByText('Fissure façade')).toBeInTheDocument();
    expect(screen.queryByText('Fuite au sous-sol')).not.toBeInTheDocument();
  });

  it('signale un ticket déjà épinglé sur un plan', () => {
    setupStore({
      tickets: [
        makeTicket({ id: 't1', reference: 'T-1', title: 'Fuite', project: { id: 'project-1', name: 'A', code: 'A' }, planId: 'plan-2' }),
      ],
    });
    renderModal();

    expect(screen.getByText('déjà épinglé')).toBeInTheDocument();
  });

  it('sélectionne un ticket existant : épingle, active, ouvre le panneau et ferme la modale', async () => {
    const user = userEvent.setup();
    const store = setupStore({
      tickets: [makeTicket({ id: 't1', reference: 'T-1', title: 'Fuite', project: { id: 'project-1', name: 'A', code: 'A' } })],
    });
    const { onClose } = renderModal();

    await user.click(screen.getByText('Fuite'));

    expect(store.setTicketPlanPin).toHaveBeenCalledWith('t1', {
      planId: 'plan-1',
      planX: 10,
      planY: 20,
      planPage: 1,
    });
    expect(store.setActiveTicketId).toHaveBeenCalledWith('t1');
    expect(store.toggleDetailsPanel).toHaveBeenCalledWith(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('PlanPointAssignModal — création de nouveau ticket', () => {
  it('liste les types de ticket disponibles', () => {
    setupStore({ types: [makeType({ id: 'type-rfi', name: 'RFI' }), makeType({ id: 'type-safety', code: 'SAFETY', name: 'Sécurité' })] });
    renderModal();

    expect(screen.getByText('RFI')).toBeInTheDocument();
    expect(screen.getByText('Sécurité')).toBeInTheDocument();
  });

  it('crée un nouveau ticket au clic sur un type : ouvre le panneau de création avec le point de plan et ferme la modale', async () => {
    const user = userEvent.setup();
    const store = setupStore({ types: [makeType({ id: 'type-rfi', name: 'RFI' })] });
    const { onClose } = renderModal();

    await user.click(screen.getByText('RFI'));

    expect(store.openCreateTicketPanel).toHaveBeenCalledWith('type-rfi', undefined, {
      projectId: 'project-1',
      planId: 'plan-1',
      planX: 10,
      planY: 20,
      planPage: 1,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('PlanPointAssignModal — fermeture', () => {
  it('appelle onClose au clic sur le bouton de fermeture', async () => {
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(document.querySelector('svg.lucide-x')!.closest('button')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('appelle onClose au clic sur le fond, mais pas au clic dans le panneau', async () => {
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(screen.getByText('Épingler un ticket ici'));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(document.querySelector('.fixed.inset-0')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
