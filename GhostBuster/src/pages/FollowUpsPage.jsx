import DatePicker from "./DatePicker"
import React, { useEffect, useMemo, useRef, useState } from "react"
import { api } from "../api"
import { readPreferences } from "../preferences"
import {
  getReminderDueStatus,
  daysOverdue,
  daysUntilDue,
  sortRemindersForDisplay,
  parseDueDay,
  formatDayIso,
} from "../reminderUtils"
import { generateAutoReminders, dismissAutoSuggestion } from "../autoReminders"
import { cx, Icon, Button, Avatar, EmptyNote, INPUT_CLASS, SELECT_CLASS, formatToday } from "./ui"

const noDash = (s) => String(s || "").replace(/\s*—\s*/g, ". ")

function shortDate(value) {
  const d = parseDueDay(value)
  return d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "No date"
}

function statusOf(r) {
  if (r.done) return "completed"
  const s = getReminderDueStatus(r)
  if (s.overdue) return "overdue"
  if (s.dueToday) return "today"
  return "upcoming"
}

const STAT_CARDS = [
  { key: "today", label: "Due Today", icon: "today", iconClass: "text-warning" },
  { key: "overdue", label: "Overdue", icon: "error_outline", iconClass: "text-light-error", valueClass: "text-light-error" },
  { key: "upcoming", label: "Upcoming (14 Days)", icon: "event", iconClass: "text-light-primary" },
  { key: "waiting", label: "Waiting For Responses", icon: "hourglass_top", iconClass: "text-light-secondary" },
]

// Gmail follow-up reminders ("Follow up on ...") mean you wrote last; treat them as waiting when unset.
const isWaiting = (r) => (typeof r.waitingOn === "boolean" ? r.waitingOn : /^follow up on/i.test(String(r.reason || "")))

const PRIORITY_BADGE = {
  high: ["High priority", "bg-light-error-container/60 text-light-on-error-container"],
  medium: ["Medium", "bg-light-surface-container-low text-light-on-surface-variant"],
  low: ["Low", "bg-light-surface-container-low text-light-on-surface-variant"],
}

function promiseError(e) {
  const m = e?.message || ""
  if (e?.status === 503 || /ANTHROPIC_API_KEY/.test(m)) return "Finding promises needs AI, which is not set up on this server."
  if (e?.status === 429) return "Claude is busy right now. Try again in a minute."
  if (e?.status === 402) return "You have used all the AI requests available on this account."
  return m || "Could not refresh promises."
}

const FILTERS = [
  ["active", "All Active"],
  ["overdue", "Overdue"],
  ["today", "Due Today"],
  ["upcoming", "Upcoming"],
  ["completed", "Completed"],
]

const ROW_ICON_BTN =
  "p-2 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change"

const emptyQuick = () => {
  const d = new Date()
  d.setDate(d.getDate() + 3)
  return { contactName: "", reason: "", dueDate: formatDayIso(d), priority: "" }
}

function waitingSince(r) {
  const raw = r.createdAt || r.dueDate
  const d = raw ? parseDueDay(String(raw).slice(0, 10)) : null
  if (!d) return ""
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.max(0, Math.round((today - d) / 86400000))
  return `Sent ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} \u00b7 ${days}d waiting`
}


