import { useIsFocused } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { paths } from "@/config/constants/paths";
import { api } from "@/lib/api-client";
import { useAuth } from "@/store/auth_context";
import type {
  InsurancePolicy,
  InsuranceRequest,
  SubmitInsuranceRequest,
} from "./types";

export const insuranceQueryKey = ["insurance"] as const;

const siteKey = (userId: string, siteId: string) =>
  [...insuranceQueryKey, userId, siteId] as const;

const policiesKey = (userId: string, siteId: string) =>
  [...siteKey(userId, siteId), "policies"] as const;

const requestsKey = (userId: string, siteId: string) =>
  [...siteKey(userId, siteId), "requests"] as const;

const requestDetailsKey = (userId: string, siteId: string) =>
  [...siteKey(userId, siteId), "request-details"] as const;

const requestKey = (userId: string, siteId: string, requestId?: string) =>
  [...requestDetailsKey(userId, siteId), requestId] as const;

const bearerHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

export const insuranceErrorStatus = (error: unknown) =>
  isAxiosError(error) ? error.response?.status : undefined;

const isUnavailable = (error: unknown) => {
  const status = insuranceErrorStatus(error);
  return status === 401 || status === 403 || status === 404;
};

async function readInsurance<T>(
  path: string,
  token: string,
  signal: AbortSignal,
  params?: { view: "all" },
): Promise<T | null> {
  try {
    return await api.get<T, T>(path, {
      headers: bearerHeaders(token),
      signal,
      params,
    });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

function useInsuranceSession(siteId?: string) {
  const { user, accessToken } = useAuth();
  const isFocused = useIsFocused();
  return {
    userId: user?.id ?? "",
    token: accessToken ?? "",
    enabled: Boolean(user?.id && accessToken && siteId && isFocused),
  };
}

export function useInsurancePolicies(siteId: string) {
  const session = useInsuranceSession(siteId);
  return useQuery({
    queryKey: policiesKey(session.userId, siteId),
    queryFn: ({ signal }) =>
      readInsurance<InsurancePolicy[]>(
        paths.insurance.policies(siteId),
        session.token,
        signal,
        { view: "all" },
      ),
    enabled: session.enabled,
    staleTime: 0,
  });
}

export function useInsurancePolicy(
  siteId: string,
  policyId?: string,
  enabled = true,
) {
  const session = useInsuranceSession(siteId);
  return useQuery({
    queryKey: [...policiesKey(session.userId, siteId), policyId],
    queryFn: ({ signal }) =>
      readInsurance<InsurancePolicy>(
        paths.insurance.policy(siteId, policyId!),
        session.token,
        signal,
      ),
    enabled: session.enabled && Boolean(policyId) && enabled,
    staleTime: 0,
  });
}

export function useInsuranceRequests(siteId: string) {
  const session = useInsuranceSession(siteId);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: requestsKey(session.userId, siteId),
    queryFn: async ({ signal }) => {
      const requests = await readInsurance<InsuranceRequest[]>(
        paths.insurance.requests(siteId),
        session.token,
        signal,
      );
      if (requests === null && !signal.aborted) {
        queryClient.removeQueries({
          queryKey: requestDetailsKey(session.userId, siteId),
        });
      }
      return requests;
    },
    enabled: session.enabled,
    staleTime: 0,
  });
  return {
    ...query,
    canRequest:
      query.isFetchedAfterMount && query.isSuccess && query.data !== null,
  };
}

export function useInsuranceRequest(
  siteId: string,
  requestId: string,
  canRequest: boolean,
) {
  const session = useInsuranceSession(siteId);
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: requestKey(session.userId, siteId, requestId),
    queryFn: async ({ signal }) => {
      const request = await readInsurance<InsuranceRequest>(
        paths.insurance.request(siteId, requestId),
        session.token,
        signal,
      );
      if (request === null && !signal.aborted) {
        // A missing request can also mean the site's primary client changed.
        void queryClient.invalidateQueries({
          queryKey: requestsKey(session.userId, siteId),
          exact: true,
        });
      }
      return request;
    },
    enabled: session.enabled && Boolean(requestId) && canRequest,
    staleTime: 0,
  });
}

export function useSubmitInsuranceRequest(siteId: string) {
  const { user, accessToken } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: [...requestsKey(user?.id ?? "", siteId), "submit"],
    networkMode: "always",
    retry: false,
    mutationFn: async (input: SubmitInsuranceRequest) => {
      if (!user || !accessToken) throw new Error("Sign in to submit a request.");

      const userId = user.id;
      const listKey = requestsKey(userId, siteId);
      try {
        const request = await api.post<InsuranceRequest, InsuranceRequest>(
          paths.insurance.requests(siteId),
          input,
          { headers: bearerHeaders(accessToken) },
        );
        const stillAllowed = Array.isArray(queryClient.getQueryData(listKey));
        if (stillAllowed) {
          queryClient.setQueryData(requestKey(userId, siteId, request.id), request);
        }
        void queryClient.invalidateQueries({ queryKey: listKey, exact: true });
        return stillAllowed ? request : null;
      } catch (error) {
        if (isUnavailable(error)) {
          await queryClient.cancelQueries({ queryKey: listKey, exact: true });
          queryClient.setQueryData(listKey, null);
          queryClient.removeQueries({ queryKey: requestDetailsKey(userId, siteId) });
        }
        throw error;
      }
    },
  });
}
