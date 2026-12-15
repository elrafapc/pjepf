// Mais › Membros (T16b, ADR-057): who shares the household, the invites still open and a new
// invite. Everyone has the same data and the same rights; the limits live in the database.

import { useCallback, useContext, useEffect, useState, type FormEvent } from 'react'
import { AuthorsContext } from '../components/authors.ts'
import { ConfirmButton, IssuedInvite } from '../components/InviteParts.tsx'
import {
  cancelMemberInvite,
  createMemberInvite,
  listMemberInvites,
  listMembers,
  MemberError,
  removeMember,
  setDisplayName,
  type MemberErrorReason,
} from '../data/members.ts'
import { isValidEmail } from '../domain/invites.ts'
import {
  MAX_DISPLAY_NAME,
  MAX_MEMBERS,
  MAX_PENDING_INVITES,
  memberInviteMessage,
  pendingInvites,
  type Member,
  type MemberInvite,
} from '../domain/members.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Card } from '../ui/Card.tsx'
import { Field } from '../ui/Field.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'

const text = {
  title: 'Membros',
  intro: 'Quem está aqui vê e edita os mesmos dados que você.',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar os membros.',
  retry: 'Tentar de novo',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  members: 'Pessoas',
  count: (count: number) => `${count} de ${MAX_MEMBERS}`,
  you: 'Você',
  joined: (date: string) => `desde ${date}`,
  rename: 'Alterar meu nome',
  name: 'Seu nome',
  nameHelp: 'É o nome que aparece para os outros membros.',
  nameMissing: 'Informe o nome.',
  save: 'Salvar',
  back: 'Voltar',
  remove: 'Remover',
  removeLabel: (name: string) => `Remover ${name}`,
  confirmRemove: 'Confirmar remoção',
  removeMessage: (name: string) =>
    `${name} deixa de ver os dados desta casa. O que já foi lançado continua aqui. Não dá para convidar o mesmo e-mail de novo.`,
  pending: 'Convites pendentes',
  noPending: 'Nenhum convite pendente.',
  sent: (date: string) => `Criado em ${date}`,
  show: 'Ver convite',
  hide: 'Esconder convite',
  cancel: 'Cancelar convite',
  confirmCancel: 'Confirmar cancelamento',
  invite: 'Convidar',
  inviteHelp: 'O código cria uma conta nova dentro desta casa. Ele só funciona com o e-mail informado.',
  email: 'E-mail',
  generate: 'Gerar convite',
  generating: 'Gerando…',
  full: `A casa já tem ${MAX_MEMBERS} pessoas, o máximo.`,
  issuedFor: (email: string) => `Convite para ${email}`,
}

const ERRORS: Partial<Record<MemberErrorReason, string>> = {
  access_expired: 'O acesso desta casa terminou. Peça a renovação para mudar os membros.',
  invalid_email: 'E-mail inválido.',
  member_limit: text.full,
  email_has_account: 'Este e-mail já tem uma conta no app, e o convite só serve para criar uma conta nova. Use outro e-mail.',
  invite_pending: 'Já existe um convite pendente para este e-mail.',
  invite_limit: `A casa já tem ${MAX_PENDING_INVITES} convites pendentes. Cancele um para criar outro.`,
  invite_not_pending: 'Este convite já foi usado ou cancelado.',
  member_not_found: 'Esta pessoa já não faz parte da casa.',
}

function errorText(error: unknown): string {
  return (error instanceof MemberError && ERRORS[error.reason]) || 'Não foi possível concluir. Tente novamente.'
}

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

type Data = { members: Member[]; invites: MemberInvite[] }
type Run = (action: () => Promise<void>) => Promise<boolean>

async function load(): Promise<Data> {
  const members = await listMembers()
  return { members, invites: members.length > 0 ? await listMemberInvites() : [] }
}

/** Busy and error state of one card; after an action the screen reads everything again. */
function useAction(onChanged: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run: Run = async (action) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onChanged()
      return true
    } catch (failure) {
      setError(errorText(failure))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="field__error" role="alert">
      {message}
    </p>
  )
}

function NameForm({ name, busy, onSave, onClose }: { name: string; busy: boolean; onSave: (name: string) => void; onClose: () => void }) {
  const [value, setValue] = useState(name)
  const [missing, setMissing] = useState(false)
  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (value.trim()) onSave(value)
    else setMissing(true)
  }
  return (
    <form className="item-form" aria-label={text.rename} noValidate onSubmit={handleSubmit}>
      <Field label={text.name} help={text.nameHelp} error={missing ? text.nameMissing : undefined}>
        {(control) => (
          <input
            {...control}
            className="input"
            maxLength={MAX_DISPLAY_NAME}
            value={value}
            onChange={(event) => {
              setValue(event.target.value)
              setMissing(false)
            }}
          />
        )}
      </Field>
      <ButtonGroup>
        <Button type="submit" variant="secondary" disabled={busy}>
          {text.save}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          {text.back}
        </Button>
      </ButtonGroup>
    </form>
  )
}

