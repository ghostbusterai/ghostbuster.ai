/**
 * Per-contact touchpoint tracking visuals (successor to the old Tracker page):
 *  - TouchpointTracker: full card for the contact profile (12-week rhythm chart,
 *    warmth and days since last touch, next check-in due).
 *  - TouchpointSparkline: compact 12-week bars for contact cards in My Network.
 * Built from outreach logs ({contactId, contactedAt, channel, note}) and contact.lastContacted.
 */
import React, { useMemo } from "react"
import { Icon, Badge, cx, healthOf, parseDay, formatDate } from "./ui"

const WEEKS = 12
const DAY = 86400000
const TARGET_DAYS = 21 // same "healthy" window as relationship health

const TONE_BAR = {
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-light-error",
}

function startOfDay(t) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Bucket this contact's logs into the last 12 weeks (oldest first) and count recent touchpoints. */
export function useTouchpointStats(contact, logs) {
  return useMemo(() => {
    const mine = (logs || []).filter((l) => contact && String(l.contactId) === String(contact.id))
    const times = mine.map((l) => parseDay(l.contactedAt)).filter((t) => t != null)
    const today = startOfDay(Date.now())
    const weekEnd = today + DAY // exclusive end of the current week window
    const weeks = Array.from({ length: WEEKS }, (_, i) => {
      const end = weekEnd - (WEEKS - 1 - i) * 7 * DAY
      const start = end - 7 * DAY
      const inWeek = mine.filter((l) => {
        const t = parseDay(l.contactedAt)
        return t != null && t >= start && t < end
      })
      return { start, end: end - DAY, count: inWeek.length, channels: inWeek.map((l) => l.channel).filter(Boolean) }
    })
    const within = (days) => times.filter((t) => t >= today - (days - 1) * DAY).length
    const health = healthOf(contact)
    const lastT = parseDay(contact?.lastContacted) ?? (times.length ? Math.max(...times) : null)
    const nextDue = lastT != null ? lastT + TARGET_DAYS * DAY : null
    return {
      weeks,
      max: Math.max(1, ...weeks.map((w) => w.count)),
      d7: within(7),
      d30: within(30),
      d90: within(90),
      total: mine.length,
      health,
      nextDue,
      overdueBy: nextDue != null && nextDue < today ? Math.round((today - nextDue) / DAY) : 0,
    }
  }, [contact, logs])
}

const fmt = (t) => formatDate(new Date(t).toISOString())

function weekTitle(w) {
  const range = `${fmt(w.start)} to ${fmt(w.end)}`
  if (!w.count) return `${range}: no conversations`
  const ch = w.channels.length ? ` (${[...new Set(w.channels)].join(", ")})` : ""
  return `${range}: ${w.count} ${w.count === 1 ? "conversation" : "conversations"}${ch}`
}

/** Compact 12-week bars for contact cards. */
export function TouchpointSparkline({ contact, logs, className = "" }) {
  const s = useTouchpointStats(contact, logs)
  const bar = TONE_BAR[s.health.tone] || "bg-light-primary"
  return (
    <div className={cx("flex items-end gap-[3px] h-6", className)} aria-label={`${s.d90} conversations in the last 90 days`} role="img">
      {s.weeks.map((w, i) => (
        <span
          key={i}
          title={weekTitle(w)}
          className={cx("w-[5px] rounded-sm", w.count ? bar : "bg-light-surface-container-high")}
          style={{ height: w.count ? `${30 + (70 * w.count) / s.max}%` : "18%" }}
        />
      ))}
    </div>
  )
}

/** Full tracker card for the contact profile. */
export function TouchpointTracker({ contact, logs, onLog }) {
  const s = useTouchpointStats(contact, logs)
  const bar = TONE_BAR[s.health.tone] || "bg-light-primary"
  const since = s.health.days == null ? "No Conversation Yet" : s.health.days === 0 ? "Touched Today" : `${s.health.days}d Since Last Touch`
  return (
    <section
      aria-labelledby="contact-tracker-heading"
      className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
            <Icon name="monitoring" size={16} />
          </span>
          <h2 id="contact-tracker-heading" className="text-title-md font-title text-light-on-surface whitespace-nowrap">
            Conversation Tracker
          </h2>
        </div>
        <Badge tone={s.health.tone}>{s.health.label}</Badge>
      </header>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-label-md font-label text-light-on-surface">12-week rhythm</span>
          <span className="font-mono text-mono-sm text-light-on-surface-variant">{s.total} total</span>
        </div>
        <div className="flex items-end gap-1.5 h-20 rounded bg-light-surface-container-low border border-light-outline-variant px-3 pt-3 pb-2" role="img" aria-label={`Conversations per week for the last 12 weeks, ${s.d90} in the last 90 days`}>
          {s.weeks.map((w, i) => (
            <span key={i} className="flex-1 flex flex-col justify-end h-full" title={weekTitle(w)}>
              <span
                className={cx("w-full rounded-sm transition-colors duration-state-change", w.count ? bar : "bg-light-surface-container-high")}
                style={{ height: w.count ? `${25 + (75 * w.count) / s.max}%` : "8%" }}
              />
            </span>
          ))}
        </div>
        <div className="flex justify-between font-mono text-mono-sm text-light-on-surface-variant">
          <span>12 wk ago</span>
          <span>This week</span>
        </div>
      </div>

      <div className="flex flex-col gap-1 pt-3 border-t border-light-outline-variant">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body-sm font-body text-light-on-surface-variant">{since}</span>
          {s.nextDue != null && (
            <span className={cx("font-mono text-mono-sm", s.overdueBy ? "text-light-error" : "text-light-on-surface-variant")}>
              {s.overdueBy ? `Check-in ${s.overdueBy}d overdue` : `Next check-in by ${fmt(s.nextDue)}`}
            </span>
          )}
        </div>
        {onLog && (
          <button type="button" onClick={onLog} className="self-start inline-flex items-center gap-1 text-label-md font-label text-light-primary hover:underline">
            <Icon name="add" size={16} />
            Log A Conversation
          </button>
        )}
      </div>
    </section>
  )
}
