// Admin → "Mensagens" (T16h, ADR-055): what people sent through "Enviar sugestão".
import { useState } from 'react'
import { updateFeedback, type Feedback } from '../data/feedback.ts'
import { filterFeedback, shortVersion, type FeedbackFilter, type FeedbackStatus, type FeedbackType } from '../domain/feedback.ts'
import { Badge, type BadgeTone } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Card } from '../ui/Card.tsx'
import { Field } from '../ui/Field.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'

const text = {
  title: 'Mensagens',
  help: 'Sugestões e problemas enviados pelo app em "Enviar sugestão". A nota é só para administradores: quem enviou não vê.',
  newCount: (count: number) => (count === 1 ? '1 nova' : `${count} novas`),
  type: 'Tipo',
  status: 'Situação',
  allTypes: 'Todos',
  allStatuses: 'Todas',
  types: { suggestion: 'Sugestão', bug: 'Problema' } satisfies Record<FeedbackType, string>,
  statuses: { new: 'Nova', in_review: 'Em análise', resolved: 'Resolvida' } satisfies Record<FeedbackStatus, string>,
  empty: 'Nenhuma mensagem ainda.',
  noMatch: 'Nenhuma mensagem com esses filtros.',
  household: (name: string | null) => (name ? `Casa: ${name}` : 'Sem casa'),
  route: (route: string | null) => `Tela: ${route ?? 'não informada'}`,
  version: (version: string | null) => `Versão: ${version ? shortVersion(version) : 'não informada'}`,
  viewport: (size: string) => `Janela: ${size}`,
  note: 'Nota',
  savedNote: (note: string) => `Nota: ${note}`,
  edit: 'Alterar situação',
  editLabel: 'Situação e nota',
  save: 'Salvar',
  back: 'Voltar',
  error: 'Não foi possível concluir. Tente novamente.',
}

const STATUS_TONE: Record<FeedbackStatus, BadgeTone> = { new: 'estimated', in_review: 'neutral', resolved: 'ok' }
const TYPES = Object.keys(text.types) as FeedbackType[]
const STATUSES = Object.keys(text.statuses) as FeedbackStatus[]

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function FeedbackSection({ feedback, onChanged }: { feedback: Feedback[]; onChanged: () => void }) {
  const [filter, setFilter] = useState<FeedbackFilter>({ type: 'all', status: 'all' })
  const shown = filterFeedback(feedback, filter)
  const unread = feedback.filter((item) => item.status === 'new').length

  return (
    <Card title={text.title} help={<InfoTip title={text.title} text={text.help} />} aside={<span className="t-label">{text.newCount(unread)}</span>}>
      {feedback.length === 0 ? (
        <p className="card__empty">{text.empty}</p>
      ) : (
        <>
          <div className="feedback-filters">
            <Field label={text.type}>
              {(control) => (
                <select
                  {...control}
                  className="input"
                  value={filter.type}
                  onChange={(event) => setFilter({ ...filter, type: event.target.value as FeedbackFilter['type'] })}
                >
                  <option value="all">{text.allTypes}</option>
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {text.types[type]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={text.status}>
              {(control) => (
                <select
                  {...control}
                  className="input"
                  value={filter.status}
                  onChange={(event) => setFilter({ ...filter, status: event.target.value as FeedbackFilter['status'] })}
                >
                  <option value="all">{text.allStatuses}</option>
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {text.statuses[status]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {shown.length === 0 ? (
            <p className="card__empty">{text.noMatch}</p>
          ) : (
            <ul className="item-list" aria-label={text.title}>
              {shown.map((item) => (
                <FeedbackRow key={item.id} item={item} onChanged={onChanged} />
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

function FeedbackRow({ item, onChanged }: { item: Feedback; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [status, setStatus] = useState(item.status)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  function edit() {
    setStatus(item.status)
    setNote(item.adminNote ?? '')
    setError(false)
    setEditing(true)
  }

  async function save() {
    setBusy(true)
    setError(false)
    try {
      await updateFeedback(item.id, status, note)
      setEditing(false)
      onChanged()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="admin-row">
      <div className="admin-row__title">
        <Badge tone={item.type === 'bug' ? 'alert' : 'neutral'}>{text.types[item.type]}</Badge>
        <Badge tone={STATUS_TONE[item.status]}>{text.statuses[item.status]}</Badge>
      </div>
      <p className="t-body feedback-text">{item.message}</p>
      <p className="t-caption tone-neutral feedback-text">
        {item.userEmail} · {text.household(item.householdName)} · {formatDate(item.createdAt)}
      </p>
      <p className="t-caption tone-neutral feedback-text">
        {[text.route(item.route), text.version(item.appVersion), item.viewport && text.viewport(item.viewport)].filter(Boolean).join(' · ')}
      </p>
      {item.userAgent && <p className="t-caption tone-neutral feedback-text">{item.userAgent}</p>}
      {item.adminNote && !editing && <p className="t-body feedback-text">{text.savedNote(item.adminNote)}</p>}
      {editing ? (
        <div className="item-form" role="group" aria-label={text.editLabel}>
          <Field label={text.status}>
            {(control) => (
              <select {...control} className="input" value={status} onChange={(event) => setStatus(event.target.value as FeedbackStatus)}>
                {STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {text.statuses[value]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={text.note}>
            {(control) => (
              <textarea {...control} className="input textarea" rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
            )}
          </Field>
          {error && (
            <p className="field__error" role="alert">
              {text.error}
            </p>
          )}
          <ButtonGroup>
            <Button variant="secondary" disabled={busy} onClick={() => void save()}>
              {text.save}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
              {text.back}
            </Button>
          </ButtonGroup>
        </div>
      ) : (
        <ButtonGroup>
          <Button variant="ghost" onClick={edit}>
            {text.edit}
          </Button>
        </ButtonGroup>
      )}
    </li>
  )
}
