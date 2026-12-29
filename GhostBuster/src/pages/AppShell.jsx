/**
 * App shell from the design: fixed 240px left navigation rail (drawer on small screens) with the
 * profile and settings at the bottom, and a sticky top utility bar with search, notifications, and
 * "Quick add contact".
 */
import React, { useEffect, useState } from "react"
import { Icon, IconButton, Button, CountBadge, Avatar, cx } from "./ui"
import { PROFILE_UPDATED_EVENT } from "../profile"
import GhostBusterLogo from "../components/GhostBusterLogo"

export const NAV_ITEMS = [
  { id: "dashboard", label: "Home", icon: "home" },
  { id: "contacts", label: "My Network", icon: "group", countKey: "contacts" },
  { id: "conversations", label: "Conversations", icon: "forum" },
  { id: "assistant", label: "AI Assistant", icon: "auto_awesome" },
  { id: "radar", label: "Opportunity Radar", icon: "radar", countKey: "radar", badge: true },
  { id: "reminders", label: "Follow-ups", icon: "schedule", countKey: "followUps", warn: true },
  { id: "feedback", label: "Feedback", icon: "rate_review" },
]

// Sub-pages that belong to a nav item (so it stays highlighted).
const NAV_PARENT = { contact: "contacts", addContact: "contacts" }

export default function AppShell({
  page,
  setPage,
  user,
  counts = {},
  hasUnread = false,
  onQuickAdd,
  onSearch,
  canGoBack = false,
  onBack,
  children,
}) {
  const [navOpen, setNavOpen] = useState(false)
  const [query, setQuery] = useState("")
  const activeId = NAV_PARENT[page] || page
  // Name and current role for the corner card: sent when the app loads the profile and when Settings saves it.
  const [profile, setProfile] = useState(null)
  useEffect(() => {
    const onProfile = (e) => setProfile(e.detail)
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfile)
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onProfile)
  }, [])

  useEffect(() => {
    setNavOpen(false)
  }, [page])

  // ⌘K / Ctrl+K focuses search, as the shortcut hint shows.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        document.getElementById("global-search")?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const go = (id) => {
    setPage(id)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="min-h-screen flex bg-light-surface text-light-on-surface font-body antialiased selection:bg-lavender-soft selection:text-light-primary">
      {/* Mobile navigation backdrop */}
      {navOpen && (
        <div className="fixed inset-0 bg-light-scrim/30 z-30 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden="true" />
      )}

      {/* Left navigation rail */}
      <aside
        aria-label="Primary navigation"
        className={cx(
          "fixed inset-y-0 left-0 z-40 w-60 shrink-0 bg-light-surface-container-lowest border-r border-light-outline-variant flex flex-col justify-between transition-transform duration-surface-enter ease-surface-enter lg:translate-x-0",
          navOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex flex-col gap-6 p-5">
          {/* Brand */}
          <div className="flex items-center justify-between gap-3 px-2 pt-1">
            <button
              type="button"
              onClick={() => go("dashboard")}
              aria-label="GhostBuster home"
              className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded"
            >
              <span className="w-8 h-8 rounded bg-lavender-soft border border-lavender-border flex items-center justify-center shrink-0 overflow-hidden">
                <GhostBusterLogo size={26} />
              </span>
              <span className="font-headline text-headline-sm text-light-on-surface">GhostBuster</span>
            </button>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setNavOpen(false)}
              className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-variant hover:bg-lavender-soft"
            >
              <Icon name="close" size={20} />
            </button>
          </div>

          {/* Primary links */}
          <nav className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = activeId === item.id
              const count = item.countKey ? counts[item.countKey] : null
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => go(item.id)}
                  className={cx(
                    "flex items-center justify-between gap-3 px-3 py-2.5 rounded text-left transition-colors duration-state-change ease-state-change",
                    active
                      ? "bg-lavender-soft border border-lavender-border text-light-primary"
                      : "border border-transparent text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon name={item.icon} size={19} fill={active} />
                    <span className="font-label text-label-lg">{item.label}</span>
                  </span>
                  {count != null && count > 0 && (
                    item.badge ? (
                      <CountBadge>{count}</CountBadge>
                    ) : item.warn ? (
                      <span className="font-label text-label-sm text-warning tabular-nums">{count}</span>
                    ) : (
                      <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">{count}</span>
                    )
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Profile & settings */}
        <div className="p-4 border-t border-light-outline-variant flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => go("settings")}
            className="flex items-center gap-3 min-w-0 text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <Avatar name={profile?.name || user?.name || "You"} />
            <span className="flex flex-col min-w-0">
              <span className="font-title text-title-sm text-light-on-surface truncate">{profile?.name || user?.name || "Your Account"}</span>
              <span className="font-label text-label-sm text-light-on-surface-variant truncate">{profile?.currentRole || user?.email || ""}</span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Settings"
            onClick={() => go("settings")}
            className={cx(
              "inline-flex items-center justify-center w-8 h-8 rounded transition-colors duration-state-change",
              page === "settings"
                ? "bg-lavender-soft text-light-primary"
                : "text-light-on-surface-variant hover:bg-lavender-soft hover:text-light-primary"
            )}
          >
            <Icon name="settings" size={18} />
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Sticky top utility bar */}
        <header className="h-16 bg-light-surface-container-lowest border-b border-light-outline-variant px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setNavOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant text-light-on-surface-variant hover:bg-lavender-soft"
            >
              <Icon name="menu" size={20} />
            </button>
            {canGoBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to previous page"
                title="Back"
                className="inline-flex items-center justify-center w-9 h-9 shrink-0 rounded border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-lavender-soft hover:text-light-primary hover:border-lavender-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
              >
                <Icon name="arrow_back" size={20} />
              </button>
            )}
            <form
              role="search"
              className="relative flex items-center w-full max-w-md"
              onSubmit={(e) => {
                e.preventDefault()
                onSearch?.(query.trim())
              }}
            >
              <Icon name="search" size={18} className="text-light-on-surface-variant absolute left-3 pointer-events-none" />
              <input
                id="global-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search contacts, notes, or reminders..."
                aria-label="Search"
                className="w-full rounded bg-light-surface-container-low border border-light-outline-variant pl-9 pr-14 py-2 text-body-sm font-body text-light-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:ring-2 focus:ring-light-primary focus:border-light-primary"
              />
              <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-light-surface-container-lowest border border-light-outline-variant font-mono text-mono-sm text-light-on-surface-variant absolute right-2 pointer-events-none">
                ⌘K
              </span>
            </form>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <IconButton icon="notifications" label="Follow-ups" dot={hasUnread} onClick={() => go("reminders")} />
            <Button icon="person_add" onClick={onQuickAdd} className="!py-2">
              <span className="hidden sm:inline">Quick Add Contact</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-8">{children}</main>
      </div>
    </div>
  )
}
