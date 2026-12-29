import React, { useCallback, useEffect, useState } from "react"
import { api, BASE } from "../api"
import { capitalizeName, nameInputValue } from "../nameCase"
import { useTheme } from "../ThemeContext"
import {
  LS_PROFILE,
  GETTING_STARTED_SESSION_KEY,
  normalizeProfile,
  readLocalProfile,
  saveLocalProfile,
} from "../profile"
import { COMPOSE_TONES, readPreferences, savePreferences } from "../preferences"
import AiMetricsCard from "../components/AiMetricsCard"
import { Avatar, Button, Field, INPUT_CLASS, Icon, PageHeader, SELECT_CLASS, cx } from "./ui"

const CARD = "rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-6 shadow-sm flex flex-col gap-4"
const ROW = "flex items-center justify-between gap-3 p-3 rounded bg-light-surface-container-low/60 border border-light-outline-variant"
const CHECK = "mt-1 rounded border-light-outline text-light-primary focus:ring-light-primary shrink-0"

function CardHeader({ id, title, icon }) {
  return (
    <header className="flex items-center justify-between gap-2">
      <h2 id={id} className="font-headline text-headline-sm text-light-on-surface">
        {title}
      </h2>
      {icon && <Icon name={icon} size={20} className="text-light-primary" />}
    </header>
  )
}

function ToggleRow({ title, detail, checked, onChange, disabled, className = "" }) {
  return (
    <label className={cx("flex items-start justify-between gap-4 cursor-pointer", disabled && "opacity-60 cursor-not-allowed", className)}>
      <div className="flex flex-col min-w-0">
        <span className="text-title-sm font-title text-light-on-surface">{title}</span>
        {detail && <span className="text-body-sm font-body text-light-on-surface-variant">{detail}</span>}
      </div>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className={CHECK} />
    </label>
  )
}

