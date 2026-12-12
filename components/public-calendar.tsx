'use client'
import { useRef, useEffect, useState, type FormEvent } from 'react'
import { CalendarEditor } from './calendar-editor'
import { request, privateLink } from '@/lib/calendar/client-api'
import {
  generateDraft,
  requirementResults,
  type Config,
  type Draft,
  type Submission,
} from '@/lib/calendar/public-model'
const weekdays = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]
export function CalendarCreator() {
  const review = useRef<HTMLDialogElement>(null)
  const [type, setType] = useState(''),
    [year, setYear] = useState('')
  const [config, setConfig] = useState<Config | null>(null),
    [draft, setDraft] = useState<Draft | null>(null),
    [record, setRecord] = useState<Submission | null>(null),
    [edit, setEdit] = useState(''),
    [editing, setEditing] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [copied, setCopied] = useState(false)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const c = await request<Config>()
        if (!active) return
        setConfig(c)
        const fragment = window.location.hash.slice(1)
        if (fragment) {
          const [id, edit] = fragment.split('.')
          const r = await request<{ calendar: Submission }>({
            action: 'lookup',
            id,
            edit,
          })
          if (active) {
            setRecord(r.calendar)
            setDraft(r.calendar)
            setEdit(edit)
          }
        }
      } catch (e) {
        if (active)
          setError(e instanceof Error ? e.message : 'Unable to load calendars.')
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])
  function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!config) return
    const f = new FormData(e.currentTarget)
    try {
      setDraft(
        generateDraft(
          {
            submitter_name: String(f.get('name')),
            program_id: String(f.get('school')),
            school_year_id: String(f.get('year')),
            calendar_type_id: String(f.get('type')),
            start_date: String(f.get('start')),
            end_date: String(f.get('end')),
            session_weekdays: f.getAll('weekday').map(Number),
          },
          config,
        ),
      )
      window.scrollTo(0, 0)
      setEditing(true)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid calendar.')
    }
  }
  async function submit() {
    if (!draft || busy) return
    setBusy(true)
    setError('')
    try {
      const r = await request<{ calendar: Submission; edit?: string }>(
        record
          ? {
              action: 'resubmit',
              id: record.id,
              revision: record.revision,
              edit,
              calendar: draft,
            }
          : { action: 'submit', calendar: draft },
      )
      const secret = r.edit ?? edit
      setRecord(r.calendar)
      setDraft(r.calendar)
      setEdit(secret)
      setEditing(false)
      window.history.replaceState(null, '', privateLink(r.calendar.id, secret))
      window.scrollTo(0, 0)
    } catch (e) {
      window.scrollTo(0, 0)
      setError(e instanceof Error ? e.message : 'Submission failed.')
    } finally {
      setBusy(false)
    }
  }
  function reset() {
    if (draft && editing && !window.confirm('Discard unsaved changes?')) return
    setDraft(null)
    setRecord(null)
    setEdit('')
    setEditing(false)
    setError('')
    window.history.replaceState(null, '', '/')
  }
  const range = config?.years.find((y) => y.id === year),
    required = config?.types.find((t) => t.id === type)?.days_per_week
  return (
    <main className="page-shell">
      <section className="card card-wide stack">
        <div>
          <p className="muted">Oakland Schools • GSRP</p>
          <h1>
            {record
              ? 'Your submitted calendar'
              : draft
                ? 'Customize calendar'
                : 'Create your program calendar'}
          </h1>
          <p className="muted">
            No account required. Create your calendar, submit for review, and
            save your private link to check its status.
          </p>
        </div>
        {error && (
          <div role="alert" className="alert alert-error">
            {error}
          </div>
        )}
        {!config ? (
          <p>
            {error
              ? 'Refresh the page to retry.'
              : 'Loading calendar settings…'}
          </p>
        ) : !draft ? (
          <form className="stack" onSubmit={generate}>
            <div className="form-grid">
              <label className="field">
                Your name
                <input
                  name="name"
                  required
                  maxLength={200}
                  autoComplete="name"
                />
              </label>
              <label className="field">
                School / program
                <select name="school" required defaultValue="">
                  <option value="" disabled>
                    Select program
                  </option>
                  {config.programs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                School year
                <select
                  name="year"
                  required
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                >
                  <option value="" disabled>
                    Select year
                  </option>
                  {config.years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Calendar type
                <select
                  name="type"
                  required
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                >
                  <option value="" disabled>
                    Select type
                  </option>
                  {config.types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                First calendar date
                <input
                  name="start"
                  type="date"
                  min={range?.start_date}
                  max={range?.end_date}
                  required
                />
              </label>
              <label className="field">
                Last calendar date
                <input
                  name="end"
                  type="date"
                  min={range?.start_date}
                  max={range?.end_date}
                  required
                />
              </label>
            </div>
            <fieldset className="fieldset">
              <legend>
                Normal session weekdays {required && ' · Choose ' + required}
              </legend>
              <div className="checkbox-grid">
                {weekdays.map((w, i) => (
                  <label className="checkbox-card" key={w}>
                    <input type="checkbox" name="weekday" value={i} /> {w}
                  </label>
                ))}
              </div>
            </fieldset>
            <button className="button fit-button">Generate calendar</button>
          </form>
        ) : (
          <>
            <div className="header-row">
              <div>
                <h2>
                  {config.programs.find((p) => p.id === draft.program_id)
                    ?.name ?? 'Program'}
                </h2>
                <p>
                  {draft.submitter_name} ·{' '}
                  {
                    config.years.find((y) => y.id === draft.school_year_id)
                      ?.name
                  }{' '}
                  ·{' '}
                  {
                    config.types.find((t) => t.id === draft.calendar_type_id)
                      ?.name
                  }
                </p>
              </div>
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={reset}
              >
                Create another
              </button>
            </div>
            {record && (
              <div className="stat stack">
                <strong className={'status ' + record.status.toLowerCase()}>
                  {record.status.replaceAll('_', ' ')}
                </strong>
                {record.review_notes && (
                  <p>Admin notes: {record.review_notes}</p>
                )}
                <p>
                  Keep this private link. Anyone with it can view or revise your
                  calendar when permitted.
                </p>
                <label className="field">
                  Private editing link
                  <input
                    readOnly
                    value={
                      typeof window === 'undefined'
                        ? ''
                        : privateLink(record.id, edit)
                    }
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <button
                  className="button button-secondary fit-button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        privateLink(record.id, edit),
                      )
                      setCopied(true)
                    } catch {
                      setError('Select the link and copy it manually.')
                    }
                  }}
                >
                  {copied ? 'Copied' : 'Copy private link'}
                </button>
                {!editing && record.status !== 'PENDING' && (
                  <button
                    className="button fit-button"
                    onClick={() => setEditing(true)}
                  >
                    Edit and resubmit
                  </button>
                )}
              </div>
            )}
            <CalendarEditor
              key={(record?.id ?? draft.start_date) + String(editing)}
              calendar={draft}
              config={config}
              onChange={
                editing && !busy
                  ? (days) => setDraft({ ...draft, days })
                  : undefined
              }
            />
            {editing && (
              <div className="actions-row">
                <button
                  className="button"
                  disabled={
                    busy ||
                    requirementResults(draft, config).some(
                      (r) => !r.passes && r.severity === 'BLOCK',
                    )
                  }
                  onClick={() => review.current?.showModal()}
                >
                  {busy ? 'Submitting…' : 'Review & submit'}
                </button>
                {requirementResults(draft, config).some(
                  (r) => !r.passes && r.severity === 'BLOCK',
                ) && (
                  <span className="error">
                    Resolve blocking items under Totals & requirements above.
                  </span>
                )}
                <dialog
                  ref={review}
                  className="date-dialog"
                  aria-labelledby="review-title"
                >
                  <div className="stack">
                    <h2 id="review-title">Submit for approval?</h2>
                    <strong>
                      {
                        config.programs.find((p) => p.id === draft.program_id)
                          ?.name
                      }{' '}
                      ·{' '}
                      {
                        config.types.find(
                          (t) => t.id === draft.calendar_type_id,
                        )?.name
                      }
                    </strong>
                    <div>
                      {draft.start_date} through {draft.end_date} ·{' '}
                      {draft.days.filter((d) => d.in_session).length} session
                      days
                    </div>
                    {config.activities.map((a) => (
                      <div key={a.id}>
                        {a.name} ·{' '}
                        {
                          draft.days.filter((d) =>
                            d.activity_type_ids.includes(a.id),
                          ).length
                        }{' '}
                        days
                      </div>
                    ))}
                    {requirementResults(draft, config).some(
                      (r) => !r.passes,
                    ) && (
                      <div className="notice">
                        Some requirements have warnings. Check your totals
                        before submitting.
                      </div>
                    )}
                    <div>
                      Editing pauses during review. Save your private link after
                      submitting.
                    </div>
                    <div className="actions-row">
                      <button
                        className="button button-secondary"
                        onClick={() => review.current?.close()}
                      >
                        Keep editing
                      </button>
                      <button
                        className="button"
                        onClick={() => {
                          review.current?.close()
                          void submit()
                        }}
                      >
                        Submit for approval
                      </button>
                    </div>
                  </div>
                </dialog>
                {record && (
                  <button
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => {
                      setDraft(record)
                      setEditing(false)
                    }}
                  >
                    Cancel edits
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </main>
  )
}
