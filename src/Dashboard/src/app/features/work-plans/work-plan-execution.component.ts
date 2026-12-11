import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

import { getOfferError } from '../offers/utils/offer-error';
import { DashboardSitesService } from '../sites/services/dashboard-sites.service';
import { DashboardUserLookup } from '../users/models/dashboard-user-lookup.model';
import { DashboardUsersService } from '../users/services/dashboard-users.service';
import { WorkActivity, WorkPlanDetails } from './work-plan.models';
import { WorkPlanDialogComponent } from './work-plan-dialog.component';
import { WorkPlansService } from './work-plans.service';

interface ProgressEdit {
  original: WorkActivity;
  percent: number | null;
  note: string;
}

@Component({
  selector: 'app-work-plan-execution',
  imports: [FormsModule, DatePipe, DecimalPipe, MatButtonModule, WorkPlanDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './work-plan-execution.component.html',
  styleUrl: './work-plan-controls.css',
  styles: `
    table { min-inline-size: 41rem; }
    th[scope="row"] { width: 31%; }
    progress { inline-size: 5rem; margin-inline-end: .4rem; accent-color: var(--mat-sys-primary); }
    .work-note { white-space: pre-wrap; }
    .picker-option { display: flex; padding: .5rem; gap: .75rem; align-items: start; }
  `
})
export class WorkPlanExecutionComponent {
  private readonly service = inject(WorkPlansService);
  private readonly users = inject(DashboardUsersService);
  private readonly sites = inject(DashboardSitesService);
  readonly plan = input.required<WorkPlanDetails>();
  readonly isAdmin = input.required<boolean>();
  readonly supplementSelected = output<string>();
  readonly activitySearch = signal('');
  readonly completed = computed(() => this.plan().activities.filter(row => row.percent === 100).length);
  readonly visibleActivities = computed(() => {
    const term = this.activitySearch().trim().toLowerCase();
    return this.plan().activities.filter(row => [row.name, row.section, row.note]
      .some(value => value?.toLowerCase().includes(term)));
  });
  readonly assigning = signal(false);
  readonly search = signal('');
  readonly searching = signal(false);
  readonly searchError = signal('');
  readonly candidates = signal<readonly DashboardUserLookup[]>([]);
  readonly assignee = signal('');
  readonly feedback = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly editor = signal<ProgressEdit | null>(null);
  readonly currentActivity = computed(() => this.plan().activities.find(row => row.id === this.editor()?.original.id));
  readonly progressDirty = computed(() => {
    const edit = this.editor();
    return !!edit && (edit.percent !== edit.original.percent || edit.note !== (edit.original.note ?? ''));
  });
  readonly conflictMessage = computed(() => {
    const original = this.editor()?.original;
    const current = this.currentActivity();
    if (!original) return '';
    if (!current) return 'This activity was removed from the Work Plan.';
    return original.updatedAt !== current.updatedAt || original.percent !== current.percent || original.note !== current.note
      ? `Saved progress changed to ${current.percent}%. Saved note: ${current.note || 'None'}.`
      : '';
  });
  private searchTimer?: ReturnType<typeof setTimeout>;
  private searchRevision = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.searchTimer);
      this.searchRevision++;
    });
  }

  openAssignee(): void {
    this.error.set('');
    this.searchAssignee('');
    this.assigning.set(true);
  }

  searchAssignee(value: string): void {
    this.search.set(value);
    this.assignee.set('');
    this.searchError.set('');
    this.candidates.set([]);
    clearTimeout(this.searchTimer);
    const revision = ++this.searchRevision;
    const term = value.trim();
    this.searching.set(!!term);
    if (term) this.searchTimer = setTimeout(() => void this.findAssignees(term, revision), 250);
  }

  private async findAssignees(term: string, revision: number): Promise<void> {
    try {
      const [site, admins, workers] = await Promise.all([
        this.sites.getSiteById(this.plan().summary.siteId),
        this.users.searchUsers(term, 'Administrator'),
        this.users.searchWorkers(term)
      ]);
      if (revision !== this.searchRevision) return;
      const memberIds = new Set((site.accessUsers ?? []).map(member => member.id));
      const eligible = workers.filter(worker => memberIds.has(worker.id) || worker.id === site.managerId);
      this.candidates.set([...new Map([...admins, ...eligible].map(user => [user.id, user])).values()]);
    } catch (error) {
      if (revision === this.searchRevision) this.searchError.set(getOfferError(error, 'Team members could not be loaded.'));
    } finally {
      if (revision === this.searchRevision) this.searching.set(false);
    }
  }

  async assign(): Promise<void> {
    if (!this.assignee()) return;
    const { summary, version } = this.plan();
    if (await this.save(() => this.service.assign(summary.siteId, summary.proposalId, version, this.assignee()), 'Assignee updated.')) {
      this.assigning.set(false);
    }
  }

  async start(): Promise<void> {
    const { summary, version } = this.plan();
    await this.save(() => this.service.start(summary.siteId, summary.proposalId, version), 'Work started.');
  }

  openProgress(row: WorkActivity): void {
    this.error.set('');
    this.editor.set({ original: row, percent: row.percent, note: row.note ?? '' });
  }

  updateEditor(update: Partial<Pick<ProgressEdit, 'percent' | 'note'>>): void {
    this.editor.update(edit => edit && { ...edit, ...update });
  }

  useLatestProgress(row: WorkActivity): void {
    this.error.set('');
    this.editor.update(edit => edit && { ...edit, original: row });
  }

  async saveProgress(): Promise<void> {
    const edit = this.editor();
    if (!edit || !this.currentActivity() || this.conflictMessage()) return;
    if (edit.percent === null || !Number.isInteger(edit.percent) || edit.percent < 0 || edit.percent > 100) {
      this.error.set('Enter a whole percentage from 0 to 100.');
      return;
    }
    const { summary } = this.plan();
    const update = {
      expectedPercent: edit.original.percent,
      expectedNote: edit.original.note,
      expectedUpdatedAt: edit.original.updatedAt,
      percent: edit.percent,
      note: edit.note
    };
    if (await this.save(() => this.service.progress(summary.siteId, summary.proposalId, edit.original.id, update), 'Progress saved.')) {
      this.editor.set(null);
    }
  }

  private async save(action: () => Promise<void>, message: string): Promise<boolean> {
    if (this.busy()) return false;
    this.error.set('');
    this.feedback.set('');
    this.busy.set(true);
    try {
      await action();
      await this.service.refresh();
      this.feedback.set(message);
      return true;
    } catch (error) {
      this.error.set(getOfferError(error, 'The execution update could not be saved.'));
      if (error instanceof HttpErrorResponse && error.status === 409) await this.service.refresh();
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
