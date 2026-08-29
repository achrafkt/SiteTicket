import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnalyticsProjectRef } from '@/types/analytics';
import type { TicketType } from '@/types/ticket';
import { AnalyticsFilterBar } from './AnalyticsFilterBar';

const PROJECTS: AnalyticsProjectRef[] = [{ id: 'project-1', name: 'Chantier A', code: 'CA1' }];
const TICKET_TYPES: TicketType[] = [{ id: 'type-1', code: 'RFI', name: 'RFI', requiresApprovalChain: false }];

function renderBar(props: Partial<Parameters<typeof AnalyticsFilterBar>[0]> = {}) {
  const onProjectChange = props.onProjectChange ?? vi.fn();
  const onDatePresetChange = props.onDatePresetChange ?? vi.fn();
  const onTicketTypeChange = props.onTicketTypeChange ?? vi.fn();
  render(
    <AnalyticsFilterBar
      projects={props.projects ?? PROJECTS}
      ticketTypes={props.ticketTypes ?? TICKET_TYPES}
      projectId={props.projectId === undefined ? null : props.projectId}
      onProjectChange={onProjectChange}
      datePreset={props.datePreset ?? '90d'}
      onDatePresetChange={onDatePresetChange}
      ticketTypeId={props.ticketTypeId === undefined ? null : props.ticketTypeId}
      onTicketTypeChange={onTicketTypeChange}
    />,
  );
  return { onProjectChange, onDatePresetChange, onTicketTypeChange };
}

describe('AnalyticsFilterBar — sélection', () => {
  it('affiche les placeholders par défaut sans filtre actif', () => {
    renderBar();
    expect(screen.getByText('Tous les chantiers')).toBeInTheDocument();
    expect(screen.getByText('90 derniers jours')).toBeInTheDocument();
    expect(screen.getByText('Tous les types')).toBeInTheDocument();
  });

  it('sélectionne un chantier et appelle onProjectChange avec son id', async () => {
    const user = userEvent.setup();
    const { onProjectChange } = renderBar();

    await user.click(screen.getByText('Tous les chantiers'));
    await user.click(screen.getByText('Chantier A'));

    expect(onProjectChange).toHaveBeenCalledWith('project-1');
  });

  it('revient à null en resélectionnant "Tous les chantiers"', async () => {
    const user = userEvent.setup();
    const { onProjectChange } = renderBar({ projectId: 'project-1' });

    await user.click(screen.getByText('Chantier A'));
    await user.click(screen.getByText('Tous les chantiers'));

    expect(onProjectChange).toHaveBeenCalledWith(null);
  });

  it('change le préréglage de dates et appelle onDatePresetChange', async () => {
    const user = userEvent.setup();
    const { onDatePresetChange } = renderBar();

    await user.click(screen.getByText('90 derniers jours'));
    await user.click(screen.getByText('30 derniers jours'));

    expect(onDatePresetChange).toHaveBeenCalledWith('30d');
  });

  it('sélectionne un type de ticket et appelle onTicketTypeChange avec son id', async () => {
    const user = userEvent.setup();
    const { onTicketTypeChange } = renderBar();

    await user.click(screen.getByText('Tous les types'));
    await user.click(screen.getByText('RFI'));

    expect(onTicketTypeChange).toHaveBeenCalledWith('type-1');
  });
});

describe('AnalyticsFilterBar — réinitialisation', () => {
  it('masque "Réinitialiser" sans filtre actif', () => {
    renderBar({ projectId: null, ticketTypeId: null, datePreset: '90d' });
    expect(screen.queryByText('Réinitialiser')).not.toBeInTheDocument();
  });

  it('affiche "Réinitialiser" quand un chantier est filtré', () => {
    renderBar({ projectId: 'project-1' });
    expect(screen.getByText('Réinitialiser')).toBeInTheDocument();
  });

  it('affiche "Réinitialiser" quand un type de ticket est filtré', () => {
    renderBar({ ticketTypeId: 'type-1' });
    expect(screen.getByText('Réinitialiser')).toBeInTheDocument();
  });

  it('affiche "Réinitialiser" quand le préréglage de dates diffère de 90d', () => {
    renderBar({ datePreset: '30d' });
    expect(screen.getByText('Réinitialiser')).toBeInTheDocument();
  });

  it('réinitialise les trois filtres au clic', async () => {
    const user = userEvent.setup();
    const { onProjectChange, onTicketTypeChange, onDatePresetChange } = renderBar({
      projectId: 'project-1',
      ticketTypeId: 'type-1',
      datePreset: 'year',
    });

    await user.click(screen.getByText('Réinitialiser'));

    expect(onProjectChange).toHaveBeenCalledWith(null);
    expect(onTicketTypeChange).toHaveBeenCalledWith(null);
    expect(onDatePresetChange).toHaveBeenCalledWith('90d');
  });
});
