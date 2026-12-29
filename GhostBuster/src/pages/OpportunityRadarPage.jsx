import React, { useCallback, useEffect, useMemo, useState } from "react"
import { api } from "../api"
import { Avatar, Icon, cx } from "./ui"

// —— Shared radar helpers (also used by HomePage and AssistantPage) ——

export const RADAR_TYPES = [
  { key: "career", label: "Career Opportunities", icon: "work_outline", meta: "Roles and teams via warm paths", approve: "Approve & Request Intro" },
  { key: "mentor", label: "Potential Mentors", icon: "school", meta: "Experienced people aligned with your goals", approve: "Approve & Reach Out" },
  { key: "collaboration", label: "Collaborations", icon: "groups", meta: "People to build or study with", approve: "Approve & Reach Out" },
  { key: "introduction", label: "Introductions", icon: "handshake", meta: "Contacts who should meet each other", approve: "Approve & Draft Intro" },
  { key: "shared_interest", label: "Shared Interests", icon: "interests", meta: "Common ground worth a note", approve: "Approve & Say Hello" },
  { key: "reconnect", label: "Reconnect", icon: "history", meta: "Relationships worth a check-in now", approve: "Approve & Draft Check-in" },
]
const TYPE_BY_KEY = Object.fromEntries(RADAR_TYPES.map((t) => [t.key, t]))

export const isActiveSignal = (s) => s && !s.dismissed && !s.approved

export function radarTagClass(tag) {
  return /high|strong/i.test(String(tag || ""))
    ? "bg-success-container text-success"
    : "bg-lavender-soft border border-lavender-border text-light-on-secondary-container"
}

export function radarErrorMessage(e) {
  const status = e?.status
  if (status === 503) return "AI is not available right now, so signals cannot be refreshed. Try again later."
  if (status === 402) return "The AI account is out of credits, so signals cannot be refreshed right now."
  if (status === 429) return e?.message || "Too many refreshes. Wait a few minutes and try again."
  return e?.message || "Something went wrong. Try again."
}

/** Loads radar signals and exposes approve/dismiss. */
export function useRadarSignals({ openCompose, onDataChanged } = {}) {
  const [data, setData] = useState({ signals: [], refreshedAt: null, logsUsed: null })
  const [loaded, setLoaded] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    api
      .getRadar()
      .then((d) => !cancelled && setData({ signals: d?.signals || [], refreshedAt: d?.refreshedAt || null, logsUsed: d?.logsUsed ?? null }))
      .catch(() => {})
      .finally(() => !cancelled && setLoaded(true))
    return () => {
      cancelled = true
    }
  }, [])

  const act = useCallback(
    async (signal, action) => {
      setBusyId(signal.id)
      setError(null)
      try {
        const r = await api.updateRadarSignal(signal.id, action === "approve" ? { approved: true } : { dismissed: true })
        const updated = r?.signal || { ...signal, [action === "approve" ? "approved" : "dismissed"]: true }
        setData((d) => ({ ...d, signals: d.signals.map((s) => (s.id === signal.id ? { ...s, ...updated } : s)) }))
        onDataChanged?.()
        if (action === "approve" && signal.contactIds?.length) openCompose?.({ contactId: signal.contactIds[0] })
      } catch (e) {
        setError(radarErrorMessage(e))
      } finally {
        setBusyId(null)
      }
    },
    [openCompose, onDataChanged]
  )

  return { data, setData, loaded, busyId, error, setError, act }
}

