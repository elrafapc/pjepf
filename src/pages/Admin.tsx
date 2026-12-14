import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { FeedbackSection } from '../components/FeedbackSection.tsx'
import { listFeedback, type Feedback } from '../data/feedback.ts'
import {
  approveRequest,
  createInvite,
  extendAccess,
  getSignupSettings,
  listCodes,
  listHouseholds,
  listRequests,
  rejectRequest,
  revokeCode,
  setMasterCode,
  setRequestsEnabled,
  type AccessRequest,
  type AdminHousehold,
  type HouseholdStatus,
  type InviteCode,
  type SignupSettings,
} from '../data/admin.ts'
import {
  DEFAULT_PERIOD,
  accessState,
  daysLabel,
  extendedExpiry,
  isValidPeriod,
  localDay,
  PERIOD_DAYS,
  type AccessPeriod,
} from '../domain/access.ts'
import { codeState, inviteMessage, isValidEmail, MIN_MASTER_CODE_LENGTH, type CodeState } from '../domain/invites.ts'
import { Badge, type BadgeTone } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { Field } from '../ui/Field.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'

const text = {
  title: 'Admin',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar o admin.',
  retry: 'Tentar de novo',
  actionError: 'Não foi possível concluir. Tente novamente.',
  pending: 'Pedidos pendentes',
  pendingHelp: 'Pedidos feitos em "Solicitar acesso" com o código geral. Aprovar gera um código de convite só para aquele e-mail.',
  noPending: 'Nenhum pedido pendente.',
  approve: 'Aprovar',
  reject: 'Recusar',
  confirmReject: 'Confirmar recusa',
  back: 'Voltar',
  approvedFor: (email: string) => `Convite para ${email}`,
  invite: 'Gerar convite',
  inviteHelp: 'Um código de convite que só funciona com este e-mail.',
  email: 'E-mail',
  household: 'Casa',
  newHousehold: 'Casa nova',
  existingHousehold: 'Entrar numa casa existente',
  existingHelp: 'A conta é criada sem casa. Depois do cadastro, ligue a pessoa à casa dela.',
  newHelp: 'A conta é criada com uma casa nova, vazia.',
  invalidEmail: 'E-mail inválido.',
  generate: 'Gerar convite',
  generating: 'Gerando…',
  codes: 'Códigos',
  codesHelp: 'Todos os códigos de convite. Só um código sem uso pode ser revogado.',
  noCodes: 'Nenhum código ainda.',
  anyEmail: 'Qualquer e-mail',
  newHouse: 'casa nova',
  existingHouse: 'casa existente',
  state: { unused: 'Sem uso', used: 'Usado', revoked: 'Revogado' } satisfies Record<CodeState, string>,
  revoke: 'Revogar',
  confirmRevoke: 'Confirmar revogação',
  master: 'Código geral',
  masterHelp:
    'O código que as pessoas usam em "Solicitar acesso". Só fica guardada uma versão protegida: o código não pode ser visto depois, só trocado.',
  requestsOpen: '✓ Pedidos abertos',
  requestsClosed: '— Pedidos fechados',
  masterSet: (when: string) => `Código geral definido · alterado em ${when}`,
  masterMissing: '▲ Nenhum código geral definido. Sem ele, ninguém consegue pedir acesso.',
  newMaster: 'Novo código geral',
  newMasterHelp: `Pelo menos ${MIN_MASTER_CODE_LENGTH} caracteres. Espaços são ignorados e maiúsculas e minúsculas valem igual.`,
  tooShort: `O código precisa ter pelo menos ${MIN_MASTER_CODE_LENGTH} caracteres.`,
  saveMaster: 'Salvar código geral',
  masterSaved: 'Código geral salvo.',
  openRequests: 'Abrir pedidos',
  closeRequests: 'Fechar pedidos',
  code: 'Código',
  message: 'Mensagem para enviar',
  copyCode: 'Copiar código',
  copyMessage: 'Copiar mensagem',
  copied: 'Copiado ✓',
  copyFailed: 'Não deu para copiar. Selecione o texto e copie.',
  period: 'Prazo de acesso',
  periodDays: (days: number) => (days === 365 ? '1 ano' : `${days} dias`),
  periodUntil: 'Até uma data',
  periodNone: 'Sem prazo',
  untilDate: 'Até o dia',
  invalidPeriod: 'Escolha uma data a partir de hoje.',
  renewal: 'Renovação',
  renewalOf: (household: string, until: string) => `Casa: ${household} · acesso até ${until}`,
  renewed: (household: string) => `✓ Renovação aprovada para ${household}.`,
  households: 'Casas',
  householdsHelp:
    'Cada casa com seus membros e o prazo de acesso. Uma casa com o prazo vencido continua vendo e baixando os dados, mas não lança nem edita nada.',
  noHouseholds: 'Nenhuma casa ainda.',
  noMembers: 'Sem membros',
  createdOn: (date: string) => `Criada em ${date}`,
  status: {
    unlimited: () => 'Sem prazo',
    active: (date: string) => `Até ${date}`,
    expiring: (date: string, days: string) => `Termina em ${days} · ${date}`,
    expired: (date: string) => `Expirou em ${date}`,
  },
  changeAccess: 'Alterar prazo',
  saveAccess: 'Salvar prazo',
  newExpiry: (value: string) => `Novo prazo: ${value}`,
  extendHelp: 'Dias contam a partir do fim do prazo atual, ou de hoje se ele já passou.',
}

