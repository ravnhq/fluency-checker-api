import { useState, useEffect } from 'react'
import {
  Eye,
  EyeOff,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useSettings } from '../hooks/useSettings'

export function GrainIntegrationSection() {
  const {
    settings,
    isLoading,
    updateSettings,
    isUpdating,
    verifyToken,
    isVerifying,
    verifyResult,
  } = useSettings()

  const [token, setToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [tokenLoaded, setTokenLoaded] = useState(false)

  // Sync token from server on initial load
  useEffect(() => {
    if (!isLoading && !tokenLoaded) {
      setToken(settings.grain_api_token ?? '')
      setTokenLoaded(true)
    }
  }, [isLoading, settings.grain_api_token, tokenLoaded])

  const isEnabled = settings.grain_enabled === 'true'
  const hasToken = !!settings.grain_api_token
  const tokenChanged = token !== (settings.grain_api_token ?? '')

  async function handleSaveToken() {
    await updateSettings({ grain_api_token: token })
  }

  async function handleToggle(checked: boolean) {
    await updateSettings({ grain_enabled: checked ? 'true' : 'false' })
  }

  async function handleVerify() {
    const tokenToVerify = token || settings.grain_api_token
    if (tokenToVerify) {
      await verifyToken(tokenToVerify)
    }
  }

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base">Grain Integration</CardTitle>
            <CardDescription>
              Import recordings directly from Grain for assessment.
            </CardDescription>
          </div>
          <div className="flex items-center gap-3">
            {hasToken && (
              <Badge
                variant="outline"
                className={
                  isEnabled
                    ? 'text-emerald-600 border-emerald-200 dark:text-emerald-400 dark:border-emerald-800'
                    : 'text-zinc-500 border-zinc-200 dark:text-zinc-400 dark:border-zinc-700'
                }
              >
                {isEnabled ? (
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                ) : (
                  <XCircle className="w-3 h-3 mr-1" />
                )}
                {isEnabled ? 'Enabled' : 'Disabled'}
              </Badge>
            )}
            <Switch
              checked={isEnabled}
              onCheckedChange={handleToggle}
              disabled={!hasToken || isUpdating}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="grain-token">API Token</Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                id="grain-token"
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Enter your Grain API token"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
              >
                {showToken ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            <Button
              onClick={handleSaveToken}
              disabled={!tokenChanged || !token || isUpdating}
              size='lg'
            >
              {isUpdating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                'Save Token'
              )}
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={handleVerify}
            disabled={(!hasToken && !token) || isVerifying}
          >
            {isVerifying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin mr-1" />
                Testing...
              </>
            ) : (
              'Test Connection'
            )}
          </Button>

          {verifyResult && !isVerifying && (
            <span className="flex items-center gap-1 text-sm">
              {verifyResult.valid ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Connection successful
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-red-500" />
                  <span className="text-red-600 dark:text-red-400">
                    {verifyResult.error ?? 'Connection failed'}
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          You can generate an API token from your{' '}
          <a
            href="https://grain.com/app/settings/integrations"
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
          >
            Grain settings
            <ExternalLink className="w-3 h-3" />
          </a>
        </p>
      </CardContent>
    </Card>
  )
}