export default function SettingsPage({ setPage, user, onLogout, onAccountDeleted, onOpenTutorial }) {
  const { colorScheme, setColorScheme } = useTheme()
  const [profile, setProfile] = useState(() => readLocalProfile())
  const [profileLoading, setProfileLoading] = useState(true)
  const [name, setName] = useState(() => readLocalProfile().name || user?.name || "")
  const [currentRole, setCurrentRole] = useState(() => readLocalProfile().currentRole || "")
  const [careerGoals, setCareerGoals] = useState(() => readLocalProfile().careerGoals || "")
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState("")
  const [prefs, setPrefs] = useState(() => readPreferences())
  const [prefsSaved, setPrefsSaved] = useState(false)
  const [tutorialBusy, setTutorialBusy] = useState(false)
  const [google, setGoogle] = useState({ connected: false, configured: false })
  const [googleLoading, setGoogleLoading] = useState(true)
  const [googleBusy, setGoogleBusy] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)

  const applyProfile = useCallback((p) => {
    const next = normalizeProfile(p)
    setProfile(next)
    saveLocalProfile(next)
    return next
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .getProfile()
      .then(({ profile: p }) => {
        if (cancelled) return
        const next = applyProfile(p)
        setName(next.name || user?.name || "")
        setCurrentRole(next.currentRole)
        setCareerGoals(next.careerGoals)
      })
      .catch(() => {})
      .finally(() => !cancelled && setProfileLoading(false))
    api
      .getGoogleCalendarStatus()
      .then((s) => !cancelled && setGoogle(s || { connected: false, configured: false }))
      .catch(() => !cancelled && setGoogle({ connected: false, configured: false }))
      .finally(() => !cancelled && setGoogleLoading(false))
    api
      .getMe()
      .then((me) => !cancelled && setIsAdmin(Boolean(me?.isAdmin)))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [applyProfile, user?.name])

  const dirty =
    name.trim() !== (profile.name || user?.name || "").trim() ||
    currentRole.trim() !== (profile.currentRole || "").trim() ||
    careerGoals.trim() !== (profile.careerGoals || "").trim()

  async function saveProfile() {
    if (saving) return
    setSaving(true)
    setError("")
    const payload = { name: capitalizeName(name.trim()), currentRole: currentRole.trim(), careerGoals: careerGoals.trim() }
    try {
      const { profile: p } = await api.patchProfile(payload)
      const next = applyProfile(p)
      setName(next.name || user?.name || "")
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err.message || "Couldn't save your profile.")
    } finally {
      setSaving(false)
    }
  }

  function updatePrefs(partial) {
    setPrefs(savePreferences(partial))
    setPrefsSaved(true)
    setTimeout(() => setPrefsSaved(false), 1500)
  }

  async function setTutorialHidden(hidden) {
    setTutorialBusy(true)
    try {
      const { profile: p } = await api.patchProfile({ hideGettingStarted: hidden })
      applyProfile(p)
    } catch {
      applyProfile({ ...readLocalProfile(), hideGettingStarted: hidden })
    }
    if (hidden) {
      try {
        sessionStorage.setItem(GETTING_STARTED_SESSION_KEY, "1")
      } catch {
        /* ignore */
      }
    } else {
      try {
        sessionStorage.removeItem(GETTING_STARTED_SESSION_KEY)
      } catch {
        /* ignore */
      }
    }
    setTutorialBusy(false)
  }

  function connectGoogle(returnTo = "settings") {
    window.location.href = `${BASE}/api/google/auth?returnTo=${returnTo}`
  }

  async function disconnectGoogle() {
    setGoogleBusy("disconnect")
    setError("")
    try {
      await api.disconnectGoogleCalendar()
      setGoogle((g) => ({ ...g, connected: false, gmailScan: { enabled: false, importContacts: false } }))
    } catch (err) {
      setError(err.message || "Couldn't disconnect Google.")
    } finally {
      setGoogleBusy("")
    }
  }

  async function setFollowupScan(on) {
    if (on) return connectGoogle("gmailscan") // turning it on needs Gmail read access
    setGoogleBusy("scan")
    setError("")
    try {
      await api.disableGmailFollowups()
      setGoogle((g) => ({ ...g, gmailScan: { ...(g.gmailScan || {}), enabled: false } }))
    } catch (err) {
      setError(err.message || "Couldn't turn off Gmail follow-ups.")
    } finally {
      setGoogleBusy("")
    }
  }

  async function deleteAccount() {
    if (deleting) return
    setDeleting(true)
    setError("")
    try {
      await api.deleteAccount()
      try {
        localStorage.removeItem(LS_PROFILE)
        sessionStorage.removeItem(GETTING_STARTED_SESSION_KEY)
      } catch {
        /* ignore */
      }
      onAccountDeleted?.()
    } catch (err) {
      setError(err.message || "Could not delete account.")
      setDeleting(false)
    }
  }

  const displayName = name.trim() || user?.name || "Your account"
  const followupsOn = Boolean(google.gmailScan?.enabled)

  return (
    <>
      <PageHeader
        title="Settings & Preferences"
        subtitle="Manage your profile, compose defaults, appearance, connected Google tools, and your data."
        actions={
          <Button icon={saved ? "check_circle" : "check"} onClick={saveProfile} disabled={saving || profileLoading || (!dirty && !saved)}>
            {saving ? "Saving…" : saved ? "Saved" : "Save Preferences"}
          </Button>
        }
      />

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-md border border-light-error/40 bg-light-error-container px-4 py-3 text-body-sm font-body text-light-error">
          <Icon name="error" size={18} />
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-7 flex flex-col gap-6 min-w-0">
          <section aria-labelledby="profile-sec-heading" className={cx(CARD, "gap-5")}>
            <CardHeader id="profile-sec-heading" title="User Profile" icon="person" />
            <div className="flex items-center gap-4 min-w-0">
              <Avatar name={displayName} size={56} />
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-title-md font-title text-light-on-surface truncate">{displayName}</span>
                {user?.email && <span className="text-body-sm font-body text-light-on-surface-variant truncate">{user.email}</span>}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full Name" htmlFor="settings-name">
                <input
                  id="settings-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(nameInputValue(e))}
                  disabled={profileLoading}
                  className={INPUT_CLASS}
                />
              </Field>
              <Field label="Current Role" htmlFor="settings-role">
                <input
                  id="settings-role"
                  type="text"
                  value={currentRole}
                  onChange={(e) => setCurrentRole(e.target.value)}
                  disabled={profileLoading}
                  maxLength={100}
                  placeholder="e.g., Product & Strategy"
                  className={INPUT_CLASS}
                />
              </Field>
              <Field label="Email" htmlFor="settings-email" className="sm:col-span-2">
                <input
                  id="settings-email"
                  type="email"
                  value={user?.email || ""}
                  readOnly
                  className={cx(INPUT_CLASS, "bg-light-surface-container-low text-light-on-surface-variant")}
                />
              </Field>
              <Field label="Career Goals" htmlFor="settings-goals" className="sm:col-span-2">
                <textarea
                  id="settings-goals"
                  rows={3}
                  value={careerGoals}
                  onChange={(e) => setCareerGoals(e.target.value)}
                  disabled={profileLoading}
                  placeholder="For example: product roles at climate startups, summer 2027"
                  className={cx(INPUT_CLASS, "resize-y")}
                />
              </Field>
            </div>
            <p className="text-body-sm font-body text-light-on-surface-variant">
              {profileLoading ? "Loading your profile…" : dirty ? "You have unsaved changes." : "Career goals help GhostBuster tailor drafts."}
            </p>
          </section>

          <section aria-labelledby="defaults-heading" className="rounded-lg bg-lavender-soft/60 border border-lavender-border p-6 flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="auto_awesome" size={20} className="text-light-primary" />
                <h2 id="defaults-heading" className="font-headline text-headline-sm text-light-on-surface">
                  Networking Defaults
                </h2>
              </div>
              {prefsSaved && <span className="text-label-md font-label text-success">Saved</span>}
            </header>
            <div className="flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded bg-light-surface-container-lowest border border-light-outline-variant p-3.5">
                <div className="flex flex-col">
                  <label htmlFor="settings-tone" className="text-title-sm font-title text-light-on-surface">
                    Default Message Tone
                  </label>
                  <span className="text-body-sm font-body text-light-on-surface-variant">Pre-selected when you open Compose</span>
                </div>
                <select
                  id="settings-tone"
                  value={prefs.defaultComposeTone}
                  onChange={(e) => updatePrefs({ defaultComposeTone: e.target.value })}
                  className={cx(SELECT_CLASS, "sm:w-auto sm:max-w-[16rem] py-1.5 text-label-md")}
                >
                  {COMPOSE_TONES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <ToggleRow
                className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-3.5"
                title="Prefill Background From Career Goals"
                detail="Fills in “Your background” in Compose using the career goals above"
                checked={prefs.prefillBackgroundFromGoals}
                onChange={(v) => updatePrefs({ prefillBackgroundFromGoals: v })}
              />
              <ToggleRow
                className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-3.5"
                title="Add New Reminders To Google Calendar"
                detail="Default for reminders you create. You can still change it per reminder. Needs Google connected."
                checked={prefs.defaultSyncToCalendar}
                onChange={(v) => updatePrefs({ defaultSyncToCalendar: v })}
              />
            </div>
          </section>

          <section aria-labelledby="appearance-heading" className={CARD}>
            <CardHeader id="appearance-heading" title="Appearance" icon="palette" />
            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Color scheme">
              {[
                { id: "light", label: "Light", icon: "light_mode" },
                { id: "dark", label: "Dark", icon: "dark_mode" },
              ].map((o) => {
                const active = colorScheme === o.id
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setColorScheme(o.id)}
                    className={cx(
                      "flex items-center gap-3 p-3.5 rounded border text-left transition-colors duration-state-change",
                      active
                        ? "bg-lavender-soft border-lavender-border text-light-primary"
                        : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-lavender-soft/60"
                    )}
                  >
                    <Icon name={o.icon} size={20} />
                    <span className="flex flex-col">
                      <span className="text-title-sm font-title">{o.label}</span>
                      <span className="text-body-sm font-body text-light-on-surface-variant">{active ? "Active" : `Switch To ${o.label}`}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          <section aria-labelledby="tutorial-heading" className={CARD}>
            <CardHeader id="tutorial-heading" title="Tutorial" icon="school" />
            <p className="text-body-sm font-body text-light-on-surface-variant">
              A quick tour of Home, My Network, Conversations, the AI Assistant, Opportunity Radar and Follow-ups.
            </p>
            <div>
              <Button icon="play_circle" variant="secondary" onClick={() => onOpenTutorial?.()}>
                Open Tutorial
              </Button>
            </div>
            <ToggleRow
              className="rounded bg-light-surface-container-lowest border border-light-outline-variant p-3.5"
              title="Show The Tutorial When I Sign In"
              detail={profile.hideGettingStarted ? "Turned off. You can still open it here any time." : "It opens after you sign in until you choose not to show it again."}
              checked={!profile.hideGettingStarted}
              disabled={profileLoading || tutorialBusy}
              onChange={(v) => setTutorialHidden(!v)}
            />
          </section>
        </div>

        <div className="xl:col-span-5 flex flex-col gap-6 min-w-0">
          <section aria-labelledby="integrations-heading" className={CARD}>
            <CardHeader id="integrations-heading" title="Integrations" icon="extension" />
            {googleLoading ? (
              <p className="text-body-sm font-body text-light-on-surface-variant">Checking your Google connection…</p>
            ) : !google.configured ? (
              <p className="text-body-sm font-body text-light-on-surface-variant">
                Google sign-in isn't set up on this server, so Calendar sync and Gmail features are unavailable.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className={ROW}>
                  <div className="flex flex-col min-w-0">
                    <span className="text-title-sm font-title text-light-on-surface">Google Calendar</span>
                    <span className={cx("text-body-sm font-body", google.connected ? "text-success" : "text-light-on-surface-variant")}>
                      {google.connected ? "Connected · Syncs reminders" : "Not connected · Sync reminders"}
                    </span>
                  </div>
                  {google.connected ? (
                    <Button variant="secondary" size="sm" onClick={disconnectGoogle} disabled={googleBusy === "disconnect"}>
                      {googleBusy === "disconnect" ? "Disconnecting…" : "Disconnect"}
                    </Button>
                  ) : (
                    <Button variant="soft" size="sm" onClick={() => connectGoogle()}>
                      Connect
                    </Button>
                  )}
                </div>
                <div className={ROW}>
                  <div className="flex flex-col min-w-0">
                    <span className="text-title-sm font-title text-light-on-surface">Gmail</span>
                    <span className={cx("text-body-sm font-body", google.connected ? "text-success" : "text-light-on-surface-variant")}>
                      {google.connected ? "Connected · Drafts and inbox updates" : "Not connected · Save drafts from Compose"}
                    </span>
                  </div>
                  {google.connected ? (
                    <Button variant="secondary" size="sm" onClick={() => setPage("contacts")}>
                      Manage
                    </Button>
                  ) : (
                    <Button variant="soft" size="sm" onClick={() => connectGoogle()}>
                      Connect
                    </Button>
                  )}
                </div>
                <ToggleRow
                  className="pt-1"
                  title="Gmail Follow-up Reminders"
                  detail={
                    google.connected
                      ? "Checks recruiter emails a couple of times a day and adds reminders. Turning this on asks for Gmail read access."
                      : "Connect Google first. Turning this on asks for Gmail read access."
                  }
                  checked={followupsOn}
                  disabled={googleBusy === "scan"}
                  onChange={setFollowupScan}
                />
              </div>
            )}
          </section>

          <section aria-labelledby="privacy-heading" className={CARD}>
            <CardHeader id="privacy-heading" title="Data Privacy" icon="verified_user" />
            <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
              Your contacts, notes, reminders, and applications are stored for your account only. When you use AI
              features, the relevant records are sent to our AI provider to write the answer or draft. Nothing is shared
              with other users.
            </p>
            <div className="border-t border-light-outline-variant pt-4 flex flex-col gap-3">
              <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
                Deleting your account removes your Google login, contacts, notes, reminders, outreach logs, resumes,
                applications, and stored Gmail or Calendar tokens. Copies already sent to email, Calendar, or our AI
                provider are outside this app.
              </p>
              {!confirmDelete ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-body-sm font-body text-light-on-surface-variant">Remove all your data</span>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="px-3.5 py-2 rounded bg-light-error-container text-light-on-error-container hover:opacity-90 transition-opacity duration-state-change"
                  >
                    <span className="text-label-md font-label">Delete Account</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 rounded border border-light-error/40 bg-light-error-container/40 p-3.5">
                  <p className="text-body-sm font-body text-light-error">
                    This signs you out and permanently deletes your account and everything in it. This can't be undone.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="danger" size="sm" onClick={deleteAccount} disabled={deleting}>
                      {deleting ? "Deleting…" : "Permanently Delete Everything"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section aria-labelledby="account-heading" className={CARD}>
            <CardHeader id="account-heading" title="Account" icon="account_circle" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-body-sm font-body text-light-on-surface-variant min-w-0 truncate">
                Signed in as {user?.email || displayName}
              </span>
              <Button variant="secondary" size="sm" icon="logout" onClick={() => onLogout?.()}>
                Sign Out
              </Button>
            </div>
          </section>
        </div>
      </div>

      {isAdmin && <AiMetricsCard />}
    </>
  )
}