const STATUS_TONE: Record<HouseholdStatus, BadgeTone> = { unlimited: 'neutral', active: 'ok', expiring: 'estimated', expired: 'alert' }

const STATE_TONE: Record<CodeState, BadgeTone> = { unused: 'estimated', used: 'ok', revoked: 'neutral' }

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function formatDay(value: string | Date): string {
  return new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

type PeriodChoice = `d${number}` | 'until' | 'none'

function choiceOf(period: AccessPeriod): PeriodChoice {
  return period.kind === 'days' ? `d${period.days}` : period.kind
}

/** "Prazo de acesso": 30, 60, 90 days, 1 year, until a date, or none (ADR-054). */
function PeriodField({ value, onChange, error }: { value: AccessPeriod; onChange: (period: AccessPeriod) => void; error?: string }) {
  return (
    <>
      <Field label={text.period}>
        {(control) => (
          <select
            {...control}
            className="input"
            value={choiceOf(value)}
            onChange={(event) => {
              const choice = event.target.value as PeriodChoice
              if (choice === 'until') onChange({ kind: 'until', date: '' })
              else if (choice === 'none') onChange({ kind: 'none' })
              else onChange({ kind: 'days', days: Number(choice.slice(1)) })
            }}
          >
            {PERIOD_DAYS.map((days) => (
              <option key={days} value={`d${days}`}>
                {text.periodDays(days)}
              </option>
            ))}
            <option value="until">{text.periodUntil}</option>
            <option value="none">{text.periodNone}</option>
          </select>
        )}
      </Field>
      {value.kind === 'until' && (
        <Field label={text.untilDate} error={error}>
          {(control) => (
            <input
              {...control}
              className="input"
              type="date"
              min={localDay(new Date())}
              value={value.date}
              onChange={(event) => onChange({ kind: 'until', date: event.target.value })}
            />
          )}
        </Field>
      )}
    </>
  )
}

const periodIsValid = (period: AccessPeriod) => isValidPeriod(period, localDay(new Date()))

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = useCallback(async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
    } catch {
      setCopied(`${key}:failed`)
    }
  }, [])
  return { copied, copy }
}

/** The new code, its copy button and the ready pt-BR message for the person. */
function IssuedInvite({ title, name, email, code }: { title: string; name?: string; email: string; code: string }) {
  const { copied, copy } = useCopy()
  const message = inviteMessage({ name, email, code })
  const failed = copied?.endsWith(':failed')
  return (
    <div className="issued-invite" role="group" aria-label={title}>
      <p className="t-label">{title}</p>
      <p className="t-caption tone-neutral">{text.code}</p>
      <p className="issued-invite__code num">{code}</p>
      <Button variant="secondary" block onClick={() => void copy('code', code)}>
        {copied === 'code' ? text.copied : text.copyCode}
      </Button>
      <Field label={text.message}>
        {(control) => <textarea {...control} className="input textarea" readOnly rows={4} value={message} />}
      </Field>
      <Button variant="secondary" block onClick={() => void copy('message', message)}>
        {copied === 'message' ? text.copied : text.copyMessage}
      </Button>
      {failed && (
        <p className="field__error" role="alert">
          {text.copyFailed}
        </p>
      )}
    </div>
  )
}

