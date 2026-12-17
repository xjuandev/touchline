import { createFileRoute } from '@tanstack/react-router'
import { LiveMatchRoom } from '../components/LiveMatchRoom'
import { ComposerNotice } from '../components/ComposerNotice'
import { useMatchRoom } from '../components/MatchRoomApp'
import { useMatchStore } from '../lib/store/match-store'

export const Route = createFileRoute('/_app/')({
  component: MatchRoomRoute,
})

function MatchRoomRoute() {
  const { state } = useMatchStore()
  const room = useMatchRoom()

  const notice = <ComposerNotice />

  return (
    <LiveMatchRoom
      liveSnapshot={room.liveSnapshot}
      time={room.livePlayback.time}
      mode={room.livePlayback.mode}
      selectedPlayerId={state.selectedPlayerId}
      locale={state.locale}
      notice={notice}
      onSelectPlayer={room.handleSelectPlayer}
      onClearPlayer={room.handleClearPlayer}
    />
  )
}
