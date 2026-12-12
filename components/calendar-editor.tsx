'use client'
import { useEffect, useRef, useState } from 'react'
import {
  requirementResults,
  type Draft,
  type Config,
  type Day,
  type Blocked,
} from '@/lib/calendar/public-model'

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function label(
  date: string,
  format: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' },
) {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', {
    ...format,
    timeZone: 'UTC',
  })
}
const full = (date: string) => label(date, { dateStyle: 'full' })
const count = (days: Day[]) => days.filter((d) => d.in_session).length

function DayDialog({
  days,
  config,
  blocks,
  close,
  save,
}: {
  days: Day[]
  config: Config
  blocks: Map<string, Blocked>
  close: () => void
  save?: (days: Day[]) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const single = days.length === 1
  const [session, setSession] = useState(
    single ? String(days[0].in_session) : '',
  )
  const [changes, setChanges] = useState<Record<string, boolean>>({})
  const [notes, setNotes] = useState(single ? days[0].notes : '')
  const [replace, setReplace] = useState(single)
  const restricted = days.filter((d) => blocks.has(d.date))
  const active = (d: Day) =>
    !blocks.has(d.date) && (session ? session === 'true' : d.in_session)
  function allowed(d: Day, a: Config['activities'][number]) {
    return (
      blocks.get(d.date)?.restriction_type !== 'NO_ACTIVITY' &&
      (active(d) ? a.allowed_when_in_session : a.allowed_when_not_in_session)
    )
  }
  const updated = days.map((d) => ({
    ...d,
    in_session: active(d),
    notes: replace ? notes : d.notes,
    activity_type_ids: config.activities
      .filter(
        (a) =>
          allowed(d, a) &&
          (changes[a.id] ?? d.activity_type_ids.includes(a.id)),
      )
      .map((a) => a.id),
  }))
  const losses = days.filter((d, i) =>
    d.activity_type_ids.some(
      (id) =>
        changes[id] !== false && !updated[i].activity_type_ids.includes(id),
    ),
  ).length
  return (
    <dialog
      ref={ref}
      aria-labelledby="date-title"
      onCancel={close}
      className="date-dialog"
    >
      <div className="stack">
        <div className="header-row">
          <h2 id="date-title">
            {single ? full(days[0].date) : days.length + ' dates selected'}
          </h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={close}
          >
            ×
          </button>
        </div>
        {!single && (
          <details>
            <summary>Review selected dates</summary>
            {days.map((d) => (
              <div key={d.date}>{full(d.date)}</div>
            ))}
          </details>
        )}
        {restricted.length > 0 && (
          <div className="notice">
            {single
              ? blocks.get(days[0].date)?.name
              : restricted.length + ' restricted dates'}{' '}
            · No session
            {restricted.every(
              (d) => blocks.get(d.date)?.restriction_type === 'NO_ACTIVITY',
            )
              ? ' or activities'
              : ''}
          </div>
        )}
        <label className="field">
          Children in session
          <select
            disabled={!save || restricted.length === days.length}
            value={session}
            onChange={(e) => setSession(e.target.value)}
          >
            {!single && <option value="">Keep existing schedule</option>}
            <option value="true">In session</option>
            <option value="false">No session</option>
          </select>
        </label>
        {!!config.activities.length && (
          <fieldset className="fieldset compact-stack stack" disabled={!save}>
            <legend>Activities</legend>
            {config.activities.map((a) => {
              const eligible = days.filter((d) => allowed(d, a))
              const total = updated.filter((d) =>
                d.activity_type_ids.includes(a.id),
              ).length
              return (
                <label key={a.id} className="checkbox-card">
                  <input
                    type="checkbox"
                    disabled={!eligible.length}
                    checked={!!total && total === eligible.length}
                    ref={(el) => {
                      if (el)
                        el.indeterminate = total > 0 && total < eligible.length
                    }}
                    onChange={(e) =>
                      setChanges({ ...changes, [a.id]: e.target.checked })
                    }
                  />
                  {a.name}{' '}
                  {!single &&
                    ' (' + total + ' of ' + eligible.length + ' eligible)'}
                </label>
              )
            })}
          </fieldset>
        )}
        {!!losses && (
          <div className="notice" role="status">
            This schedule removes incompatible activities on {losses} date(s).
          </div>
        )}
        {!single && (
          <label>
            <input
              type="checkbox"
              checked={replace}
              onChange={(e) => setReplace(e.target.checked)}
            />{' '}
            Replace notes on all selected dates
          </label>
        )}
        {replace && (
          <label className="field">
            Notes
            <textarea
              rows={3}
              readOnly={!save}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        )}
        <div className="actions-row">
          {save && (
            <button
              type="button"
              className="button"
              onClick={() => save(updated)}
            >
              {single ? 'Save changes' : 'Apply to ' + days.length + ' dates'}
            </button>
          )}
          <button
            type="button"
            className="button button-secondary"
            onClick={close}
          >
            {save ? 'Cancel' : 'Close details'}
          </button>
        </div>
      </div>
    </dialog>
  )
}

export function CalendarEditor({
  calendar: c,
  config,
  onChange,
}: {
  calendar: Draft
  config: Config
  onChange?: (days: Day[]) => void
}) {
  const months = [...new Set(c.days.map((d) => d.date.slice(0, 7)))]
  const [month, setMonth] = useState(months[0]),
    [all, setAll] = useState(false)
  const [selected, setSelected] = useState<string[]>([]),
    [bulk, setBulk] = useState(false),
    [anchor, setAnchor] = useState('')
  const [open, setOpen] = useState(false),
    [undo, setUndo] = useState<Day[] | null>(null)
  const blocks = new Map(
    config.blocked
      .filter((b) => b.school_year_id === c.school_year_id)
      .map((b) => [b.date, b]),
  )
  const results = requirementResults(c, config)
  const issues = results.filter((r) => !r.passes)
  const index = months.indexOf(month)
  function clear() {
    setSelected([])
    setAnchor('')
  }
  function choose(date: string, shift: boolean) {
    if (!bulk) {
      setSelected([date])
      setOpen(true)
      return
    }
    if (shift && anchor) {
      const [from, to] = [anchor, date].sort()
      setSelected([
        ...new Set([
          ...selected,
          ...c.days
            .filter((d) => d.date >= from && d.date <= to)
            .map((d) => d.date),
        ]),
      ])
    } else {
      setSelected(
        selected.includes(date)
          ? selected.filter((d) => d !== date)
          : [...selected, date],
      )
      setAnchor(date)
    }
  }
  function save(days: Day[]) {
    const edits = new Map(days.map((d) => [d.date, d]))
    setUndo(c.days)
    onChange?.(c.days.map((d) => edits.get(d.date) ?? d))
    setOpen(false)
    clear()
    setBulk(false)
  }
  return (
    <section className="planner stack">
      <details className="year-summary">
        <summary>
          {count(c.days)} session days this year · Totals & requirements{' '}
          {issues.length > 0 && (
            <span className="error">({issues.length} need attention)</span>
          )}
        </summary>
        {config.activities.map((a) => (
          <p key={a.id}>
            {a.name} ·{' '}
            {c.days.filter((d) => d.activity_type_ids.includes(a.id)).length}{' '}
            days
          </p>
        ))}
        {results.map((r) => (
          <p key={r.id} className={r.passes ? 'success' : 'error'}>
            {r.metric_type === 'SESSION_DAYS'
              ? 'Session days'
              : config.activities.find((a) => a.id === r.activity_type_id)
                  ?.name}
            : {r.actual_count} ({r.minimum_count ?? '—'} min /{' '}
            {r.maximum_count ?? '—'} max) ·{' '}
            {r.passes
              ? 'Pass'
              : r.severity === 'BLOCK'
                ? 'Blocking'
                : 'Warning'}
          </p>
        ))}
      </details>
      <div className="planner-tools">
        <div className="actions-row">
          <button
            className="icon-button"
            aria-label="Previous month"
            disabled={!index}
            onClick={() => {
              setAll(false)
              setMonth(months[index - 1])
            }}
          >
            ‹
          </button>
          <select
            className="month-select"
            aria-label="Calendar month"
            value={all ? 'all' : month}
            onChange={(e) => {
              setAll(e.target.value === 'all')
              if (e.target.value !== 'all') setMonth(e.target.value)
            }}
          >
            <option value="all">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {label(m + '-01')}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            aria-label="Next month"
            disabled={index === months.length - 1}
            onClick={() => {
              setAll(false)
              setMonth(months[index + 1])
            }}
          >
            ›
          </button>
          <button
            className="button button-small button-secondary"
            onClick={() => setAll(!all)}
          >
            {all ? 'One month' : 'All months'}
          </button>
          {onChange && (
            <button
              className="button button-small button-secondary"
              aria-pressed={bulk}
              onClick={() => {
                clear()
                setBulk(!bulk)
              }}
            >
              {bulk ? 'Stop selecting' : 'Select multiple'}
            </button>
          )}
          {onChange && undo && (
            <button
              className="button button-small button-secondary"
              onClick={() => {
                onChange(undo)
                setUndo(null)
              }}
            >
              Undo last edit
            </button>
          )}
          {onChange && bulk && (
            <button
              className="button button-small"
              disabled={!selected.length}
              onClick={() => setOpen(true)}
            >
              Edit selected ({selected.length})
            </button>
          )}
        </div>
        <div className="planner-key">
          {bulk
            ? 'Tap dates across months or Shift-click a range.'
            : onChange
              ? 'Select a date to edit.'
              : 'Select a date for details.'}{' '}
          <b>● In session</b> ○ Off <strong>■ Restricted</strong>
        </div>
      </div>
      {(all ? months : [month]).map((m) => {
        const days = c.days.filter((d) => d.date.startsWith(m))
        const lead = new Date(m + '-01T00:00Z').getUTCDay()
        const length = new Date(
          Date.UTC(Number(m.slice(0, 4)), Number(m.slice(-2)), 0),
        ).getUTCDate()
        const byDate = new Map(days.map((d) => [d.date, d]))
        return (
          <section key={m} className="month-sheet">
            <div className="header-row">
              <h2>{label(m + '-01')}</h2>
              <span>{count(days)} session days</span>
            </div>
            <div className="day-grid">
              {weekdays.map((w) => (
                <strong key={w}>{w}</strong>
              ))}
              {Array.from(
                { length: Math.ceil((lead + length) / 7) * 7 },
                (_, i) => {
                  const n = i - lead + 1,
                    date = m + '-' + String(n).padStart(2, '0'),
                    d = byDate.get(date)
                  if (!d)
                    return (
                      <span key={i} className="outside">
                        {n > 0 && n <= length ? n : ''}
                      </span>
                    )
                  const block = blocks.get(date),
                    activities = config.activities
                      .filter((a) => d.activity_type_ids.includes(a.id))
                      .map((a) => a.name)
                  const selectedDay = bulk && selected.includes(date)
                  return (
                    <button
                      type="button"
                      key={i}
                      aria-pressed={bulk ? selectedDay : undefined}
                      aria-label={[
                        full(date),
                        d.in_session ? 'In session' : 'Off',
                        block?.name,
                        ...activities,
                        d.notes ? 'Has notes' : '',
                      ]
                        .filter(Boolean)
                        .join(', ')}
                      className={
                        'day-cell ' +
                        (d.in_session ? 'session ' : '') +
                        (selectedDay ? 'selected ' : '') +
                        (block ? 'blocked' : '')
                      }
                      onClick={(e) => choose(date, e.shiftKey)}
                    >
                      <strong>
                        {n}
                        {selectedDay ? ' ✓' : ''}
                      </strong>
                      <span>
                        {block ? '■' : d.in_session ? '●' : '○'}{' '}
                        <em>
                          {block?.name ?? (d.in_session ? 'In session' : 'Off')}
                        </em>
                      </span>
                      {!!activities.length && (
                        <small>{activities.join(' · ')}</small>
                      )}
                      {d.notes && <small>Note</small>}
                    </button>
                  )
                },
              )}
            </div>
          </section>
        )
      })}
      {open && (
        <DayDialog
          days={c.days.filter((d) => selected.includes(d.date))}
          config={config}
          blocks={blocks}
          close={() => setOpen(false)}
          save={onChange ? save : undefined}
        />
      )}
    </section>
  )
}
