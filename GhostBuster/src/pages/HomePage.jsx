import React, { useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { getReminderDueStatus, daysOverdue, daysUntilDue, sortRemindersForDisplay } from "../reminderUtils"
import { cx, Icon, Avatar, EmptyNote, INPUT_CLASS, formatToday, greeting, healthOf, parseDay } from "./ui"
import { RadarHomeCard, isActiveSignal, radarErrorMessage, useRadarSignals } from "./OpportunityRadarPage"
import { RELATIONSHIP_TYPES } from "./AddContactPage"

const DAY = 86400000
/** Follow-ups due within this many days are listed on Home alongside today's and overdue ones. */
const UPCOMING_DAYS = 7
const noDash = (s) => String(s || "").replace(/\s*—\s*/g, ". ")
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`

function KpiCard({ label, icon, value, meta, metaClass = "text-light-on-surface-variant", foot }) {
  return (
    <article className="h-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col justify-between gap-3">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-label-md font-label text-light-on-surface-variant">{label}</h2>
        <span className="w-8 h-8 rounded bg-lavender-soft text-light-primary flex items-center justify-center">
          <Icon name={icon} size={18} />
        </span>
      </header>
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-headline text-headline-lg text-light-on-surface tabular-nums">{value}</p>
        {meta && <span className={cx("text-label-sm font-label tabular-nums", metaClass)}>{meta}</span>}
      </div>
      <p className="text-body-sm font-body text-light-on-surface-variant">{foot}</p>
    </article>
  )
}

/** "Just now", "2h ago", "Yesterday", "3d ago", "Dec 12". Date-only values show day granularity. */
function relTime(value) {
  const t = parseDay(value)
  if (t == null) return ""
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
  const startOf = (x) => {
    const d = new Date(x)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }
  const days = Math.round((startOf(Date.now()) - startOf(t)) / DAY)
  if (!dateOnly && days === 0) {
    const mins = Math.max(0, Math.floor((Date.now() - t) / 60000))
    if (mins < 1) return "Just now"
    if (mins < 60) return `${mins}m ago`
    return `${Math.floor(mins / 60)}h ago`
  }
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return `${days}d ago`
  const d = new Date(t)
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  })
}

const snippet = (s, n = 140) => {
  const t = noDash(String(s || "").replace(/\s+/g, " ").trim())
  return t.length > n ? `${t.slice(0, n).trimEnd()}...` : t
}

const CHANNEL_ICON = {
  email: "mail",
  call: "call",
  "coffee chat": "coffee",
  coffee: "coffee",
  meeting: "groups",
  "linkedin message": "chat",
  linkedin: "chat",
  event: "event",
}

function ActivityRow({ icon, tone = "lavender", children, detail, when }) {
  return (
    <div className="p-4 flex items-start justify-between gap-4">
      <div className="flex items-start gap-3.5 min-w-0">
        <span
          className={cx(
            "w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5",
            tone === "success"
              ? "bg-success-container text-success"
              : "bg-lavender-soft border border-lavender-border text-light-primary"
          )}
        >
          <Icon name={icon} size={16} />
        </span>
        <div className="flex flex-col gap-1 min-w-0">
          <p className="text-body-md font-body text-light-on-surface break-words">{children}</p>
          {detail && <p className="text-body-sm font-body text-light-on-surface-variant break-words">{detail}</p>}
        </div>
      </div>
      <span className="font-mono text-mono-sm text-light-on-surface-variant shrink-0 tabular-nums">{when}</span>
    </div>
  )
}

const QA_EMPTY = { name: "", email: "", role: "", company: "", relationshipType: "", notes: "" }

function QuickAddContact({ openContact, onAdded }) {
  const [form, setForm] = useState(QA_EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [added, setAdded] = useState(null)
  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }))
    setErrors((x) => ({ ...x, [k]: undefined }))
  }

  async function submit(e) {
    e.preventDefault()
    const name = form.name.trim()
    const email = form.email.trim()
    const next = {}
    if (!name) next.name = "Enter a name."
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = "Enter a valid email address."
    setErrors(next)
    if (Object.keys(next).length) return
    setSaving(true)
    setError(null)
    setAdded(null)
    try {
      const payload = {}
      for (const [k, v] of Object.entries(form)) payload[k] = String(v).trim()
      payload.name = name
      const res = await api.createContact(payload)
      const c = res?.contact
      setAdded({ id: c?.id ?? null, name: c?.name || name })
      setForm(QA_EMPTY)
      onAdded?.(c)
    } catch (err) {
      setError(err?.message || "Could not save this contact. Try again.")
    } finally {
      setSaving(false)
    }
  }

  const errText = (k) =>
    errors[k] && (
      <span id={`qa-${k}-error`} className="text-label-sm font-label text-light-error">
        {errors[k]}
      </span>
    )

  return (
    <section
      id="quick-add-section"
      aria-labelledby="quick-add-heading"
      className="rounded-lg bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="quick-add-heading" className="font-headline text-headline-sm text-light-on-surface">
          Quick add contact
        </h2>
        <Icon name="person_add" size={20} className="text-light-primary" />
      </div>
      <p className="text-body-sm font-body text-light-on-surface-variant">
        Capture someone you just met along with one memorable detail.
      </p>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3.5">
        <label className="flex flex-col gap-1.5">
          <span className="text-label-md font-label text-light-on-surface">Full name</span>
          <input
            type="text"
            required
            value={form.name}
            onChange={set("name")}
            placeholder="e.g., Maya Lin"
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "qa-name-error" : undefined}
            className={cx(INPUT_CLASS, errors.name && "border-light-error")}
          />
          {errText("name")}
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-label-md font-label text-light-on-surface">Email</span>
          <input
            type="email"
            value={form.email}
            onChange={set("email")}
            placeholder="e.g., maya@example.com"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "qa-email-error" : undefined}
            className={cx(INPUT_CLASS, errors.email && "border-light-error")}
          />
          {errText("email")}
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-label-md font-label text-light-on-surface">Role</span>
            <input type="text" value={form.role} onChange={set("role")} placeholder="e.g., Principal PM" className={INPUT_CLASS} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-label-md font-label text-light-on-surface">Company</span>
            <input type="text" value={form.company} onChange={set("company")} placeholder="e.g., Notion" className={INPUT_CLASS} />
          </label>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-label-md font-label text-light-on-surface">Relationship type</span>
          <select value={form.relationshipType} onChange={set("relationshipType")} className={INPUT_CLASS}>
            <option value="">Select type</option>
            {RELATIONSHIP_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-label-md font-label text-light-on-surface">Conversation memory</span>
          <textarea
            rows={2}
            value={form.notes}
            onChange={set("notes")}
            placeholder="Where you met or what to remember..."
            className={cx(INPUT_CLASS, "resize-none")}
          />
        </label>
        {error && (
          <p role="alert" className="text-body-sm font-body text-light-error">
            {error}
          </p>
        )}
        <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
          {added && (
            <span role="status" className="flex items-center gap-2 min-w-0">
              <span className="text-label-sm font-label text-success truncate">Added {added.name} to your network</span>
              {added.id != null && (
                <button type="button" onClick={() => openContact?.(added.id)} className="text-light-primary hover:underline shrink-0">
                  <span className="text-label-sm font-label">Open profile</span>
                </button>
              )}
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="ml-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-primary text-light-on-primary font-label transition-colors duration-state-change ease-state-change hover:bg-light-on-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {saving && <Icon name="progress_activity" size={18} className="animate-spin" />}
            <span className="text-label-lg font-label">{saving ? "Saving..." : "Save contact"}</span>
          </button>
        </div>
      </form>
    </section>
  )
}

function RadarEmptyCard({ setPage, refreshing, onRefresh, error }) {
  return (
    <section aria-labelledby="radar-heading" className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="auto_awesome" size={20} className="text-light-primary" />
          <h2 id="radar-heading" className="font-headline text-headline-sm text-light-on-surface">
            Opportunity Radar
          </h2>
        </div>
        <button type="button" onClick={() => setPage?.("radar")} className="text-light-primary hover:underline">
          <span className="text-label-md font-label">Explore all</span>
        </button>
      </div>
      <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col items-start gap-3">
        <h3 className="text-title-sm font-title text-light-on-surface">No signals yet</h3>
        <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
          GhostBuster scans your touchpoints for warm intros, good timing and people worth reconnecting with. Refresh to look for new signals.
        </p>
        {error && (
          <p role="alert" className="text-body-sm font-body text-light-error">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-60"
        >
          <Icon name={refreshing ? "progress_activity" : "refresh"} size={16} className={refreshing ? "animate-spin" : ""} />
          <span className="text-label-md font-label">{refreshing ? "Refreshing..." : "Refresh signals"}</span>
        </button>
      </div>
    </section>
  )
}

function Skeleton({ className = "" }) {
  return (
    <div
      className={cx(
        "rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm animate-pulse",
        className
      )}
    >
      <div className="h-3 w-1/3 rounded bg-light-surface-container-low mb-4" />
      <div className="h-6 w-1/4 rounded bg-light-surface-container-low mb-3" />
      <div className="h-3 w-2/3 rounded bg-light-surface-container-low" />
    </div>
  )
}

export default function HomePage({ setPage, openContact, openCompose, user, onDataChanged }) {
  const radar = useRadarSignals({ openCompose, onDataChanged })
  const radarSignals = radar.data.signals.filter(isActiveSignal)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [contacts, setContacts] = useState([])
  const [reminders, setReminders] = useState([])
  const [logs, setLogs] = useState([])
  const [applications, setApplications] = useState([])
  const [refreshing, setRefreshing] = useState(false)
  const [profileName, setProfileName] = useState("")
  const [filter, setFilter] = useState("all")

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [c, r, l, p, a] = await Promise.allSettled([
        api.getContacts(),
        api.getReminders(),
        api.getOutreachLogs(),
        api.getProfile(),
        api.getApplications(),
      ])
      if (cancelled) return
      if (c.status === "fulfilled") setContacts(c.value?.contacts || [])
      if (r.status === "fulfilled") setReminders(r.value?.reminders || [])
      if (l.status === "fulfilled") setLogs(l.value?.logs || [])
      if (a.status === "fulfilled") setApplications(a.value?.applications || [])
      if (p.status === "fulfilled") setProfileName(p.value?.profile?.name || "")
      if (c.status === "rejected" && r.status === "rejected") setError("Could not load your data. Try refreshing.")
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const firstName = String(profileName || user?.name || "").trim().split(/\s+/)[0]

  const byName = useMemo(() => {
    const m = new Map()
    for (const c of contacts) if (c?.name) m.set(c.name.trim().toLowerCase(), c)
    return m
  }, [contacts])

  const due = useMemo(() => {
    const list = reminders.filter((r) => {
      const s = getReminderDueStatus(r)
      return !r.done && (s.overdue || s.dueToday)
    })
    return sortRemindersForDisplay(list)
  }, [reminders])
  const overdueCount = due.filter((r) => getReminderDueStatus(r).overdue).length
  const todayCount = due.length - overdueCount
  const upcoming = useMemo(
    () =>
      sortRemindersForDisplay(
        reminders.filter((r) => {
          const days = daysUntilDue(r)
          return days != null && days > 0 && days <= UPCOMING_DAYS
        })
      ),
    [reminders]
  )
  const listed = [...due, ...upcoming]

  const now = new Date()
  const contactedThisMonth = contacts.filter((c) => {
    const t = parseDay(c.lastContacted)
    if (t == null) return false
    const d = new Date(t)
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  }).length
  const neverContacted = contacts.filter((c) => !c.lastContacted).length

  const recentLogs = logs.filter((l) => {
    const t = parseDay(l.contactedAt)
    return t != null && Date.now() - t <= 7 * DAY
  })
  const channelBreakdown = useMemo(() => {
    const counts = {}
    for (const l of recentLogs) {
      const k = String(l.channel || "other").trim().toLowerCase() || "other"
      counts[k] = (counts[k] || 0) + 1
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, n]) => `${n} ${k}`)
      .join(" • ")
  }, [recentLogs])

  const health = useMemo(() => {
    const h = { healthy: 0, check: 0, cooling: 0 }
    for (const c of contacts) h[healthOf(c).key] += 1
    const total = contacts.length || 1
    const pct = (n) => Math.round((100 * n) / total)
    const score = Math.round(100 * (h.healthy / total) + 50 * (h.check / total))
    const label = score >= 70 ? "Strong" : score >= 40 ? "Steady" : "Needs attention"
    const tone =
      score >= 70 ? "bg-success-container text-success" : score >= 40 ? "bg-warning-container text-warning" : "bg-light-error-container text-light-error"
    return { ...h, pct, score, label, tone }
  }, [contacts])

  const cooling = useMemo(
    () =>
      contacts
        .map((c) => ({ c, h: healthOf(c) }))
        .filter((x) => x.h.key === "cooling")
        .sort((a, b) => (b.h.days ?? Infinity) - (a.h.days ?? Infinity))
        .slice(0, 4),
    [contacts]
  )

  const byId = useMemo(() => new Map(contacts.map((c) => [Number(c.id), c])), [contacts])

  const activity = useMemo(() => {
    const items = []
    for (const l of logs) {
      const t = parseDay(l.contactedAt)
      if (t == null) continue
      const c = byId.get(Number(l.contactId))
      const channel = String(l.channel || "").trim()
      items.push({
        key: `log-${l.id}`,
        t,
        at: l.contactedAt,
        icon: CHANNEL_ICON[channel.toLowerCase()] || "edit_note",
        tone: "lavender",
        contact: c,
        name: c?.name || l.contactName || "a contact",
        verb: channel ? `Logged ${channel.toLowerCase()} with` : "Logged a touchpoint with",
        detail: snippet(l.note),
      })
    }
    for (const c of contacts) {
      const t = parseDay(c.createdAt)
      if (t == null) continue
      items.push({
        key: `contact-${c.id}`,
        t,
        at: c.createdAt,
        icon: "person_add",
        tone: "lavender",
        contact: c,
        name: c.name,
        verb: "Added",
        suffix: " to your network",
        detail: [c.role, c.company].filter(Boolean).join(", "),
      })
    }
    for (const a of applications) {
      const done = a.status === "completed" && a.completedAt
      const at = done ? a.completedAt : a.updatedAt || a.createdAt
      const t = parseDay(at)
      if (t == null) continue
      const what = [a.role, a.company].filter(Boolean).join(" at ") || "an application"
      items.push({
        key: `app-${a.id}`,
        t,
        at,
        icon: done ? "task_alt" : "work",
        tone: done ? "success" : "lavender",
        text: done ? "Completed application for " : "Added application for ",
        name: what,
        detail: done ? "Status: completed" : "Status: to do",
      })
    }
    return items.sort((x, y) => y.t - x.t).slice(0, 6)
  }, [logs, contacts, applications, byId])

  const recommended = radarSignals.length + due.length

  async function refreshSignals() {
    setRefreshing(true)
    radar.setError(null)
    try {
      await api.refreshRadar()
      const d = await api.getRadar()
      radar.setData({ signals: d?.signals || [], refreshedAt: d?.refreshedAt || null, logsUsed: d?.logsUsed ?? null })
      onDataChanged?.()
    } catch (e) {
      radar.setError(radarErrorMessage(e))
    } finally {
      setRefreshing(false)
    }
  }

  const rows = listed.filter((r) => {
    const s = getReminderDueStatus(r)
    if (filter === "today") return s.dueToday
    if (filter === "overdue") return s.overdue
    return true
  })

  const subtitle = loading
    ? "Pulling together your network at a glance."
    : due.length === 0
      ? "You're all caught up. No follow-ups are due today."
      : `You have ${plural(todayCount, "follow-up")} due today${overdueCount ? ` and ${overdueCount} overdue` : ""}.`

  const draft = (contactId) => openCompose?.(contactId ? { contactId } : null)

  return (
    <>
      <section aria-labelledby="welcome-heading" className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-prose">
          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{formatToday()}</span>
          <h1 id="welcome-heading" className="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">
            {firstName ? `${greeting()}, ${firstName}` : greeting()}
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setPage?.("conversations")}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label transition-colors duration-state-change ease-state-change hover:bg-lavender-soft hover:border-lavender-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
          >
            <Icon name="edit_note" size={18} className="text-light-primary" />
            <span className="text-label-lg font-label">Log touchpoint</span>
          </button>
        </div>
      </section>

      {error && <EmptyNote icon="error">{error}</EmptyNote>}

      <section aria-label="Network overview" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
        {loading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[150px]" />)
        ) : (
          <>
            <KpiCard
              label="Total contacts"
              icon="group"
              value={contacts.length}
              meta={contacts.length ? `${health.pct(health.healthy)}% healthy` : null}
              metaClass="text-success"
              foot={
                contacts.length
                  ? `${health.healthy} healthy • ${neverContacted} not yet contacted`
                  : "Add your first contact to get started"
              }
            />
            <KpiCard
              label="Contacted this month"
              icon="person_check"
              value={contactedThisMonth}
              meta={now.toLocaleDateString(undefined, { month: "short" })}
              foot="Contacts with a touchpoint this month"
            />
            <KpiCard
              label="Recent interactions"
              icon="forum"
              value={recentLogs.length}
              meta="Last 7 days"
              foot={channelBreakdown || "No outreach logged this week"}
            />
            <KpiCard
              label="Recommended actions"
              icon="auto_awesome"
              value={recommended}
              meta={
                radarSignals.length > 0 ? (
                  <button type="button" onClick={() => setPage?.("radar")} className="text-light-primary hover:underline">
                    {radarSignals.length} ready to approve
                  </button>
                ) : null
              }
              metaClass="text-light-primary"
              foot={
                recommended
                  ? `${plural(radarSignals.length, "radar signal")} • ${plural(due.length, "follow-up")} due${overdueCount ? ` (${overdueCount} overdue)` : ""}`
                  : "Nothing needs your attention right now"
              }
            />
          </>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-8 flex flex-col gap-8 min-w-0">
          {loading ? (
            <Skeleton className="h-[200px]" />
          ) : (
            <section
              aria-labelledby="health-heading"
              className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded bg-success-container text-success flex items-center justify-center shrink-0">
                    <Icon name="favorite" size={18} />
                  </span>
                  <div className="flex flex-col">
                    <h2 id="health-heading" className="font-headline text-headline-sm text-light-on-surface">
                      Relationship health
                    </h2>
                    <span className="text-body-sm font-body text-light-on-surface-variant">
                      Touchpoint cadence across {plural(contacts.length, "contact")}
                    </span>
                  </div>
                </div>
                {contacts.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className={cx("inline-flex items-center gap-1.5 px-3 py-1 rounded-full tabular-nums", health.tone)}>
                      <span className="text-label-md font-label">
                        {health.score}% • {health.label}
                      </span>
                    </span>
                  </div>
                )}
              </div>
              {contacts.length === 0 ? (
                <EmptyNote icon="group_add">Add contacts to see how your relationships are trending.</EmptyNote>
              ) : (
                <div className="flex flex-col gap-2">
                  <div
                    className="h-3 w-full rounded-full overflow-hidden flex bg-light-surface-container-low"
                    role="img"
                    aria-label={`${health.pct(health.healthy)}% healthy, ${health.pct(health.check)}% needs check-in, ${health.pct(health.cooling)}% cooling`}
                  >
                    <div className="h-full bg-success" style={{ width: `${health.pct(health.healthy)}%` }} />
                    <div className="h-full bg-warning" style={{ width: `${health.pct(health.check)}%` }} />
                    <div className="h-full bg-light-error" style={{ width: `${health.pct(health.cooling)}%` }} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    {[
                      ["Healthy", "bg-success", health.healthy, "Contacted in the last 21 days"],
                      ["Needs check-in", "bg-warning", health.check, "22 to 45 days since last touch"],
                      ["Cooling", "bg-light-error", health.cooling, "Over 45 days or never contacted"],
                    ].map(([label, dot, n, note]) => (
                      <div
                        key={label}
                        className="rounded bg-light-surface-container-low/60 border border-light-outline-variant p-3 flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 min-w-0">
                            <span className={cx("w-2.5 h-2.5 rounded-full shrink-0", dot)} />
                            <span className="text-label-md font-label text-light-on-surface">{label}</span>
                          </span>
                          <span className="text-title-sm font-title text-light-on-surface tabular-nums shrink-0">
                            {n} ({health.pct(n)}%)
                          </span>
                        </div>
                        <span className="text-body-sm font-body text-light-on-surface-variant">{note}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="followups-heading" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 id="followups-heading" className="font-headline text-headline-sm text-light-on-surface">
                  Follow-ups due
                </h2>
                <span
                  role="status"
                  className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container tabular-nums"
                >
                  <span className="text-label-sm font-label">{listed.length}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5" role="group" aria-label="Filter follow-ups">
                {[
                  ["all", "All"],
                  ["today", "Due today"],
                  ["overdue", "Overdue"],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={filter === k}
                    onClick={() => setFilter(k)}
                    className={cx(
                      "px-3 py-1.5 rounded-full border transition-colors duration-state-change",
                      filter === k
                        ? "bg-lavender-soft border-lavender-border text-light-primary"
                        : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface-variant hover:bg-lavender-soft/60"
                    )}
                  >
                    <span className="text-label-md font-label">{label}</span>
                  </button>
                ))}
              </div>
            </div>
            {loading ? (
              <Skeleton className="h-[180px]" />
            ) : rows.length === 0 ? (
              <EmptyNote icon="task_alt">
                {filter === "all" ? "Nothing due right now. Nice work staying on top of things." : "Nothing in this view."}
              </EmptyNote>
            ) : (
              <div className="w-full overflow-x-auto rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm">
                <table className="w-full min-w-[540px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant bg-light-surface-container-low/60">
                      <th scope="col" className="w-[31%] py-3 px-4 text-light-on-surface-variant">
                        <span className="text-label-md font-label">Contact</span>
                      </th>
                      <th scope="col" className="w-[30%] py-3 px-4 text-light-on-surface-variant">
                        <span className="text-label-md font-label">Conversation context</span>
                      </th>
                      <th scope="col" aria-sort="ascending" className="py-3 px-4 text-light-primary">
                        <span className="text-label-md font-label">Due</span>
                      </th>
                      <th scope="col" className="py-3 px-4 text-right text-light-on-surface-variant">
                        <span className="text-label-md font-label">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant">
                    {rows.map((r) => {
                      const c = byName.get(String(r.contactName || "").trim().toLowerCase())
                      const sub = c ? [c.role, c.company].filter(Boolean).join(", ") : ""
                      const { overdue, dueToday } = getReminderDueStatus(r)
                      const daysLeft = daysUntilDue(r)
                      const context = noDash(r.customReason || r.reason)
                      return (
                        <tr key={r.id} className="hover:bg-lavender-soft/30 transition-colors duration-state-change">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <Avatar name={r.contactName} size={36} />
                              <div className="flex flex-col">
                                {c ? (
                                  <button
                                    type="button"
                                    onClick={() => openContact?.(c.id)}
                                    className="text-left text-title-sm font-title text-light-on-surface hover:text-light-primary hover:underline"
                                  >
                                    {r.contactName}
                                  </button>
                                ) : (
                                  <span className="text-title-sm font-title text-light-on-surface">{r.contactName}</span>
                                )}
                                {sub && <span className="text-body-sm font-body text-light-on-surface-variant">{sub}</span>}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="block text-body-sm font-body leading-[21px] text-light-on-surface-variant">
                              {context || "No context added"}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              role="status"
                              className={cx(
                                "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full tabular-nums",
                                overdue
                                  ? "bg-light-error-container text-light-on-error-container"
                                  : dueToday
                                    ? "bg-warning-container text-warning"
                                    : "bg-lavender-soft border border-lavender-border text-light-on-secondary-container"
                              )}
                            >
                              <span className="text-label-sm font-label">
                                {overdue ? `${daysOverdue(r)}d overdue` : dueToday ? "Due today" : `In ${plural(daysLeft, "day")}`}
                              </span>
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => draft(c?.id)}
                              className="inline-flex items-center px-3 py-1.5 rounded text-light-primary hover:bg-lavender-soft transition-colors duration-state-change"
                            >
                              <span className="text-label-md font-label">Draft check-in</span>
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="activity-heading" className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <h2 id="activity-heading" className="font-headline text-headline-sm text-light-on-surface">
                Recent activity
              </h2>
              <button
                type="button"
                onClick={() => setPage?.("conversations")}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-light-primary font-label transition-colors duration-state-change ease-state-change hover:bg-lavender-soft"
              >
                <span className="text-label-lg font-label">View all</span>
              </button>
            </div>
            {loading ? (
              <Skeleton className="h-[200px]" />
            ) : activity.length === 0 ? (
              <EmptyNote icon="history">No activity yet. Log a touchpoint or add a contact and it will show up here.</EmptyNote>
            ) : (
              <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm divide-y divide-light-outline-variant">
                {activity.map((a) => (
                  <ActivityRow key={a.key} icon={a.icon} tone={a.tone} detail={a.detail} when={relTime(a.at)}>
                    {a.text || `${a.verb} `}
                    {a.contact ? (
                      <button
                        type="button"
                        onClick={() => openContact?.(a.contact.id)}
                        className="font-semibold hover:text-light-primary hover:underline text-left"
                      >
                        {a.name}
                      </button>
                    ) : (
                      <span className="font-semibold">{a.name}</span>
                    )}
                    {a.suffix || ""}
                  </ActivityRow>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="xl:col-span-4 flex flex-col gap-8 min-w-0">
          {loading ? (
            <Skeleton className="h-[220px]" />
          ) : radarSignals.length > 0 ? (
            <div className="flex flex-col gap-2">
              <RadarHomeCard signals={radarSignals} busyId={radar.busyId} onAct={radar.act} setPage={setPage} />
              {radar.error && (
                <p role="alert" className="text-body-sm font-body text-light-error">
                  {radar.error}
                </p>
              )}
            </div>
          ) : (
            <RadarEmptyCard setPage={setPage} refreshing={refreshing} onRefresh={refreshSignals} error={radar.error} />
          )}

          <QuickAddContact
            openContact={openContact}
            onAdded={(c) => {
              if (c) setContacts((list) => [...list, c])
              onDataChanged?.()
            }}
          />

          {!loading && cooling.length > 0 && (
            <section
              aria-labelledby="attention-heading"
              className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-5 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon name="auto_awesome" size={20} className="text-light-primary" />
                  <h2 id="attention-heading" className="font-headline text-headline-sm text-light-on-surface">
                    Needs attention
                  </h2>
                </div>
                <button type="button" onClick={() => setPage?.("contacts")} className="text-light-primary hover:underline">
                  <span className="text-label-md font-label">View contacts</span>
                </button>
              </div>
              <div className="flex flex-col gap-3">
                {cooling.map(({ c, h }) => (
                  <article
                    key={c.id}
                    className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
                  >
                    <header className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openContact?.(c.id)}
                        className="text-left text-title-sm font-title text-light-on-surface hover:text-light-primary"
                      >
                        {c.name}
                      </button>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-light-error-container text-light-error shrink-0">
                        <span className="text-label-sm font-label">{h.days == null ? "No touchpoint" : `${h.days}d silent`}</span>
                      </span>
                    </header>
                    <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                      <span className="font-medium text-light-primary">Why:</span>{" "}
                      {h.days == null
                        ? "You saved this contact but haven't logged a touchpoint yet."
                        : `Last touch was ${h.days} days ago. A quick check-in keeps the relationship warm.`}
                    </p>
                    <footer className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
                      <span className="text-label-sm font-label text-light-on-surface-variant truncate">
                        {[c.role, c.company].filter(Boolean).join(", ")}
                      </span>
                      <button
                        type="button"
                        onClick={() => draft(c.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change whitespace-nowrap shrink-0"
                      >
                        <span className="text-label-sm font-label">Draft check-in</span>
                      </button>
                    </footer>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
