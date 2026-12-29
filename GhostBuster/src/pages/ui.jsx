/**
 * Shared building blocks for the redesigned pages. Class strings are copied from the Stitch design
 * export (data-component-id markers) so every page matches the mockups exactly.
 */
import React from "react"

export const cx = (...parts) => parts.filter(Boolean).join(" ")

/** Material Symbols Outlined icon. fill renders the filled variant (used for the active nav item). */
export function Icon({ name, size = 18, fill = false, className = "" }) {
  return (
    <span
      className={cx("material-symbols-outlined", fill && "icon-fill", className)}
      style={{ fontSize: size }}
      aria-hidden="true"
    >
      {name}
    </span>
  )
}

const BTN_BASE =
  "inline-flex items-center justify-center gap-2 rounded font-label transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"

const BTN_VARIANTS = {
  primary: "px-4 py-2.5 bg-light-primary text-light-on-primary hover:bg-light-on-primary-container",
  secondary:
    "px-4 py-2.5 bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant hover:bg-lavender-soft hover:border-lavender-border",
  soft: "px-4 py-2.5 bg-lavender-soft text-light-primary border border-lavender-border hover:bg-light-primary-container",
  tertiary: "px-3 py-1.5 text-light-primary hover:bg-lavender-soft",
  danger:
    "px-4 py-2.5 bg-light-surface-container-lowest text-light-error border border-light-outline-variant hover:bg-light-error-container",
}

/** Button. variant: primary | secondary | soft | tertiary | danger. size "sm" for compact rows. */
export function Button({ variant = "primary", size, icon, iconClassName, className = "", children, ...rest }) {
  const sm = size === "sm"
  return (
    <button
      type="button"
      className={cx(
        BTN_BASE,
        BTN_VARIANTS[variant],
        sm && "!px-3 !py-1.5",
        className
      )}
      {...rest}
    >
      {icon && <Icon name={icon} size={sm ? 16 : 18} className={iconClassName} />}
      {children != null && <span className={sm ? "text-label-md font-label" : "text-label-lg font-label"}>{children}</span>}
    </button>
  )
}

/** Square icon button (button-icon), optionally with a dot badge. */
export function IconButton({ icon, label, dot = false, className = "", ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "relative inline-flex items-center justify-center w-9 h-9 rounded bg-light-surface-container-lowest text-light-on-surface-variant border border-light-outline-variant transition-colors duration-state-change ease-state-change hover:bg-lavender-soft hover:text-light-primary hover:border-lavender-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary",
        className
      )}
      {...rest}
    >
      <Icon name={icon} size={20} />
      {dot && <span className="absolute top-2 right-2 inline-block w-2 h-2 rounded-full bg-light-primary" />}
    </button>
  )
}

/** Card (card-elevated). */
export function Card({ as: Tag = "section", className = "", children, ...rest }) {
  return (
    <Tag
      className={cx("rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-sm", className)}
      {...rest}
    >
      {children}
    </Tag>
  )
}

/** Lavender "intelligence" panel used for AI sections. */
export function LavenderPanel({ as: Tag = "section", className = "", children, ...rest }) {
  return (
    <Tag className={cx("rounded-lg bg-lavender-soft/60 border border-lavender-border", className)} {...rest}>
      {children}
    </Tag>
  )
}

const BADGE_TONES = {
  lavender: "bg-lavender-soft border border-lavender-border text-light-on-secondary-container",
  success: "bg-success-container text-success",
  warning: "bg-warning-container text-warning",
  error: "bg-light-error-container text-light-error",
  neutral: "bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant",
}

/** Pill badge. tone: lavender | success | warning | error | neutral */
export function Badge({ tone = "lavender", className = "", children }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full tabular-nums text-label-sm font-label whitespace-nowrap",
        BADGE_TONES[tone],
        className
      )}
    >
      {children}
    </span>
  )
}

/** Numeric count badge (badge-numeric), used in the sidebar. */
export function CountBadge({ children, className = "" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container tabular-nums text-label-sm font-label",
        className
      )}
    >
      {children}
    </span>
  )
}

export function initials(name) {
  const parts = String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
}