function MembersCard({ members, onChanged }: { members: Member[]; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged)
  const [renaming, setRenaming] = useState(false)
  return (
    <Card title={text.members} aside={<span className="t-label">{text.count(members.length)}</span>}>
      <ul className="item-list" aria-label={text.members}>
        {members.map((member) => (
          <li key={member.userId} className="admin-row">
            <p className="t-body admin-row__title">
              {member.name}
              {member.isMe && <Badge>{text.you}</Badge>}
            </p>
            <p className="t-caption tone-neutral admin-row__email">
              {member.email} · {text.joined(formatDay(member.joinedAt))}
            </p>
            {!member.isMe && (
              <ConfirmButton
                label={text.remove}
                ariaLabel={text.removeLabel(member.name)}
                confirmLabel={text.confirmRemove}
                message={text.removeMessage(member.name)}
                busy={busy}
                onConfirm={() => void run(() => removeMember(member.userId))}
              />
            )}
            {member.isMe &&
              (renaming ? (
                <NameForm
                  name={member.name}
                  busy={busy}
                  onSave={(name) => void run(() => setDisplayName(name)).then((saved) => saved && setRenaming(false))}
                  onClose={() => setRenaming(false)}
                />
              ) : (
                <ButtonGroup>
                  <Button variant="ghost" onClick={() => setRenaming(true)}>
                    {text.rename}
                  </Button>
                </ButtonGroup>
              ))}
          </li>
        ))}
      </ul>
      <ErrorLine message={error} />
    </Card>
  )
}

function PendingCard({ invites, onChanged }: { invites: MemberInvite[]; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged)
  const [shown, setShown] = useState<string | null>(null)
  return (
    <Card title={text.pending} aside={<span className="t-label">{invites.length}</span>}>
      {invites.length === 0 ? (
        <p className="card__empty">{text.noPending}</p>
      ) : (
        <ul className="item-list" aria-label={text.pending}>
          {invites.map(({ code, email, createdAt }) =>
            code === null ? null : (
              <li key={code} className="admin-row">
                <p className="t-body admin-row__email">{email}</p>
                <p className="t-caption tone-neutral">{text.sent(formatDay(createdAt))}</p>
                <ButtonGroup>
                  <Button variant="ghost" aria-expanded={shown === code} onClick={() => setShown(shown === code ? null : code)}>
                    {shown === code ? text.hide : text.show}
                  </Button>
                  <ConfirmButton
                    label={text.cancel}
                    confirmLabel={text.confirmCancel}
                    busy={busy}
                    onConfirm={() => void run(() => cancelMemberInvite(code))}
                  />
                </ButtonGroup>
                {shown === code && (
                  <IssuedInvite title={text.issuedFor(email)} code={code} message={memberInviteMessage({ email, code })} />
                )}
              </li>
            ),
          )}
        </ul>
      )}
      <ErrorLine message={error} />
    </Card>
  )
}

function InviteCard({ full, pending, onChanged }: { full: boolean; pending: MemberInvite[]; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged)
  const [email, setEmail] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [issued, setIssued] = useState<{ email: string; code: string } | null>(null)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const clean = email.trim().toLowerCase()
    if (!isValidEmail(clean)) {
      setInvalid(true)
      return
    }
    setIssued(null)
    void run(async () => {
      setIssued({ email: clean, code: await createMemberInvite(clean) })
      setEmail('')
    })
  }

  // Once cancelled above, its box must not keep offering a code that no longer works.
  const open = issued && pending.some((invite) => invite.code === issued.code) ? issued : null
  return (
    <Card title={text.invite} help={<InfoTip title={text.invite} text={text.inviteHelp} />}>
      {full ? (
        <p className="card__empty">{text.full}</p>
      ) : (
        <form className="item-form" aria-label={text.invite} noValidate onSubmit={handleSubmit}>
          <Field label={text.email} error={invalid ? ERRORS.invalid_email : undefined}>
            {(control) => (
              <input
                {...control}
                className="input"
                type="email"
                autoComplete="off"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setInvalid(false)
                }}
              />
            )}
          </Field>
          <ErrorLine message={error} />
          <Button type="submit" block disabled={busy}>
            {busy ? text.generating : text.generate}
          </Button>
        </form>
      )}
      {open && <IssuedInvite title={text.issuedFor(open.email)} code={open.code} message={memberInviteMessage(open)} />}
    </Card>
  )
}

export default function Members() {
  // undefined = loading; null = failed
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const authors = useContext(AuthorsContext)

  useEffect(() => {
    let active = true
    load().then(
      (value) => active && setData(value),
      () => active && setData(null),
    )
    return () => {
      active = false
    }
  }, [version])

  const reloadAuthors = authors?.reload
  const reload = useCallback(() => {
    setVersion((value) => value + 1)
    reloadAuthors?.()
  }, [reloadAuthors])

  const pending = data ? pendingInvites(data.invites) : []
  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      {data === undefined && <p className="t-body tone-neutral">{text.loading}</p>}
      {data === null && (
        <Card>
          <ErrorLine message={text.loadError} />
          <Button variant="secondary" onClick={reload}>
            {text.retry}
          </Button>
        </Card>
      )}
      {data && data.members.length === 0 && <p className="t-body tone-neutral">{text.noHousehold}</p>}
      {data && data.members.length > 0 && (
        <>
          <p className="t-body tone-neutral">{text.intro}</p>
          <MembersCard members={data.members} onChanged={reload} />
          <PendingCard invites={pending} onChanged={reload} />
          <InviteCard full={data.members.length >= MAX_MEMBERS} pending={pending} onChanged={reload} />
        </>
      )}
    </div>
  )
}
