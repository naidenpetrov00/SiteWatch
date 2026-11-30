import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { QueryClient } from '@tanstack/angular-query-experimental';
import { firstValueFrom } from 'rxjs';

import { buildApiUrl } from '../../core/api/api-url';
import { AuthSessionService } from '../../core/auth/services/auth-session.service';
import {
  DashboardInsuranceRequest,
  ExpiringPolicy,
  InsurancePage,
  InsurancePolicy,
  InsuranceSite,
  PolicyInput,
  PolicyView,
  RequestFilter,
  RequestTransition
} from './insurance.models';

@Injectable({ providedIn: 'root' })
export class InsuranceService {
  private readonly http = inject(HttpClient);
  private readonly queryClient = inject(QueryClient);
  private readonly session = inject(AuthSessionService);
  readonly userId = this.session.userId;

  queueOptions(siteId: string, status: RequestFilter, pageIndex: number, pageSize: number) {
    let params = new HttpParams().set('pageIndex', pageIndex).set('pageSize', pageSize);
    if (siteId) params = params.set('siteId', siteId);
    if (status !== 'open') params = params.set('status', status);
    return {
      queryKey: this.key('requests', 'queue', siteId, status, pageIndex, pageSize),
      queryFn: () => firstValueFrom(this.http.get<InsurancePage<DashboardInsuranceRequest>>(
        buildApiUrl('/dashboard/insurance/requests'), { params }
      ))
    };
  }

  requestOptions(siteId: string, requestId: string) {
    return {
      queryKey: this.key('requests', 'detail', siteId, requestId),
      queryFn: () => this.get<DashboardInsuranceRequest>(this.sitePath(siteId, `/requests/${requestId}`))
    };
  }

  expiringOptions(pageIndex: number, pageSize: number) {
    const params = new HttpParams().set('pageIndex', pageIndex).set('pageSize', pageSize);
    return {
      queryKey: this.key('expiring', pageIndex, pageSize),
      queryFn: () => firstValueFrom(this.http.get<InsurancePage<ExpiringPolicy>>(
        buildApiUrl('/dashboard/insurance/policies/expiring'), { params }
      ))
    };
  }

  policiesOptions(siteId: string, view: PolicyView) {
    return {
      queryKey: this.key('policies', siteId, 'list', view),
      enabled: Boolean(siteId),
      queryFn: () => this.get<readonly InsurancePolicy[]>(this.sitePath(siteId, `/policies?view=${view}`))
    };
  }

  policyOptions(siteId: string, policyId: string) {
    return {
      queryKey: this.key('policies', siteId, 'detail', policyId),
      enabled: Boolean(siteId && policyId),
      queryFn: () => this.get<InsurancePolicy>(this.policyPath(siteId, policyId))
    };
  }

  managedSitesOptions() {
    return {
      queryKey: this.key('sites', 'managed'),
      enabled: Boolean(this.userId()),
      queryFn: () => this.get<readonly InsuranceSite[]>('/dashboard/insurance/sites')
    };
  }

  async changeRequest(siteId: string, requestId: string, transition: RequestTransition) {
    const userId = this.userId();
    const detailKey = this.requestOptions(siteId, requestId).queryKey;
    const response = await firstValueFrom(this.http.patch<DashboardInsuranceRequest>(
      buildApiUrl(this.sitePath(siteId, `/requests/${requestId}/status`)), transition
    ));
    await this.queryClient.cancelQueries({ queryKey: detailKey, exact: true });
    if (this.userId() !== userId) return response;
    this.queryClient.setQueryData(detailKey, response);
    void this.refreshRequests(siteId, requestId);
    if (transition.status === 'PolicyIssued') void this.refreshPolicies(siteId);
    return response;
  }

  async registerPolicy(siteId: string, input: PolicyInput) {
    const userId = this.userId();
    const policy = await firstValueFrom(this.http.post<InsurancePolicy>(
      buildApiUrl(this.sitePath(siteId, '/policies')), input
    ));
    await this.policySaved(policy, userId);
    return policy;
  }

  async updatePolicy(siteId: string, policyId: string, input: PolicyInput) {
    const userId = this.userId();
    const policy = await firstValueFrom(this.http.put<InsurancePolicy>(
      buildApiUrl(this.policyPath(siteId, policyId)), input
    ));
    await this.policySaved(policy, userId);
    return policy;
  }

  async voidPolicy(siteId: string, policyId: string) {
    const userId = this.userId();
    const policy = await firstValueFrom(this.http.post<InsurancePolicy>(
      buildApiUrl(`${this.policyPath(siteId, policyId)}/void`), null
    ));
    await this.policySaved(policy, userId);
    if (this.userId() === userId) {
      void this.queryClient.invalidateQueries({ queryKey: this.key('requests') });
    }
    return policy;
  }

  async uploadPdf(siteId: string, policyId: string, file: File) {
    const userId = this.userId();
    const data = new FormData();
    const pdf = file.type ? file : new Blob([file], { type: 'application/pdf' });
    data.append('file', pdf, file.name);
    const policy = await firstValueFrom(this.http.put<InsurancePolicy>(
      buildApiUrl(`${this.policyPath(siteId, policyId)}/document`), data
    ));
    await this.policySaved(policy, userId);
    return policy;
  }

  downloadPdf(siteId: string, policyId: string): Promise<Blob> {
    return firstValueFrom(this.http.get(buildApiUrl(`${this.policyPath(siteId, policyId)}/document`), {
      responseType: 'blob'
    }));
  }

  async refreshRequests(siteId: string, requestId: string): Promise<void> {
    await Promise.all([
      this.refreshRequestQueue(),
      this.queryClient.invalidateQueries({ queryKey: this.requestOptions(siteId, requestId).queryKey })
    ]);
  }

  refreshRequestQueue(): Promise<void> {
    return this.queryClient.invalidateQueries({ queryKey: this.key('requests', 'queue') });
  }

  async refreshPolicies(siteId: string): Promise<void> {
    await Promise.all([
      this.queryClient.invalidateQueries({ queryKey: this.key('policies', siteId, 'list') }),
      this.queryClient.invalidateQueries({ queryKey: this.key('expiring') })
    ]);
  }

  private async policySaved(policy: InsurancePolicy, userId: string): Promise<void> {
    if (this.userId() !== userId) return;
    const key = this.policyOptions(policy.siteId, policy.id).queryKey;
    await this.queryClient.cancelQueries({ queryKey: key, exact: true });
    if (this.userId() !== userId) return;
    this.queryClient.setQueryData(key, policy);
    void this.refreshPolicies(policy.siteId);
  }

  private key(...parts: readonly (string | number)[]) {
    return ['insurance', this.userId(), ...parts] as const;
  }

  private get<T>(path: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(buildApiUrl(path)));
  }

  private sitePath(siteId: string, path: string): string {
    return `/sites/${siteId}/insurance${path}`;
  }

  private policyPath(siteId: string, policyId: string): string {
    return this.sitePath(siteId, `/policies/${policyId}`);
  }
}