/** A ghost button that asks once more in place before acting. */
function ConfirmButton({ label, confirmLabel, onConfirm, busy }: { label: string; confirmLabel: string; onConfirm: () => void; busy: boolean }) {
  const [confirming, setConfirming] = useState(false)
  if (!confirming) {
    return (
      <Button variant="ghost" className="btn--danger" disabled={busy} onClick={() => setConfirming(true)}>
        {label}
      </Button>
    )
  }
  return (
    <span className="admin-confirm">
      <Button variant="ghost" className="btn--danger" disabled={busy} onClick={onConfirm}>
        {confirmLabel}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
        {text.back}
      </Button>
    </span>
  )
}

type Issued = { title: string; name?: string; email: string; code: string }

type Approved = { kind: 'invite'; issued: Issued } | { kind: 'renewal'; household: string }

function RequestRow({
  request,
  busy,
  onApprove,
  onReject,
}: {
  request: AccessRequest
  busy: boolean
  onApprove: (period: AccessPeriod) => void
  onReject: () => void
}) {
  const [period, setPeriod] = useState<AccessPeriod>(DEFAULT_PERIOD)
  const [invalid, setInvalid] = useState(false)
  const renewal = request.type === 'renewal'
  return (
    <li className="admin-row">
      <p className="t-body admin-row__title">
        {request.name}
        {renewal && <Badge tone="estimated">{text.renewal}</Badge>}
      </p>
      <p className="t-caption tone-neutral">
        {request.email} · {formatDate(request.createdAt)}
      </p>
      {renewal && request.accessExpiresAt && (
        <p className="t-caption tone-neutral">{text.renewalOf(request.householdName ?? '', formatDay(request.accessExpiresAt))}</p>
      )}
      {request.message && <p className="t-body admin-row__message">{request.message}</p>}
      <PeriodField
        value={period}
        onChange={(next) => {
          setPeriod(next)
          setInvalid(false)
        }}
        error={invalid ? text.invalidPeriod : undefined}
      />
      <div className="admin-row__actions">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => (periodIsValid(period) ? onApprove(period) : setInvalid(true))}
        >
          {text.approve}
        </Button>
        <ConfirmButton label={text.reject} confirmLabel={text.confirmReject} busy={busy} onConfirm={onReject} />
      </div>
    </li>
  )
}

