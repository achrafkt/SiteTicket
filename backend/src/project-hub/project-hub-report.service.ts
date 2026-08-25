import { Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { ProjectStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ProjectHubAccessService,
  ProjectHubActor,
} from './project-hub-access.service';

const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  preparation: 'Préparation',
  actif: 'Actif',
  suspendu: 'Suspendu',
  termine: 'Terminé',
  archive: 'Archivé',
};

const TASK_STATUS_LABELS: Record<string, string> = {
  todo: 'À faire',
  in_progress: 'En cours',
  done: 'Terminée',
};

const reportTaskSelect = { title: true, status: true } as const;

const reportTicketSelect = {
  is_blocking: true,
  schedule_impact_days: true,
  status: { select: { is_terminal: true } },
} as const;

function formatDate(date: Date | null): string {
  return date ? date.toLocaleDateString('fr-FR') : '—';
}

function formatAmount(amount: number): string {
  return `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} MAD`;
}

@Injectable()
export class ProjectHubReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProjectHubAccessService,
  ) {}

  async buildReport(
    projectId: string,
    actor: ProjectHubActor,
    generatedByEmail: string,
  ): Promise<{ stream: PDFKit.PDFDocument; filename: string }> {
    await this.access.assertCanView(projectId, actor);
    const canSeeBudget = this.access.canSeeBudget(actor);

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
        client_name: true,
        description: true,
        status: true,
        progress_percent: true,
        budget_planned: true,
        start_date: true,
        end_date_planned: true,
        end_date_actual: true,
        expenses: { select: { amount: true } },
        tasks: {
          select: reportTaskSelect,
          orderBy: [{ status: 'asc' }, { created_at: 'desc' }],
        },
      },
    });
    if (!project) {
      throw new NotFoundException('Chantier introuvable.');
    }

    const tickets = await this.prisma.ticket.findMany({
      where: { project_id: projectId },
      select: reportTicketSelect,
    });

    const doc = new PDFDocument({ margin: 50 });
    this.writeHeader(doc, project);
    this.writeAvancement(doc, project.progress_percent);
    this.writeInformations(doc, project);
    this.writeTasks(doc, project.tasks);
    if (canSeeBudget) {
      this.writeBudget(doc, project);
    }
    this.writeTickets(doc, tickets, canSeeBudget);
    this.writeFooter(doc, generatedByEmail);
    doc.end();

    return { stream: doc, filename: `rapport-${project.code}.pdf` };
  }

  private writeHeader(
    doc: PDFKit.PDFDocument,
    project: {
      name: string;
      code: string;
      address: string | null;
      status: ProjectStatus;
    },
  ) {
    doc.fontSize(20).text(project.name, { continued: false });
    doc
      .fontSize(10)
      .fillColor('#666666')
      .text(`${project.code} · ${PROJECT_STATUS_LABELS[project.status]}`);
    if (project.address) {
      doc.text(project.address);
    }
    doc.fillColor('#000000').moveDown(1);
  }

  private writeSectionTitle(doc: PDFKit.PDFDocument, title: string) {
    doc.moveDown(0.5).fontSize(13).text(title, { underline: true });
    doc.moveDown(0.3).fontSize(10);
  }

  private writeAvancement(doc: PDFKit.PDFDocument, progressPercent: number) {
    this.writeSectionTitle(doc, 'Avancement');
    doc.text(`${progressPercent}%`);
  }

  private writeInformations(
    doc: PDFKit.PDFDocument,
    project: {
      client_name: string | null;
      description: string | null;
      start_date: Date | null;
      end_date_planned: Date | null;
      end_date_actual: Date | null;
    },
  ) {
    this.writeSectionTitle(doc, 'Informations');
    doc.text(`Client / Maître d'ouvrage : ${project.client_name ?? '—'}`);
    doc.text(`Description : ${project.description ?? '—'}`);
    doc.text(`Date de début : ${formatDate(project.start_date)}`);
    doc.text(`Fin prévisionnelle : ${formatDate(project.end_date_planned)}`);

    const delayDays = this.getDelayDays(
      project.end_date_planned,
      project.end_date_actual,
    );
    const endActualLine = `Fin réelle : ${formatDate(project.end_date_actual)}`;
    doc.text(
      delayDays === null
        ? endActualLine
        : `${endActualLine} (${delayDays > 0 ? `Retard de ${delayDays} j` : 'Dans les délais'})`,
    );
  }

  private writeTasks(
    doc: PDFKit.PDFDocument,
    tasks: { title: string; status: string }[],
  ) {
    this.writeSectionTitle(doc, 'Tâches');
    if (tasks.length === 0) {
      doc.text('Aucune tâche.');
      return;
    }
    for (const task of tasks) {
      doc.text(
        `• ${task.title} — ${TASK_STATUS_LABELS[task.status] ?? task.status}`,
      );
    }
  }

  private writeBudget(
    doc: PDFKit.PDFDocument,
    project: { budget_planned: unknown; expenses: { amount: unknown }[] },
  ) {
    const planned =
      project.budget_planned === null || project.budget_planned === undefined
        ? null
        : Number(project.budget_planned);
    const spent = project.expenses.reduce(
      (sum, expense) => sum + Number(expense.amount),
      0,
    );
    const variance = planned === null ? null : planned - spent;

    this.writeSectionTitle(doc, 'Budget');
    doc.text(
      `Budget prévisionnel : ${planned === null ? '—' : formatAmount(planned)}`,
    );
    doc.text(`Dépensé : ${formatAmount(spent)}`);
    doc.text(`Écart : ${variance === null ? '—' : formatAmount(variance)}`);
  }

  private writeTickets(
    doc: PDFKit.PDFDocument,
    tickets: {
      is_blocking: boolean;
      schedule_impact_days: number | null;
      status: { is_terminal: boolean };
    }[],
    canSeeBudget: boolean,
  ) {
    const open = tickets.filter((ticket) => !ticket.status.is_terminal).length;
    const closed = tickets.filter((ticket) => ticket.status.is_terminal).length;
    const blocking = tickets.filter((ticket) => ticket.is_blocking).length;

    this.writeSectionTitle(doc, 'Tickets');
    doc.text(`Ouverts : ${open}`);
    doc.text(`Fermés : ${closed}`);
    doc.text(`Bloquants : ${blocking}`);

    if (canSeeBudget) {
      const scheduleImpactDaysTotal = tickets.reduce(
        (sum, ticket) => sum + (ticket.schedule_impact_days ?? 0),
        0,
      );
      doc.text(`Retard cumulé lié aux tickets : ${scheduleImpactDaysTotal} j`);
    }
  }

  private writeFooter(doc: PDFKit.PDFDocument, generatedByEmail: string) {
    doc
      .moveDown(1)
      .fontSize(8)
      .fillColor('#999999')
      .text(
        `Généré le ${new Date().toLocaleString('fr-FR')} par ${generatedByEmail}`,
      );
  }

  // Mirrors web/src/lib/project-hub-format.ts#getProjectDelayDays.
  private getDelayDays(
    endDatePlanned: Date | null,
    endDateActual: Date | null,
  ): number | null {
    if (!endDatePlanned || !endDateActual) return null;
    return Math.ceil(
      (endDateActual.getTime() - endDatePlanned.getTime()) /
        (24 * 60 * 60 * 1000),
    );
  }
}