export default function FollowUpsPage({ openContact, onDataChanged, openCompose }) {
  const [quick, setQuick] = useState(emptyQuick)
  const [quickBusy, setQuickBusy] = useState(false)
  const [quickMsg, setQuickMsg] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [contacts, setContacts] = useState([])
  const [reminders, setReminders] = useState([])
  const [logs, setLogs] = useState([])
  const [lastResumeUpdate, setLastResumeUpdate] = useState("")
  const [googleConnected, setGoogleConnected] = useState(false)
  const [filter, setFilter] = useState("active")
  const quickContactRef = useRef(null)
  const [editingId, setEditingId] = useState(null)
  const [editDate, setEditDate] = useState("")
  const [busyId, setBusyId] = useState(null)
  const [dismissRev, setDismissRev] = useState(0)
  const [editPriority, setEditPriority] = useState("")
  const [promises, setPromises] = useState([])
  const [promisesBusy, setPromisesBusy] = useState(false)
  const [promisesError, setPromisesError] = useState(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [c, r, g, l, p] = await Promise.allSettled([
        api.getContacts(),
        api.getReminders(),
        api.getGoogleCalendarStatus(),
        api.getOutreachLogs(),
        api.getProfile(),
      ])
      api.getPromises().then((x) => !cancelled && setPromises(x?.promises || []), () => {})
      if (cancelled) return
      if (c.status === "fulfilled") setContacts(c.value?.contacts || [])
      if (r.status === "fulfilled") setReminders(r.value?.reminders || [])
      else setError("Could not load your reminders. Try refreshing.")
      if (g.status === "fulfilled") setGoogleConnected(Boolean(g.value?.connected))
      if (l.status === "fulfilled") setLogs(l.value?.logs || [])
      if (p.status === "fulfilled") setLastResumeUpdate(p.value?.profile?.lastResumeUpdate || "")
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function refresh() {
    const { reminders: list } = await api.getReminders()
    setReminders(list || [])
    onDataChanged?.()
  }

  async function run(id, fn, success) {
    setError(null)
    setNotice(null)
    setBusyId(id)
    try {
      await fn()
      await refresh()
      if (success) setNotice(success)
      return true
    } catch (e) {
      setError(e.message || "Something went wrong.")
      return false
    } finally {
      setBusyId(null)
    }
  }

  const byName = useMemo(() => {
    const m = new Map()
    for (const c of contacts) if (c?.name) m.set(c.name.trim().toLowerCase(), c)
    return m
  }, [contacts])

  const counts = useMemo(() => {
    const out = { today: 0, overdue: 0, upcoming: 0, completed: 0, waiting: 0 }
    for (const r of reminders) {
      const s = statusOf(r)
      if (s !== "completed" && isWaiting(r)) out.waiting += 1
      if (s === "upcoming") {
        const d = daysUntilDue(r)
        if (d == null || d <= 14) out.upcoming += 1
      } else out[s] += 1
    }
    return out
  }, [reminders])

  const queue = useMemo(() => {
    const list = reminders.filter((r) => {
      const s = statusOf(r)
      if (filter === "active") return s !== "completed"
      return s === filter
    })
    return sortRemindersForDisplay(list)
  }, [reminders, filter])

  const waitingList = useMemo(() => reminders.filter((r) => !r.done && isWaiting(r)), [reminders])

  async function quickAdd(e) {
    e.preventDefault()
    setQuickMsg(null)
    const reason = quick.reason.trim()
    if (!quick.contactName || !reason || !quick.dueDate) {
      setError("Pick a contact, add a reminder, and choose a due date.")
      return
    }
    setQuickBusy(true)
    const name = quick.contactName
    const ok = await run("quick", () =>
      api.createReminder({ contactName: name, reason, customReason: reason, dueDate: quick.dueDate, priority: quick.priority, done: false, syncToCalendar: readPreferences().defaultSyncToCalendar })
    )
    setQuickBusy(false)
    if (ok) {
      setQuick(emptyQuick())
      setQuickMsg(`Follow-up scheduled for ${name}.`)
    }
  }

  const suggestions = useMemo(
    () =>
      generateAutoReminders({ contacts, outreachLogs: logs, savedReminders: reminders, lastResumeUpdate }).slice(0, 5),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contacts, logs, reminders, lastResumeUpdate, dismissRev]
  )

  function dismiss(s) {
    if (s?.suggestionKey) dismissAutoSuggestion(s.suggestionKey)
    setDismissRev((n) => n + 1)
  }

  async function approve(s) {
    const ok = await run(
      s.id,
      () =>
        api.createReminder({
          contactName: s.contactName.trim(),
          reason: s.reason,
          dueDate: s.dueDate,
          done: false,
          syncToCalendar: readPreferences().defaultSyncToCalendar,
        }),
      `Scheduled a check-in with ${s.contactName}.`
    )
    if (ok) dismiss(s)
  }

  async function saveDate(r) {
    if (!editDate) return
    if (await run(r.id, () => api.patchReminder(r.id, { dueDate: editDate, priority: editPriority }), "Reminder updated."))
      setEditingId(null)
  }

  async function refreshPromises() {
    setPromisesError(null)
    setPromisesBusy(true)
    try {
      const out = await api.refreshPromises()
      setPromises(out?.promises || [])
    } catch (e) {
      setPromisesError(promiseError(e))
    } finally {
      setPromisesBusy(false)
    }
  }

  async function togglePromise(p) {
    setPromises((list) => list.map((x) => (x.id === p.id ? { ...x, done: !p.done } : x)))
    try {
      await api.updatePromise(p.id, { done: !p.done })
    } catch (e) {
      setPromises((list) => list.map((x) => (x.id === p.id ? { ...x, done: p.done } : x)))
      setPromisesError(e.message || "Could not update that promise.")
    }
  }

  return (
    <>
      <section aria-labelledby="followup-page-heading" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-prose">
          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{formatToday()}</span>
          <h1
            id="followup-page-heading"
            className="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance"
          >
            Follow-ups
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
            Stay on top of due check-ins and overdue reminders across your network.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Button
            icon="add_alert"
            onClick={() => {
              const el = quickContactRef.current
              if (!el) return
              el.scrollIntoView({ behavior: "smooth", block: "center" })
              setTimeout(() => el.focus(), 250)
            }}
          >
            New Reminder
          </Button>
        </div>
      </section>


      {error && <EmptyNote icon="error">{error}</EmptyNote>}
      {notice && <EmptyNote icon="check_circle">{notice}</EmptyNote>}

      <section aria-label="Follow-up summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
        {STAT_CARDS.map((s) => (
          <article
            key={s.key}
            className="h-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-label-md font-label text-light-on-surface-variant">{s.label}</span>
              <Icon name={s.icon} size={18} className={s.iconClass} />
            </div>
            {loading ? (
              <div className="h-8 w-10 rounded bg-light-surface-container-low animate-pulse" />
            ) : (
              <p
                className={cx(
                  "font-headline text-headline-md tabular-nums",
                  s.valueClass && counts[s.key] > 0 ? s.valueClass : "text-light-on-surface"
                )}
              >
                {counts[s.key]}
              </p>
            )}
          </article>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-light-outline-variant" role="tablist" aria-label="Filter follow-ups">
        {FILTERS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={filter === k}
            onClick={() => setFilter(k)}
            className={cx(
              "px-3.5 py-2 rounded-full border transition-colors duration-state-change",
              filter === k
                ? "bg-lavender-soft border-lavender-border text-light-primary"
                : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface-variant hover:bg-lavender-soft/60"
            )}
          >
            <span className="text-label-md font-label">{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="flex flex-col gap-6 xl:col-span-8">
          <section aria-labelledby="tasks-table-heading" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="tasks-table-heading" className="font-headline text-headline-sm text-light-on-surface">
                Follow-up Queue
              </h2>
              <span className="text-label-sm font-label text-light-on-surface-variant">
                {queue.length} {queue.length === 1 ? "reminder" : "reminders"}
              </span>
            </div>
            {loading ? (
              <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="p-4 sm:p-5 flex items-start gap-3.5 animate-pulse">
                    <div className="w-10 h-10 rounded-full bg-light-surface-container-low shrink-0" />
                    <div className="flex-1 flex flex-col gap-2">
                      <div className="h-3 w-1/3 rounded bg-light-surface-container-low" />
                      <div className="h-3 w-2/3 rounded bg-light-surface-container-low" />
                    </div>
                  </div>
                ))}
              </div>
            ) : queue.length === 0 ? (
              <EmptyNote icon="task_alt">
                {filter === "completed"
                  ? "No completed follow-ups yet."
                  : filter === "active"
                    ? "No active follow-ups. Add a reminder or approve a suggestion."
                    : "Nothing in this view."}
              </EmptyNote>
            ) : (
              <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
                {queue.map((r) => {
                  const c = byName.get(String(r.contactName || "").trim().toLowerCase())
                  const st = statusOf(r)
                  const busy = busyId === r.id
                  return (
                    <div
                      key={r.id}
                      className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-lavender-soft/25 transition-colors duration-state-change"
                    >
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <Avatar name={r.contactName} size={40} className="mt-0.5" />
                        <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            {c ? (
                              <button
                                type="button"
                                onClick={() => openContact?.(c.id)}
                                className="text-title-sm font-title text-light-on-surface hover:text-light-primary hover:underline"
                              >
                                {r.contactName}
                              </button>
                            ) : (
                              <span className="text-title-sm font-title text-light-on-surface">{r.contactName}</span>
                            )}
                            {c?.company && (
                              <span className="text-body-sm font-body text-light-on-surface-variant">{c.company}</span>
                            )}
                            {st === "overdue" && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-light-error-container text-light-on-error-container tabular-nums">
                                <span className="text-label-sm font-label">{daysOverdue(r)}d Overdue</span>
                              </span>
                            )}
                            {st === "today" && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-warning-container text-warning tabular-nums">
                                <span className="text-label-sm font-label">Due Today</span>
                              </span>
                            )}
                            {st === "upcoming" && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-lavender-soft border border-lavender-border text-light-primary tabular-nums">
                                <span className="text-label-sm font-label">Upcoming</span>
                              </span>
                            )}
                            {st === "completed" && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-success-container text-success">
                                <span className="text-label-sm font-label">Completed</span>
                              </span>
                            )}
                            {PRIORITY_BADGE[r.priority] && (
                              <span className={cx("inline-flex items-center px-2 py-0.5 rounded", PRIORITY_BADGE[r.priority][1])}>
                                <span className="text-label-sm font-label">{PRIORITY_BADGE[r.priority][0]}</span>
                              </span>
                            )}
                          </div>
                          <p className="text-body-md font-body text-light-on-surface text-pretty">
                            {noDash(r.customReason || r.reason)}
                          </p>
                          {editingId === r.id ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <DatePicker compact ariaLabel="New due date" value={editDate} onChange={setEditDate} />
                              <select
                                aria-label="Priority"
                                className={cx(SELECT_CLASS, "!w-auto !py-1.5")}
                                value={editPriority}
                                onChange={(e) => setEditPriority(e.target.value)}
                              >
                                <option value="">No priority</option>
                                <option value="high">High priority</option>
                                <option value="medium">Medium</option>
                                <option value="low">Low</option>
                              </select>
                              <Button size="sm" onClick={() => saveDate(r)} disabled={busy}>
                                Save
                              </Button>
                              <Button size="sm" variant="tertiary" onClick={() => setEditingId(null)}>
                                Cancel
                              </Button>
                              {!isWaiting(r) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    if (await run(r.id, () => api.patchReminder(r.id, { waitingOn: true }), "Marked as waiting for a reply."))
                                      setEditingId(null)
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-light-on-surface-variant hover:bg-lavender-soft hover:text-light-primary transition-colors duration-state-change disabled:opacity-50"
                                >
                                  <Icon name="hourglass_top" size={16} />
                                  <span className="text-label-sm font-label">Mark As Waiting</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                              Due {shortDate(r.dueDate)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 self-end lg:self-center">
                        {!r.done && (
                          <button
                            type="button"
                            className={ROW_ICON_BTN}
                            aria-label="Edit date and priority"
                            title="Edit date and priority"
                            onClick={() => {
                              setEditingId(r.id)
                              setEditPriority(r.priority || "")
                              setEditDate(String(r.dueDate || "").slice(0, 10))
                            }}
                          >
                            <Icon name="edit" size={18} />
                          </button>
                        )}
                        {googleConnected && !r.done && (
                          <button
                            type="button"
                            className={cx(ROW_ICON_BTN, r.googleEventId && "text-light-primary")}
                            aria-label={r.googleEventId ? "On Google Calendar" : "Add to Google Calendar"}
                            title={r.googleEventId ? "On Google Calendar" : "Add to Google Calendar"}
                            disabled={busy || Boolean(r.googleEventId)}
                            onClick={() => run(r.id, () => api.syncReminderToCalendar(r.id), "Added to Google Calendar.")}
                          >
                            <Icon name={r.googleEventId ? "event_available" : "event"} size={18} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            run(r.id, () => api.patchReminder(r.id, { done: !r.done }), r.done ? "Reminder reopened." : "Marked complete.")
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-lavender-soft border border-lavender-border text-light-primary hover:bg-light-primary-container transition-colors duration-state-change whitespace-nowrap disabled:opacity-50"
                        >
                          <Icon name={r.done ? "undo" : "check_circle"} size={16} />
                          <span className="text-label-md font-label">{r.done ? "Reopen" : "Mark Complete"}</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section aria-labelledby="waiting-heading" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="waiting-heading" className="font-headline text-headline-sm text-light-on-surface">
                Waiting For Responses
              </h2>
              <span className="text-label-sm font-label text-light-on-surface-variant">Messages Sent Awaiting Reply</span>
            </div>
            <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
              {waitingList.length === 0 ? (
                <p className="p-4 text-body-sm font-body text-light-on-surface-variant text-pretty">
                  Nothing pending. When GhostBuster scans Gmail it adds a follow-up here for threads where you wrote last, and you can mark any reminder in the queue as waiting from its edit controls.
                </p>
              ) : (
                waitingList.map((r) => {
                  const c = byName.get(String(r.contactName || "").trim().toLowerCase())
                  const since = waitingSince(r)
                  return (
                    <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <Avatar name={r.contactName || "Contact"} size={40} />
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-title-sm font-title text-light-on-surface">{r.contactName}</span>
                            {c?.company && <span className="text-body-sm font-body text-light-on-surface-variant">{c.company}</span>}
                            {since && <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{since}</span>}
                          </div>
                          <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                            {noDash(r.customReason || r.reason)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {c && openCompose && (
                          <button
                            type="button"
                            onClick={() => openCompose({ contactId: c.id })}
                            className="px-3 py-1.5 rounded text-light-primary hover:bg-lavender-soft transition-colors duration-state-change"
                          >
                            <span className="text-label-md font-label">Nudge</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => run(r.id, () => api.patchReminder(r.id, { done: true, waitingOn: false }), "Marked as replied.")}
                          className="px-3 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:bg-lavender-soft transition-colors duration-state-change disabled:opacity-50"
                        >
                          <span className="text-label-md font-label">Got A Reply</span>
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </section>
        </div>

        <div className="xl:col-span-4 flex flex-col gap-6">
          {!loading && suggestions.length > 0 && (
            <section
              aria-labelledby="smart-suggestions-heading"
              className="rounded-lg bg-light-surface-container-lowest border border-lavender-border p-5 shadow-sm flex flex-col gap-3.5"
            >
              <header className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon name="auto_awesome" size={20} className="text-light-primary" />
                  <h2 id="smart-suggestions-heading" className="text-title-md font-title text-light-on-surface">
                    Smart Follow-up Suggestions
                  </h2>
                </div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-lavender-soft border border-lavender-border text-light-primary shrink-0 whitespace-nowrap">
                  <span className="text-label-sm font-label whitespace-nowrap">{suggestions.length} new</span>
                </span>
              </header>
              {suggestions.map((s) => {
                const c = contacts.find((x) => x.id === s.contactId)
                return (
                  <article key={s.id} className="rounded bg-lavender-soft/50 border border-lavender-border p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-title-sm font-title text-light-on-surface">Check in with {s.contactName}</span>
                      {c?.company && <span className="font-mono text-mono-sm text-light-primary text-right">{c.company}</span>}
                    </div>
                    <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                      <span className="font-medium text-light-primary">Why:</span> {noDash(s.reason)}
                    </p>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => dismiss(s)}
                        className="px-2.5 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors duration-state-change"
                      >
                        <span className="text-label-sm font-label">Dismiss</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => approve(s)}
                        className="px-3 py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-50"
                      >
                        <span className="text-label-sm font-label">Approve &amp; Schedule</span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </section>
          )}
          <PromisesPanel
            promises={promises}
            busy={promisesBusy}
            error={promisesError}
            onRefresh={refreshPromises}
            onToggle={togglePromise}
            openContact={openContact}
          />
          <section
            id="add-reminder-section"
            aria-labelledby="add-reminder-heading"
            className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="add-reminder-heading" className="text-title-md font-title text-light-on-surface">
                Quick Add Reminder
              </h2>
              <Icon name="add_alert" size={19} className="text-light-primary" />
            </div>
            <form onSubmit={quickAdd} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-label-sm font-label text-light-on-surface">Contact</span>
                <select
                  ref={quickContactRef}
                  className={SELECT_CLASS}
                  value={quick.contactName}
                  onChange={(e) => setQuick((q) => ({ ...q, contactName: e.target.value }))}
                >
                  <option value="">Choose a contact</option>
                  {contacts
                    .filter((c) => c?.name)
                    .map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-sm font-label text-light-on-surface">Reminder</span>
                <input
                  type="text"
                  className={INPUT_CLASS}
                  placeholder="e.g., Send the article we discussed"
                  value={quick.reason}
                  onChange={(e) => setQuick((q) => ({ ...q, reason: e.target.value }))}
                />
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-label-sm font-label text-light-on-surface">Due</span>
                <DatePicker
                  compact
                  ariaLabel="Due date"
                  value={quick.dueDate}
                  min={formatDayIso(new Date())}
                  onChange={(v) => setQuick((q) => ({ ...q, dueDate: v }))}
                />
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-label-sm font-label text-light-on-surface">Priority</span>
                <select
                  className={SELECT_CLASS}
                  value={quick.priority}
                  onChange={(e) => setQuick((q) => ({ ...q, priority: e.target.value }))}
                >
                  <option value="">None</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
              <button
                type="submit"
                disabled={quickBusy}
                className="mt-1 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary text-light-on-primary font-label hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-60"
              >
                <span className="text-label-lg font-label">{quickBusy ? "Scheduling..." : "Schedule Follow-up"}</span>
              </button>
              {quickMsg && (
                <p role="status" className="text-body-sm font-body text-success">
                  {quickMsg}
                </p>
              )}
            </form>
          </section>
        </div>
      </div>
    </>
  )
}

function PromiseRow({ p, onToggle, openContact }) {
  const when = p.createdAt ? new Date(p.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""
  return (
    <div className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-3.5 flex items-start gap-3">
      <button
        type="button"
        role="checkbox"
        aria-checked={Boolean(p.done)}
        aria-label={p.text}
        onClick={() => onToggle(p)}
        className={cx(
          "mt-0.5 w-[18px] h-[18px] shrink-0 rounded-full border flex items-center justify-center transition-colors duration-state-change",
          p.done ? "bg-light-primary border-light-primary text-light-on-primary" : "border-light-outline hover:bg-lavender-soft"
        )}
      >
        {p.done && <Icon name="check" size={13} />}
      </button>
      <div className="flex flex-col gap-0.5 min-w-0">
        <span className={cx("text-body-sm font-body text-pretty", p.done ? "line-through text-light-on-surface-variant" : "text-light-on-surface")}>
          {noDash(p.text)}
        </span>
        <span className="text-label-sm font-label text-light-on-surface-variant">
          {p.direction === "made" ? "To " : "From "}
          {p.contactId != null && openContact ? (
            <button type="button" className="hover:text-light-primary hover:underline" onClick={() => openContact(p.contactId)}>
              {p.contactName || "Contact"}
            </button>
          ) : (
            p.contactName || "Contact"
          )}
          {when && ` \u2022 ${when}`}
          {p.dueHint && ` \u2022 ${noDash(p.dueHint)}`}
        </span>
      </div>
    </div>
  )
}

function PromisesPanel({ promises, busy, error, onRefresh, onToggle, openContact }) {
  const sorted = [...promises].sort((a, b) => Number(a.done) - Number(b.done))
  const made = sorted.filter((p) => p.direction === "made")
  const received = sorted.filter((p) => p.direction === "received")
  const group = (label, list, empty) => (
    <div className="flex flex-col gap-2.5">
      <span className="text-label-sm font-label text-light-primary">{label}</span>
      {list.length ? (
        list.map((p) => <PromiseRow key={p.id} p={p} onToggle={onToggle} openContact={openContact} />)
      ) : (
        <span className="text-body-sm font-body text-light-on-surface-variant">{empty}</span>
      )}
    </div>
  )
  return (
    <section aria-labelledby="promises-heading" className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-5 flex flex-col gap-4">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="handshake" size={20} className="text-light-primary" />
          <h2 id="promises-heading" className="font-headline text-headline-sm text-light-on-surface">
            Promises Made &amp; Received
          </h2>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={busy}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-light-primary hover:bg-lavender-soft transition-colors duration-state-change disabled:opacity-60 shrink-0"
        >
          <Icon name={busy ? "progress_activity" : "refresh"} size={16} className={busy ? "animate-spin" : ""} />
          <span className="text-label-sm font-label">{busy ? "Reading Notes..." : "Refresh"}</span>
        </button>
      </header>
      {error && <p className="text-body-sm font-body text-light-error">{error}</p>}
      {promises.length === 0 ? (
        <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
          No promises yet. Refresh to find commitments in your conversation notes, like a resume you said you would send or an intro someone offered.
        </p>
      ) : (
        <>
          {group("Promises you made", made, "Nothing you owe right now.")}
          <div className="pt-2 border-t border-lavender-border">
            {group("Promises received", received, "No offers recorded yet.")}
          </div>
        </>
      )}
    </section>
  )
}
