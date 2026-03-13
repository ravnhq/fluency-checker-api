import { GrainIntegrationSection } from './GrainIntegrationSection'

export function SettingsPage() {
  return (
    <div className="max-w-2xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100">
          Settings
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Manage integrations and application preferences.
        </p>
      </div>

      <section className="space-y-4">
        <h2 className="text-sm font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
          Integrations
        </h2>
        <GrainIntegrationSection />
      </section>
    </div>
  )
}