/** Initials avatar (avatar-initials). */
export function Avatar({ name, size = 36, className = "" }) {
  return (
    <div
      role="img"
      aria-label={name}
      className={cx(
        "rounded-full bg-lavender-soft border border-lavender-border text-light-on-secondary-container flex items-center justify-center shrink-0",
        className
      )}
      style={{ width: size, height: size }}
    >
      <span className={size >= 56 ? "text-title-lg font-title" : "text-label-md font-label"}>{initials(name)}</span>
    </div>
  )
}

/** Labeled form field (input-field-text). */
export function Field({ label, htmlFor, children, className = "" }) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-label-md font-label text-light-on-surface">
          {label}
        </label>
      )}
      {children}
    </div>
  )
}

export const INPUT_CLASS =
  "w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-3 py-2.5 text-body-md font-body text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:ring-2 focus:ring-light-primary focus:border-light-primary transition-colors duration-state-change"

export const SELECT_CLASS = INPUT_CLASS + " pr-9"

/** Filter chip (All / Due today / Overdue …). */
export function Chip({ active, children, className = "", ...rest }) {
  return (
    <button
      type="button"
      aria-pressed={Boolean(active)}
      className={cx(
        "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-label-lg font-label transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary",
        active
          ? "bg-lavender-soft border-lavender-border text-light-primary"
          : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-lavender-soft hover:border-lavender-border",
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/** Page header: optional mono kicker, display title, subtitle, and actions on the right. */
export function PageHeader({ kicker, kickerIcon, title, subtitle, actions }) {
  return (
    <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5 max-w-prose">
        {kicker && (
          <span className="inline-flex items-center gap-2 font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
            {kickerIcon && <Icon name={kickerIcon} size={18} className="text-light-primary" />}
            {kicker}
          </span>
        )}
        <h1 className="font-headline text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">{title}</h1>
        {subtitle && <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3 shrink-0">{actions}</div>}
    </section>
  )
}

/** Section heading inside a page (headline-md with optional icon and right-side meta). */
export function SectionTitle({ icon, children, meta, className = "" }) {
  return (
    <div className={cx("flex items-center justify-between gap-3", className)}>
      <h2 className="flex items-center gap-2 font-headline text-headline-md text-light-on-surface">
        {icon && <Icon name={icon} size={22} className="text-light-primary" />}
        {children}
      </h2>
      {meta && <div className="text-label-md font-label text-light-on-surface-variant">{meta}</div>}
    </div>
  )
}

export function EmptyNote({ icon = "info", children }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-dashed border-light-outline-variant bg-light-surface-container-low px-4 py-5 text-body-md font-body text-light-on-surface-variant">
      <Icon name={icon} size={20} className="text-light-primary" />
      <span>{children}</span>
    </div>
  )
}

// —— Dates & relationship health (shared rules) ——

const DAY = 86400000

export function parseDay(value) {
  if (!value) return null
  const s = String(value)
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`).getTime() : Date.parse(s)
  return Number.isNaN(t) ? null : t
}

export function daysSince(value) {
  const t = parseDay(value)
  if (t == null) return null
  return Math.max(0, Math.floor((Date.now() - t) / DAY))
}

/** "Dec 15, 2026" */
export function formatDate(value) {
  const t = parseDay(value)
  if (t == null) return ""
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

/** "Tuesday, Dec 15" */
export function formatToday(d = new Date()) {
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })
}

/**
 * Relationship health from the last touchpoint, same thresholds as Tracker:
 * healthy within 21 days, needs a check-in at 22–45 days, cooling after 45 (or never contacted).
 */
export function healthOf(contact) {
  const d = daysSince(contact?.lastContacted)
  if (d == null) return { key: "cooling", label: "No Conversation Yet", tone: "error", days: null }
  if (d <= 21) return { key: "healthy", label: "Healthy", tone: "success", days: d }
  if (d <= 45) return { key: "check", label: "Needs Check-in", tone: "warning", days: d }
  return { key: "cooling", label: "Cooling", tone: "error", days: d }
}

export function greeting(d = new Date()) {
  const h = d.getHours()
  if (h < 12) return "Good morning"
  if (h < 18) return "Good afternoon"
  return "Good evening"
}
