import { useQuery } from '@tanstack/react-query'
import type { ModelInfo } from '@/lib/model-config'

export function useModels() {
  return useQuery<ModelInfo[]>({
    queryKey: ['models'],
    queryFn: async () => {
      const res = await fetch('/api/models')
      if (!res.ok) throw new Error('Failed to fetch models')
      const data = await res.json()
      return data.models
    },
    staleTime: 60 * 60 * 1000,
  })
}
