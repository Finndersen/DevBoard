import { apiClient } from '../lib/api'
import type { Initiative, InitiativeCreate, InitiativeUpdate } from '../lib/api'
import { useApi, useMutation, type UseApiOptions } from './useApi'

export function useInitiatives(projectId: number | string, params?: { complete?: boolean }, options?: UseApiOptions) {
  return useApi<Initiative[]>(() => apiClient.getInitiatives(projectId, params), options)
}

export function useCreateInitiative() {
  return useMutation((data: { projectId: number | string; initiative: InitiativeCreate }) =>
    apiClient.createInitiative(data.projectId, data.initiative)
  )
}

export function useUpdateInitiative() {
  return useMutation((data: { projectId: number | string; initiativeId: number; update: InitiativeUpdate }) =>
    apiClient.updateInitiative(data.projectId, data.initiativeId, data.update)
  )
}

export function useCompleteInitiative() {
  return useMutation((data: { projectId: number | string; initiativeId: number; summary: string }) =>
    apiClient.completeInitiative(data.projectId, data.initiativeId, data.summary)
  )
}