function useContactsById() {
  const [byId, setById] = useState(new Map())
  useEffect(() => {
    let cancelled = false
    api
      .getContacts()
      .then((r) => !cancelled && setById(new Map((r?.contacts || []).map((c) => [Number(c.id), c]))))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return byId
}

export function signalNames(signal, byId) {
  return (signal.contactIds || []).map((id) => byId.get(Number(id))?.name).filter(Boolean)
}

/** Home's compact Opportunity Radar card (top 3 active signals). */
export function RadarHomeCard({ signals, busyId, onAct, setPage }) {
  const byId = useContactsById()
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
          <span className="text-label-md font-label">Explore All</span>
        </button>
      </div>
      <div className="flex flex-col gap-3">
        {signals.slice(0, 3).map((s) => {
          const names = signalNames(s, byId)
          return (
            <article
              key={s.id}
              className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3"
            >
              <header className="flex items-start justify-between gap-2">
                <h3 className="text-title-sm font-title text-light-on-surface">{s.title}</h3>
                {s.tag && (
                  <span className={cx("inline-flex items-center px-2 py-0.5 rounded-full shrink-0", radarTagClass(s.tag))}>
                    <span className="text-label-sm font-label">{s.tag}</span>
                  </span>
                )}
              </header>
              <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                <span className="font-medium text-light-primary">Why:</span> {s.why}
              </p>
              <footer className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant">
                <span className="text-label-sm font-label text-light-on-surface-variant truncate">
                  {names.length ? `Via ${names.join(" and ")}` : s.subtitle}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => onAct(s, "dismiss")}
                    className="px-2 py-1 rounded text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors duration-state-change"
                  >
                    <span className="text-label-sm font-label">Dismiss</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === s.id}
                    onClick={() => onAct(s, "approve")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change whitespace-nowrap shrink-0"
                  >
                    <span className="text-label-sm font-label">Approve</span>
                  </button>
                </div>
              </footer>
            </article>
          )
        })}
      </div>
    </section>
  )
}

/** AI assistant's "Suggested introductions" card. Always shown; empty state offers a refresh. */
export function SuggestedIntroductionsCard({ setPage, openCompose, onDataChanged }) {
  const { data, setData, loaded, busyId, error, setError, act } = useRadarSignals({ openCompose, onDataChanged })
  const byId = useContactsById()
  const [finding, setFinding] = useState(false)
  const intros = data.signals.filter((s) => isActiveSignal(s) && s.type === "introduction")

  async function findIntros() {
    setFinding(true)
    setError(null)
    try {
      await api.refreshRadar()
      const d = await api.getRadar()
      setData({ signals: d?.signals || [], refreshedAt: d?.refreshedAt || null, logsUsed: d?.logsUsed ?? null })
      onDataChanged?.()
    } catch (e) {
      setError(radarErrorMessage(e))
    } finally {
      setFinding(false)
    }
  }

  const footer = (
    <>
      {error && (
        <div role="alert" className="rounded border border-light-error/40 bg-light-error-container px-3 py-2 text-body-sm font-body text-light-error">
          {error}
        </div>
      )}
      <button type="button" onClick={() => setPage?.("radar")} className="self-start text-light-primary hover:underline">
        <span className="text-label-md font-label">Open Opportunity Radar</span>
      </button>
    </>
  )

  if (!intros.length)
    return (
      <section aria-labelledby="suggest-intros-heading" className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-5 flex flex-col gap-3.5">
        <header className="flex items-center gap-2">
          <Icon name="handshake" size={19} className="text-light-primary" />
          <h2 id="suggest-intros-heading" className="text-title-md font-title text-light-on-surface">
            Suggested Introductions
          </h2>
        </header>
        <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
          {loaded
            ? "No introductions suggested yet. GhostBuster looks for contacts in your network who should meet each other, based on your notes and logged conversations."
            : "Loading introductions…"}
        </p>
        <button
          type="button"
          onClick={findIntros}
          disabled={finding || !loaded}
          className="self-start inline-flex items-center gap-2 px-3.5 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-60"
        >
          <Icon name={finding ? "progress_activity" : "auto_awesome"} size={18} className={cx(finding && "animate-spin")} />
          <span className="text-label-md font-label">{finding ? "Finding Introductions…" : "Find Introductions"}</span>
        </button>
        {footer}
      </section>
    )

  return (
    <section aria-labelledby="suggest-intros-heading" className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-5 flex flex-col gap-3.5">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="handshake" size={19} className="text-light-primary" />
          <h2 id="suggest-intros-heading" className="text-title-md font-title text-light-on-surface">
            Suggested Introductions
          </h2>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-light-surface-container-lowest border border-lavender-border text-light-primary">
          <span className="text-label-sm font-label">{intros.length} ready</span>
        </span>
      </header>
      {intros.map((s) => {
        const names = signalNames(s, byId)
        return (
          <div key={s.id} className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-title-sm font-title text-light-on-surface">{names.length >= 2 ? names.join(" ↔ ") : s.title}</span>
              {s.tag && <span className={cx("text-label-sm font-label", /high|strong/i.test(s.tag) ? "text-success" : "text-light-primary")}>{s.tag}</span>}
            </div>
            <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
              <span className="font-medium text-light-primary">Why GhostBuster suggests this:</span> {s.why}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyId === s.id}
                onClick={() => act(s, "dismiss")}
                className="px-3 py-1.5 rounded text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors duration-state-change"
              >
                <span className="text-label-md font-label">Dismiss</span>
              </button>
              <button
                type="button"
                disabled={busyId === s.id}
                onClick={() => act(s, "approve")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change"
              >
                <span className="text-label-md font-label">Approve &amp; Draft Intro</span>
              </button>
            </div>
          </div>
        )
      })}
      {footer}
    </section>
  )
}

