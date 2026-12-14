// The household's access ended (ADR-054). Shown instead of every protected screen: the data is still
// there and can be downloaded, but nothing can be recorded until the access is renewed (the database
// refuses every write anyway).
import { Link } from 'react-router-dom'
import { FeedbackButton } from '../components/FeedbackButton.tsx'
import { RenewalRequest } from '../components/RenewalRequest.tsx'
import { useBackup } from '../components/useBackup.ts'
import { useIsAdmin } from '../components/useIsAdmin.ts'
import { signOut } from '../data/auth.ts'
import { Button } from '../ui/Button.tsx'

const text = {
  title: (date: string) => `Seu acesso terminou em ${date}`,
  body: 'Seus dados continuam guardados. Você pode baixar uma cópia de tudo agora. Para voltar a lançar e editar, peça a renovação.',
  download: 'Baixar meus dados',
  downloading: 'Preparando o arquivo…',
  downloaded: (name: string) => `✓ Arquivo salvo: ${name}`,
  renewal: 'Renovação',
  admin: 'Abrir o Admin',
  signOut: 'Sair',
}

function formatDayMonth(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

export default function AccessExpired({ expiresAt }: { expiresAt: string }) {
  const { state, phase, runDownload } = useBackup()
  const admin = useIsAdmin()
  const working = phase.kind === 'working'

  return (
    <main className="auth-page access-expired">
      <h1 className="t-title">{text.title(formatDayMonth(expiresAt))}</h1>
      <p className="t-body">{text.body}</p>
      <Button variant="secondary" block disabled={!state || working} onClick={runDownload}>
        {working ? text.downloading : text.download}
      </Button>
      {phase.kind === 'done' && (
        <p role="status" className="t-body tone-ok">
          {text.downloaded(phase.result.fileName)}
        </p>
      )}
      {phase.kind === 'error' && (
        <p role="alert" className="field__error">
          {phase.message}
        </p>
      )}
      <h2 className="t-heading">{text.renewal}</h2>
      <RenewalRequest />
      {admin && (
        <p className="t-label">
          <Link to="/admin" className="back-link">
            {text.admin}
          </Link>
        </p>
      )}
      {/* Feedback is not household data: it can be sent after the access ends (ADR-055). */}
      <FeedbackButton className="btn btn--ghost btn--block" />
      <Button variant="ghost" block onClick={() => void signOut().catch(() => {})}>
        {text.signOut}
      </Button>
    </main>
  )
}
