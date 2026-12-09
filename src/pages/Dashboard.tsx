import { Button } from '../ui/Button.tsx'
import { useWeeklyBackup } from '../components/useWeeklyBackup.ts'

// Placeholder until T17 builds this screen.
const text = {
  title: 'Início',
  soon: 'Em construção.',
  backupPending: '● Backup da semana pendente ·',
  backupNow: 'Fazer agora',
}

export default function Dashboard() {
  const { bannerVisible, openPrompt } = useWeeklyBackup()
  return (
    <>
      <h1 className="t-title">{text.title}</h1>
      {bannerVisible && (
        <div className="backup-banner">
          <span className="t-label">{text.backupPending}</span>
          <Button variant="ghost" onClick={openPrompt}>
            {text.backupNow}
          </Button>
        </div>
      )}
      <p className="t-body tone-neutral">{text.soon}</p>
    </>
  )
}
