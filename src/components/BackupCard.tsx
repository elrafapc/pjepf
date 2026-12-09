import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { formatBackupDate, useBackup } from './useBackup.ts'

const text = {
  title: 'Backup',
  help: 'Uma cópia de todos os dados do lar em um arquivo. O arquivo tem dados reais: guarde em um lugar privado.',
  last: (when: string) => `Último backup: ${when}`,
  never: 'Nenhum backup ainda.',
  drive: 'Fazer backup no Google Drive',
  download: 'Baixar no aparelho',
  disconnect: 'Desconectar Google Drive',
  working: 'Realizando backup de dados…',
  saved: (when: string) => `Backup salvo ✓ ${when}`,
  loading: 'Carregando…',
}

/** Mais → Backup: works on every screen width; the weekly prompt is a separate, desktop-only thing. */
export function BackupCard() {
  const { state, loaded, phase, runDrive, runDownload, disconnect } = useBackup()
  const busy = phase.kind === 'working'
  const ready = Boolean(state) && !busy
  const connected = Boolean(state?.driveFolderId || state?.driveConnected)

  return (
    <Card title={text.title} help={<InfoTip title={text.title} text={text.help} />}>
      <div className="backup-card">
        <p className="t-body">
          {!loaded ? text.loading : state?.lastBackupAt ? text.last(formatBackupDate(state.lastBackupAt)) : text.never}
        </p>
        {phase.kind === 'working' && (
          <p role="status" className="t-body">
            {text.working}
          </p>
        )}
        {phase.kind === 'done' && (
          <p role="status" className="t-body tone-ok">
            {text.saved(formatBackupDate(phase.result.at.toISOString()))}
          </p>
        )}
        {phase.kind === 'error' && (
          <p role="alert" className="t-body tone-alert">
            ▲ {phase.message}
          </p>
        )}
        <Button block disabled={!ready} onClick={runDrive}>
          {text.drive}
        </Button>
        <Button block variant="secondary" disabled={!ready} onClick={runDownload}>
          {text.download}
        </Button>
        {connected && (
          <Button block variant="ghost" disabled={!ready} onClick={disconnect}>
            {text.disconnect}
          </Button>
        )}
      </div>
    </Card>
  )
}
