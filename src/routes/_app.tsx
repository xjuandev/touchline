import { createFileRoute } from '@tanstack/react-router'
import { AppLayoutProviders } from '../components/MatchRoomApp'
import { AppShell } from '../components/AppShell'

export const Route = createFileRoute('/_app')({
  component: AppLayout,
})

function AppLayout() {
  return (
    <AppLayoutProviders>
      <AppShell />
    </AppLayoutProviders>
  )
}