// —— Page ——

function splitGoals(text) {
  return String(text || "")
    .split(/\n|;|•/)
    .map((g) => g.replace(/^[\s\-*\d.)]+/, "").trim())
    .filter((g) => g.length > 2)
    .slice(0, 8)
}

const STOP = new Set(["with", "from", "that", "this", "into", "and", "for", "the", "find", "want", "more", "about", "role", "roles"])
function matchesGoal(signal, goal) {
  const words = goal
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !STOP.has(w))
  if (!words.length) return true
  const hay = [signal.title, signal.subtitle, signal.why, signal.suggestion].join(" ").toLowerCase()
  return words.some((w) => hay.includes(w))
}

function SignalCard({ signal, byId, busy, onAct, openContact }) {
  const type = TYPE_BY_KEY[signal.type] || RADAR_TYPES[0]
  const people = (signal.contactIds || []).map((id) => byId.get(Number(id))).filter(Boolean)
  const lead = people[0]
  const inactive = signal.approved || signal.dismissed
  return (
    <article
      className={cx(
        "h-full rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col justify-between gap-4",
        inactive && "opacity-70"
      )}
    >
      <div className="flex flex-col gap-3.5">
        <header className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={lead?.name || signal.title} size={40} />
            <div className="flex flex-col min-w-0">
              <h3 className="text-title-md font-title text-light-on-surface">{signal.title}</h3>
              <span className="text-body-sm font-body text-light-on-surface-variant">
                {signal.subtitle}
                {people.length > 0 && (
                  <>
                    {signal.subtitle ? " · " : ""}
                    {people.map((p, i) => (
                      <React.Fragment key={p.id}>
                        {i > 0 && (signal.type === "introduction" ? " ↔ " : ", ")}
                        <button type="button" onClick={() => openContact?.(p.id)} className="text-light-primary hover:underline">
                          {p.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </>
                )}
              </span>
            </div>
          </div>
          {signal.tag && (
            <span className={cx("inline-flex items-center px-2.5 py-0.5 rounded-full shrink-0", radarTagClass(signal.tag))}>
              <span className="text-label-sm font-label">{signal.tag}</span>
            </span>
          )}
        </header>
        <div className="rounded bg-lavender-soft/60 border border-lavender-border p-3.5 flex flex-col gap-1">
          <span className="text-label-sm font-label text-light-primary">Why GhostBuster recommends this</span>
          <p className="text-body-sm font-body text-light-on-surface text-pretty">{signal.why}</p>
        </div>
      </div>
      <footer className="pt-3 border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
        <span className="text-label-sm font-label text-light-on-surface-variant">
          {signal.suggestion ? `Suggested: ${signal.suggestion}` : ""}
        </span>
        {inactive ? (
          <span className="text-label-md font-label text-light-on-surface-variant">{signal.approved ? "Approved" : "Dismissed"}</span>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onAct(signal, "dismiss")}
              className="px-3 py-1.5 rounded text-light-on-surface-variant hover:bg-light-surface-container-low transition-colors duration-state-change"
            >
              <span className="text-label-md font-label">Dismiss</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onAct(signal, "approve")}
              className="px-3.5 py-1.5 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-60"
            >
              <span className="text-label-md font-label">{type.approve}</span>
            </button>
          </div>
        )}
      </footer>
    </article>
  )
}

export default function OpportunityRadarPage({ openContact, openCompose, onDataChanged }) {
  const { data, setData, loaded, busyId, error, setError, act } = useRadarSignals({ openCompose, onDataChanged })
  const byId = useContactsById()
  const [refreshing, setRefreshing] = useState(false)
  const [category, setCategory] = useState("all")
  const [goals, setGoals] = useState([])
  const [goal, setGoal] = useState("all")

  useEffect(() => {
    let cancelled = false
    api
      .getProfile()
      .then((r) => !cancelled && setGoals(splitGoals(r?.profile?.careerGoals)))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function refresh() {
    setRefreshing(true)
    setError(null)
    try {
      const d = await api.refreshRadar()
      setData({ signals: d?.signals || [], refreshedAt: d?.refreshedAt || null, logsUsed: d?.logsUsed ?? null })
      onDataChanged?.()
    } catch (e) {
      setError(radarErrorMessage(e))
    } finally {
      setRefreshing(false)
    }
  }

  // Active signals only; approved and dismissed ones stay as history on the server.
  const active = useMemo(
    () => data.signals.filter((s) => isActiveSignal(s) && (goal === "all" || matchesGoal(s, goal))),
    [data.signals, goal]
  )
  const counts = useMemo(() => {
    const m = {}
    for (const s of active) m[s.type] = (m[s.type] || 0) + 1
    return m
  }, [active])

  // Highlight the section currently in view.
  useEffect(() => {
    if (!loaded || typeof IntersectionObserver === "undefined") return
    const els = ["all", ...RADAR_TYPES.map((t) => t.key)].map((k) => document.getElementById(`radar-section-${k}`)).filter(Boolean)
    const visible = new Map()
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : null)
        let best = null
        for (const el of els) {
          const top = visible.get(el.id)
          if (top != null && (best == null || top < best.top)) best = { id: el.id, top }
        }
        if (best) setCategory(best.id.replace("radar-section-", ""))
      },
      { rootMargin: "-72px 0px -45% 0px", threshold: 0 }
    )
    els.forEach((el) => obs.observe(el))
    return () => obs.disconnect()
  }, [loaded])

  function jumpTo(key) {
    setCategory(key)
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (key === "all") window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" })
    else document.getElementById(`radar-section-${key}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })
  }

  const kicker = data.refreshedAt
    ? data.logsUsed != null
      ? `Updated from ${data.logsUsed} recent conversation${data.logsUsed === 1 ? "" : "s"}`
      : "Updated from your recent conversations"
    : "Not refreshed yet"

  return (
    <div className="flex flex-col gap-6">
      <section id="radar-section-all" aria-labelledby="radar-page-heading" style={{ scrollMarginTop: 80 }} className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5 max-w-prose">
          <div className="flex items-center gap-2">
            <Icon name="auto_awesome" size={20} className="text-light-primary" />
            <span className="font-mono text-mono-sm text-light-primary">{kicker}</span>
          </div>
          <h1 id="radar-page-heading" className="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">
            Opportunity Radar
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
            Career openings, mentors, collaborations, and introductions surfaced from your own notes, conversations, and applications.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant font-label transition-colors duration-state-change ease-state-change hover:bg-lavender-soft hover:border-lavender-border disabled:opacity-60"
          >
            <Icon name={refreshing ? "progress_activity" : "refresh"} size={18} className={cx("text-light-primary", refreshing && "animate-spin")} />
            <span className="text-label-lg font-label">{refreshing ? "Refreshing…" : "Refresh Signals"}</span>
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-md border border-light-error/40 bg-light-error-container px-4 py-3 text-body-sm font-body text-light-error">
          {error}
        </div>
      )}

      <section
        aria-label="Jump to a category and filter by networking goal"
        className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-light-outline-variant"
      >
        <nav className="flex flex-wrap items-center gap-2" aria-label="Signal categories">
          {[{ key: "all", label: `All Signals (${active.length})` }, ...RADAR_TYPES.map((t) => ({ key: t.key, label: `${t.label} (${counts[t.key] || 0})` }))].map(
            (t) => (
              <button
                key={t.key}
                type="button"
                aria-current={category === t.key ? "true" : undefined}
                onClick={() => jumpTo(t.key)}
                className={cx(
                  "px-3.5 py-2 rounded-full border transition-colors duration-state-change",
                  category === t.key
                    ? "bg-lavender-soft border-lavender-border text-light-primary"
                    : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface-variant hover:bg-lavender-soft/60"
                )}
              >
                <span className="text-label-md font-label">{t.label}</span>
              </button>
            )
          )}
        </nav>
        {goals.length > 0 && (
          <label className="flex items-center gap-2 shrink-0">
            <span className="text-label-sm font-label text-light-on-surface-variant whitespace-nowrap">Networking Goal</span>
            <select
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-1.5 text-body-sm font-body text-light-on-surface focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none max-w-[16rem]"
            >
              <option value="all">All goals</option>
              {goals.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {loaded && active.length === 0 && (
        <section className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-6 flex flex-col items-start gap-3">
          <div className="flex items-center gap-2">
            <Icon name="radar" size={20} className="text-light-primary" />
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              {active.length ? "No Signals In This View" : "No Signals Yet"}
            </h2>
          </div>
          <p className="text-body-md font-body text-light-on-surface-variant text-pretty max-w-prose">
            {active.length
              ? "Try another category or goal."
              : "GhostBuster reads your contacts, notes, outreach logs, and applications to spot warm paths, mentors, and introductions. Signals only cite people already in your network. Add a few notes and logged conversations for better results, then refresh."}
          </p>
          {!active.length && (
            <button
              type="button"
              onClick={refresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded bg-light-primary text-light-on-primary hover:bg-light-on-primary-container transition-colors duration-state-change disabled:opacity-60"
            >
              <Icon name={refreshing ? "progress_activity" : "refresh"} size={18} className={cx(refreshing && "animate-spin")} />
              <span className="text-label-lg font-label">{refreshing ? "Refreshing…" : "Refresh Signals"}</span>
            </button>
          )}
        </section>
      )}

      {RADAR_TYPES.map((t) => {
        const items = active.filter((s) => s.type === t.key)
        return (
          <section
            key={t.key}
            id={`radar-section-${t.key}`}
            aria-labelledby={`${t.key}-heading`}
            style={{ scrollMarginTop: 80 }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex items-center gap-2">
                <Icon name={t.icon} size={20} className="text-light-primary" />
                <h2 id={`${t.key}-heading`} className="font-headline text-headline-sm text-light-on-surface">
                  {t.label}
                </h2>
              </div>
              <span className="text-label-sm font-label text-light-on-surface-variant">{t.meta}</span>
            </div>
            {items.length ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                {items.map((s) => (
                  <SignalCard key={s.id} signal={s} byId={byId} busy={busyId === s.id} onAct={act} openContact={openContact} />
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-light-outline-variant bg-light-surface-container-lowest px-4 py-5">
                <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                  {loaded
                    ? `No ${t.label.toLowerCase()} yet. Refresh signals after logging more conversations.`
                    : "Loading signals…"}
                </p>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
