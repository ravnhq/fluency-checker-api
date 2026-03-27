import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { GrainSettings } from '../types'

const SETTINGS_KEY = ['settings'] as const

async function fetchSettings(): Promise<GrainSettings> {
  const res = await fetch('/api/settings')
  if (!res.ok) throw new Error(`Failed to fetch settings: ${res.status}`)
  return res.json()
}

async function updateSettings(
  data: Record<string, string>,
): Promise<GrainSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!res.ok) throw new Error(`Failed to update settings: ${res.status}`)
  return res.json()
}

async function verifyGrainToken(
  token: string,
): Promise<{ valid: boolean; error?: string }> {
  const res = await fetch('/api/settings/verify-grain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
  return res.json()
}

export function useSettings() {
  const queryClient = useQueryClient()

  const { data: settings, isLoading } = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: fetchSettings,
  })

  const updateMutation = useMutation({
    mutationFn: updateSettings,
    onMutate: async (newData) => {
      await queryClient.cancelQueries({ queryKey: SETTINGS_KEY })
      const previous = queryClient.getQueryData<GrainSettings>(SETTINGS_KEY)
      queryClient.setQueryData<GrainSettings>(
        SETTINGS_KEY,
        (old) =>
          ({
            ...old,
            ...newData,
          }) as GrainSettings,
      )
      return { previous }
    },
    onError: (_err, _newData, context) => {
      if (context?.previous) {
        queryClient.setQueryData(SETTINGS_KEY, context.previous)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: SETTINGS_KEY })
    },
  })

  const verifyMutation = useMutation({
    mutationFn: verifyGrainToken,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SETTINGS_KEY })
    },
  })

  return {
    settings: settings ?? {
      grain_enabled: null,
      grain_api_token: null,
      grain_last_verified: null,
    },
    isLoading,
    updateSettings: updateMutation.mutateAsync,
    isUpdating: updateMutation.isPending,
    verifyToken: verifyMutation.mutateAsync,
    isVerifying: verifyMutation.isPending,
    verifyResult: verifyMutation.data,
  }
}
