// /renovacao (ADR-054): where "Seu acesso termina em N dias" in "Pendências" leads.
import { RenewalRequest } from '../components/RenewalRequest.tsx'
import { useAccess } from '../components/useAccess.ts'
import { accessState, daysLabel } from '../domain/access.ts'

const text = {
  title: 'Renovar acesso',
  ends: (date: string, days: string) => `Seu acesso termina em ${date}, daqui a ${days}.`,
  intro: 'Depois dessa data você ainda pode ver e baixar seus dados, mas não lançar nem editar. Peça a renovação para continuar.',
  unlimited: 'Seu acesso não tem data para terminar.',
  notYet: 'Você pode pedir a renovação na última semana antes do fim.',
}

export default function Renewal() {
  const access = useAccess()
  const state = accessState(access?.expiresAt ?? null, new Date())
  const date = access?.expiresAt
    ? new Date(access.expiresAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : ''

  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      {state.kind === 'unlimited' && <p className="t-body">{text.unlimited}</p>}
      {(state.kind === 'active' || state.kind === 'expiring') && <p className="t-body">{text.ends(date, daysLabel(state.daysLeft))}</p>}
      {state.kind === 'active' && <p className="t-body tone-neutral">{text.notYet}</p>}
      {state.kind === 'expiring' && (
        <>
          <p className="t-body tone-neutral">{text.intro}</p>
          <RenewalRequest />
        </>
      )}
    </div>
  )
}