function RequestsSection({ requests, onChanged }: { requests: AccessRequest[]; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [approved, setApproved] = useState<Approved | null>(null)
  const pending = requests.filter((request) => request.status === 'pending')

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(false)
    try {
      await action()
      onChanged()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={text.pending} help={<InfoTip title={text.pending} text={text.pendingHelp} />} aside={<span className="t-label">{pending.length}</span>}>
      {pending.length === 0 ? (
        <p className="card__empty">{text.noPending}</p>
      ) : (
        <ul className="item-list" aria-label={text.pending}>
          {pending.map((request) => (
            <RequestRow
              key={request.id}
              request={request}
              busy={busy}
              onApprove={(period) =>
                void run(async () => {
                  const code = await approveRequest(request.id, period)
                  setApproved(
                    request.type === 'renewal' || !code
                      ? { kind: 'renewal', household: request.householdName ?? request.email }
                      : { kind: 'invite', issued: { title: text.approvedFor(request.email), name: request.name, email: request.email, code } },
                  )
                })
              }
              onReject={() => void run(() => rejectRequest(request.id))}
            />
          ))}
        </ul>
      )}
      {error && (
        <p className="field__error" role="alert">
          {text.actionError}
        </p>
      )}
      {approved?.kind === 'invite' && <IssuedInvite {...approved.issued} />}
      {approved?.kind === 'renewal' && (
        <p role="status" className="t-body tone-ok">
          {text.renewed(approved.household)}
        </p>
      )}
    </Card>
  )
}

function InviteSection({ onChanged }: { onChanged: () => void }) {
  const [email, setEmail] = useState('')
  const [createsHousehold, setCreatesHousehold] = useState(true)
  const [period, setPeriod] = useState<AccessPeriod>(DEFAULT_PERIOD)
  const [periodError, setPeriodError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [issued, setIssued] = useState<Issued | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isValidEmail(email)) return setError(text.invalidEmail)
    if (createsHousehold && !periodIsValid(period)) return setPeriodError(true)
    setBusy(true)
    setError(null)
    try {
      const clean = email.trim().toLowerCase()
      const code = await createInvite(clean, createsHousehold, period)
      setIssued({ title: text.approvedFor(clean), email: clean, code })
      setEmail('')
      onChanged()
    } catch {
      setError(text.actionError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={text.invite} help={<InfoTip title={text.invite} text={text.inviteHelp} />}>
      <form className="item-form" onSubmit={handleSubmit} noValidate>
        <Field label={text.email} error={error ?? undefined}>
          {(control) => (
            <input {...control} className="input" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          )}
        </Field>
        <div className="field">
          <span className="field__label" id="admin-household">
            {text.household}
          </span>
          <div role="radiogroup" aria-labelledby="admin-household" className="segmented">
            {[
              { value: true, label: text.newHousehold },
              { value: false, label: text.existingHousehold },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={createsHousehold === option.value}
                className="segmented__option"
                onClick={() => setCreatesHousehold(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="field__help">{createsHousehold ? text.newHelp : text.existingHelp}</p>
        </div>
        {createsHousehold && (
          <PeriodField
            value={period}
            onChange={(next) => {
              setPeriod(next)
              setPeriodError(false)
            }}
            error={periodError ? text.invalidPeriod : undefined}
          />
        )}
        <Button type="submit" block disabled={busy}>
          {busy ? text.generating : text.generate}
        </Button>
      </form>
      {issued && <IssuedInvite {...issued} />}
    </Card>
  )
}

function statusLabel(household: AdminHousehold, now: Date): string {
  const expires = household.accessExpiresAt
  if (!expires) return text.status.unlimited()
  const state = accessState(expires, now)
  if (state.kind === 'expired') return text.status.expired(formatDay(expires))
  if (state.kind === 'expiring') return text.status.expiring(formatDay(expires), daysLabel(state.daysLeft))
  return text.status.active(formatDay(expires))
}

function previewExpiry(current: string | null, period: AccessPeriod, now: Date): string | null {
  if (period.kind === 'none') return text.periodNone
  if (period.kind === 'until') return period.date ? formatDay(`${period.date}T12:00:00`) : null
  return formatDay(extendedExpiry(current, period.days, now))
}

function HouseholdRow({ household, onChanged }: { household: AdminHousehold; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [period, setPeriod] = useState<AccessPeriod>(DEFAULT_PERIOD)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const now = new Date()
  const preview = previewExpiry(household.accessExpiresAt, period, now)

  async function save() {
    if (!periodIsValid(period)) return setError(text.invalidPeriod)
    setBusy(true)
    setError(null)
    try {
      await extendAccess(household.id, period)
      setEditing(false)
      onChanged()
    } catch {
      setError(text.actionError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="admin-row">
      <p className="t-body">{household.name}</p>
      <p className="t-caption tone-neutral admin-row__email">
        {household.memberEmails.length > 0 ? household.memberEmails.join(', ') : text.noMembers}
      </p>
      <p className="t-caption tone-neutral">{text.createdOn(formatDay(household.createdAt))}</p>
      <div className="admin-row__actions">
        <Badge tone={STATUS_TONE[household.status]}>{statusLabel(household, now)}</Badge>
        {!editing && (
          <Button variant="ghost" onClick={() => setEditing(true)}>
            {text.changeAccess}
          </Button>
        )}
      </div>
      {editing && (
        <div className="item-form">
          <PeriodField
            value={period}
            onChange={(next) => {
              setPeriod(next)
              setError(null)
            }}
          />
          <p className="field__help">{text.extendHelp}</p>
          {preview && <p className="t-body">{text.newExpiry(preview)}</p>}
          {error && (
            <p className="field__error" role="alert">
              {error}
            </p>
          )}
          <div className="admin-row__actions">
            <Button variant="secondary" disabled={busy} onClick={() => void save()}>
              {text.saveAccess}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
              {text.back}
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

function HouseholdsSection({ households, onChanged }: { households: AdminHousehold[]; onChanged: () => void }) {
  return (
    <Card
      title={text.households}
      help={<InfoTip title={text.households} text={text.householdsHelp} />}
      aside={<span className="t-label">{households.length}</span>}
    >
      {households.length === 0 ? (
        <p className="card__empty">{text.noHouseholds}</p>
      ) : (
        <ul className="item-list" aria-label={text.households}>
          {households.map((household) => (
            <HouseholdRow key={household.id} household={household} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function CodesSection({ codes, onChanged }: { codes: InviteCode[]; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function revoke(code: string) {
    setBusy(true)
    setError(false)
    try {
      await revokeCode(code)
      onChanged()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={text.codes} help={<InfoTip title={text.codes} text={text.codesHelp} />}>
      {codes.length === 0 ? (
        <p className="card__empty">{text.noCodes}</p>
      ) : (
        <ul className="item-list" aria-label={text.codes}>
          {codes.map((code) => {
            const state = codeState(code)
            return (
              <li key={code.code} className="admin-row">
                <p className="t-body admin-row__email">{code.email ?? text.anyEmail}</p>
                <p className="t-caption tone-neutral">
                  <span className="num">{code.code}</span> · {code.createsHousehold ? text.newHouse : text.existingHouse} ·{' '}
                  {formatDate(code.createdAt)}
                </p>
                <div className="admin-row__actions">
                  <Badge tone={STATE_TONE[state]}>{text.state[state]}</Badge>
                  {state === 'unused' && (
                    <ConfirmButton label={text.revoke} confirmLabel={text.confirmRevoke} busy={busy} onConfirm={() => void revoke(code.code)} />
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {error && (
        <p className="field__error" role="alert">
          {text.actionError}
        </p>
      )}
    </Card>
  )
}

function MasterSection({ settings, onChanged }: { settings: SignupSettings; onChanged: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  async function run(action: () => Promise<void>, after?: () => void) {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await action()
      after?.()
      onChanged()
    } catch {
      setError(text.actionError)
    } finally {
      setBusy(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (code.replace(/\s+/g, '').length < MIN_MASTER_CODE_LENGTH) return setError(text.tooShort)
    void run(
      () => setMasterCode(code),
      () => {
        setCode('')
        setSaved(true)
      },
    )
  }

  return (
    <Card title={text.master} help={<InfoTip title={text.master} text={text.masterHelp} />}>
      <div className="item-form">
        <p className={settings.requestsEnabled ? 't-body tone-ok' : 't-body'}>
          {settings.requestsEnabled ? text.requestsOpen : text.requestsClosed}
        </p>
        <p className={settings.hasMasterCode ? 't-caption tone-neutral' : 't-caption tone-estimated'}>
          {settings.hasMasterCode && settings.updatedAt ? text.masterSet(formatDate(settings.updatedAt)) : text.masterMissing}
        </p>
        <Button variant="secondary" block disabled={busy} onClick={() => void run(() => setRequestsEnabled(!settings.requestsEnabled))}>
          {settings.requestsEnabled ? text.closeRequests : text.openRequests}
        </Button>
        <form className="item-form" onSubmit={handleSubmit} noValidate>
          <Field label={text.newMaster} help={text.newMasterHelp} error={error ?? undefined}>
            {(control) => (
              <input
                {...control}
                className="input"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="secondary" block disabled={busy}>
            {text.saveMaster}
          </Button>
          {saved && (
            <p role="status" className="t-body tone-ok">
              ✓ {text.masterSaved}
            </p>
          )}
        </form>
      </div>
    </Card>
  )
}

type Loaded = {
  requests: AccessRequest[]
  codes: InviteCode[]
  settings: SignupSettings
  households: AdminHousehold[]
  feedback: Feedback[]
}

/** /admin#mensagens, where the "N mensagens novas" item of "Pendências" leads. */
const MESSAGES_ID = 'mensagens'

/** /admin (ADR-049): only routed for admins; every call is refused by the database for anyone else. */
export default function Admin() {
  // null = failed
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((value) => value + 1), [])
  // The key changes on every navigation, so following the item again reads and scrolls again.
  const { hash, key } = useLocation()
  const ready = Boolean(loaded)

  useEffect(() => {
    let active = true
    Promise.all([listRequests(), listCodes(), getSignupSettings(), listHouseholds(), listFeedback()]).then(
      ([requests, codes, settings, households, feedback]) =>
        active && setLoaded({ requests, codes, settings, households, feedback }),
      () => active && setLoaded(null),
    )
    return () => {
      active = false
    }
  }, [version, key])

  useEffect(() => {
    if (ready && hash === `#${MESSAGES_ID}`) document.getElementById(MESSAGES_ID)?.scrollIntoView?.()
  }, [ready, hash, key])

  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      {loaded === undefined && <p className="t-body tone-neutral">{text.loading}</p>}
      {loaded === null && (
        <div role="alert" className="month-screen">
          <p className="t-body">{text.loadError}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setLoaded(undefined)
              reload()
            }}
          >
            {text.retry}
          </Button>
        </div>
      )}
      {loaded && (
        <>
          <RequestsSection requests={loaded.requests} onChanged={reload} />
          <InviteSection onChanged={reload} />
          <HouseholdsSection households={loaded.households} onChanged={reload} />
          <CodesSection codes={loaded.codes} onChanged={reload} />
          <MasterSection settings={loaded.settings} onChanged={reload} />
          <div id={MESSAGES_ID} className="admin-anchor">
            <FeedbackSection feedback={loaded.feedback} onChanged={reload} />
          </div>
        </>
      )}
    </div>
  )
}
