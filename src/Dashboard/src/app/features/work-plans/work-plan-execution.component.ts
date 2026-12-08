import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

import { getOfferError } from '../offers/utils/offer-error';
import { DashboardUserLookup } from '../users/models/dashboard-user-lookup.model';
import { DashboardUsersService } from '../users/services/dashboard-users.service';
import { WorkActivity, WorkPlanDetails } from './work-plan.models';
import { WorkPlansService } from './work-plans.service';

interface ProgressEdit {
  original: WorkActivity;
  percent: number | null;
  note: string;
}

@Component({
  selector: 'app-work-plan-execution',
  imports: [FormsModule, DatePipe, DecimalPipe, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './work-plan-execution.component.html',
  styleUrl: './work-plan-controls.css'
})
export class WorkPlanExecutionComponent {
  private readonly service = inject(WorkPlansService);
  private readonly users = inject(DashboardUsersService);
  readonly plan = input.required<WorkPlanDetails>();
  readonly isAdmin = input.required<boolean>();
  readonly search = signal('');
  readonly candidates = signal<readonly DashboardUserLookup[]>([]);
  readonly assignee = signal('');
  readonly feedback = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly edits = signal<ReadonlyMap<string, ProgressEdit>>(new Map());

  async searchAssignee(): Promise<void> {
    const term = this.search().trim();
    this.assignee.set('');
    this.error.set('');
    try {
      const results = await this.users.searchUsersByRoles(term, ['Administrator', 'Worker']);
      if (this.search().trim() === term) {
        this.candidates.set(results);
      }
    } catch (error) {
      this.error.set(getOfferError(error, 'Users could not be loaded.'));
    }
  }

  async assign(): Promise<void> {
    const plan = this.plan();
    await this.save(() => this.service.assign(plan.summary.siteId, plan.summary.proposalId,
      plan.version, this.assignee()), 'Assignee updated.');
  }

  async start(): Promise<void> {
    const plan = this.plan();
    await this.save(() => this.service.start(plan.summary.siteId, plan.summary.proposalId,
      plan.version), 'Work started.');
  }

  edit(row: WorkActivity, update: Partial<{ percent: number | null; note: string }>): void {
    this.edits.update(edits => new Map(edits).set(row.id, { ...this.values(row), ...update }));
  }

  values(row: WorkActivity): ProgressEdit {
    return this.edits().get(row.id) ?? { original: row, percent: row.percent, note: row.note ?? '' };
  }

  hasConflict(row: WorkActivity): boolean {
    const original = this.edits().get(row.id)?.original;
    return original !== undefined && (original.updatedAt !== row.updatedAt
      || original.percent !== row.percent || original.note !== row.note);
  }

  discardEdit(rowId: string): void {
    this.edits.update(edits => {
      const remaining = new Map(edits);
      remaining.delete(rowId);
      return remaining;
    });
  }

  async progress(row: WorkActivity): Promise<void> {
    const values = this.values(row);
    const plan = this.plan();
    if (values.percent === null || !Number.isInteger(values.percent) || values.percent < 0 || values.percent > 100) {
      this.error.set('Enter a whole percentage from 0 to 100.');
      return;
    }

    const update = {
      expectedPercent: values.original.percent,
      expectedNote: values.original.note,
      expectedUpdatedAt: values.original.updatedAt,
      percent: values.percent,
      note: values.note
    };
    const saved = await this.save(() => this.service.progress(plan.summary.siteId, plan.summary.proposalId,
      row.id, update), 'Progress saved.');
    if (saved) {
      this.discardEdit(row.id);
    }
  }

  private async save(action: () => Promise<void>, message: string): Promise<boolean> {
    if (this.busy()) {
      return false;
    }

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
      if (error instanceof HttpErrorResponse && error.status === 409) {
        await this.service.refresh();
      }
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
