import React, { useEffect, useState } from "react"
import { api, BASE } from "../api"
import { Button, Icon } from "../pages/ui"

/** sessionStorage key App sets when returning from Google's consent screen for this feature. */
export const GMAIL_CONTACTS_RETURN_KEY = "gb-gmail-contacts-return"

function localDateString() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * "Add contacts from Gmail": the on/off switch, the result of the last scan (with Undo), and
 * suggestions to approve. Scanning itself runs on the server with the Gmail follow-up scan.
 */
export default function GmailContacts({ onContactsChanged }) {
  const [enabled, setEnabled] = useState(false)
  // Why Gmail can't be used here (demo account, Google not set up), shown instead of the controls.
  const [unavailable, setUnavailable] = useState("")
  const [suggestions, setSuggestions] = useState([])
  const [busy, setBusy] = useState("") // "", "scan", "toggle", email
  const [result, setResult] = useState(null) // { added, suggested }
  const [error, setError] = useState("")

  async function loadSuggestions() {
    try {
      const { suggestions: list } = await api.getGmailContactSuggestions()
      setSuggestions(list || [])
    } catch (e) {
      if (e.status === 403) setUnavailable(e.message || "Gmail isn't available for this account.")
    }
  }

  async function scan() {
    setBusy("scan")
    setError("")
    try {
      const r = await api.scanGmailFollowups({ localDate: localDateString() })
      setResult({ added: r.contactsAdded || 0, suggested: r.contactSuggestions || 0, renamed: r.contactsRenamed || 0 })
      if (r.contactsAdded || r.contactsRenamed) onContactsChanged?.()
      await loadSuggestions()
    } catch (e) {
      if (e.data?.needsPermission) setEnabled(false)
      setError(e.message || "Couldn't scan Gmail.")
    } finally {
      setBusy("")
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const status = await api.getGoogleCalendarStatus()
        if (cancelled) return
        if (!status?.configured) {
          return setUnavailable("Google sign-in isn't set up on this GhostBuster server, so Gmail can't be connected.")
        }
        setEnabled(Boolean(status?.gmailScan?.importContacts))
      } catch (e) {
        if (!cancelled) {
          setUnavailable(
            e?.status === 403
              ? e.message || "Gmail isn't available for this account."
              : "Couldn't check your Google connection. Refresh the page and try again."
          )
        }
        return
      }
      await loadSuggestions()
      // Just came back from granting Gmail access: run the first scan now.
      let ret = null
      try {
        ret = JSON.parse(sessionStorage.getItem(GMAIL_CONTACTS_RETURN_KEY) || "null")
        sessionStorage.removeItem(GMAIL_CONTACTS_RETURN_KEY)
      } catch {
        /* ignore */
      }
      if (cancelled || !ret) return
      if (ret.ok) {
        setEnabled(true)
        scan()
      } else {
        setError(ret.message || "Gmail access wasn't granted.")
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function toggle() {
    setBusy("toggle")
    setError("")
    try {
      await api.setGmailContactImport(!enabled)
      const next = !enabled
      setEnabled(next)
      setBusy("")
      if (next) scan()
    } catch (e) {
      setBusy("")
      if (e.data?.needsPermission && e.data.authUrl) {
        window.location.href = `${BASE}${e.data.authUrl}`
        return
      }
      setError(e.message || "Couldn't change the setting.")
    }
  }

  async function undo() {
    setBusy("undo")
    try {
      const { removed } = await api.undoGmailContactImport()
      setResult((r) => (r ? { ...r, added: 0, undone: removed } : r))
      onContactsChanged?.()
    } catch (e) {
      setError(e.message || "Couldn't undo.")
    } finally {
      setBusy("")
    }
  }

  async function add(email) {
    setBusy(email)
    try {
      await api.addGmailContactSuggestion(email)
      setSuggestions((list) => list.filter((s) => s.email !== email))
      onContactsChanged?.()
    } catch (e) {
      setError(e.message || "Couldn't add.")
    } finally {
      setBusy("")
    }
  }

  async function dismiss(email) {
    setBusy(email)
    try {
      await api.dismissGmailContactSuggestion(email)
      setSuggestions((list) => list.filter((s) => s.email !== email))
    } catch (e) {
      setError(e.message || "Couldn't dismiss.")
    } finally {
      setBusy("")
    }
  }

  async function addAll() {
    for (const s of suggestions) await add(s.email)
  }

  const shell = (children) => (
    <section
      aria-label="Add contacts from Gmail"
      className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-5 shadow-sm flex flex-col gap-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center shrink-0">
            <Icon name="mail" size={18} />
          </span>
          <div className="flex flex-col min-w-0">
            <h2 className="flex items-center gap-2 text-title-md font-title text-light-on-surface">
              Add Contacts From Gmail
              {enabled && !unavailable && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-success-container text-success text-label-sm font-label">On</span>
              )}
            </h2>
            <p className="text-body-sm font-body text-light-on-surface-variant text-pretty">
              Adds people you've emailed back and forth with about work or school in the last 90 days. Sender, subject and
              Gmail's short preview are sent to Claude to tell them apart from personal mail. When a sender's name is
              generic (like "Stripe Recruiting"), the signature at the end of their latest email is read to find their
              name. Emails are never stored.
            </p>
          </div>
        </div>
        {!unavailable && (
          <div className="flex items-center gap-2 shrink-0">
            {enabled && (
              <Button variant="secondary" size="sm" icon="sync" iconClassName="text-light-primary" onClick={scan} disabled={Boolean(busy)}>
                {busy === "scan" ? "Checking Gmail…" : "Scan Now"}
              </Button>
            )}
            <Button variant={enabled ? "secondary" : "primary"} size="sm" onClick={toggle} disabled={Boolean(busy)}>
              {enabled ? "Turn Off" : busy === "toggle" ? "Connecting…" : "Turn On"}
            </Button>
          </div>
        )}
      </div>
      {children}
    </section>
  )

  if (unavailable) {
    return shell(
      <div className="flex items-start gap-2 rounded bg-warning-container px-3 py-2.5 text-body-sm font-body text-warning">
        <Icon name="info" size={18} />
        <span>{unavailable}</span>
      </div>
    )
  }

  return shell(
    <>
      {busy === "scan" && (
        <p className="text-body-sm font-body text-light-on-surface-variant">Reading your recent conversations. This can take a minute.</p>
      )}
      {error && <p className="text-body-sm font-body text-light-error">{error}</p>}
      {result && busy !== "scan" && (
        <p className="text-body-sm font-body text-light-on-surface">
          {result.undone != null
            ? `Removed ${result.undone} ${result.undone === 1 ? "person" : "people"} added from Gmail.`
            : `Added ${result.added} ${result.added === 1 ? "person" : "people"} from Gmail.`}
          {result.added > 0 && result.undone == null && (
            <>
              {" "}
              <button type="button" onClick={undo} disabled={Boolean(busy)} className="text-light-primary font-label hover:underline">
                Undo
              </button>
            </>
          )}
          {result.renamed > 0 && ` Fixed the name of ${result.renamed} ${result.renamed === 1 ? "contact" : "contacts"} from their email signature.`}
          {result.suggested > 0 && ` ${result.suggested} more to review below.`}
        </p>
      )}
      {!enabled && !result && !error && (
        <p className="text-body-sm font-body text-light-on-surface-variant">
          Turn it on to connect Gmail. Google will ask you to allow read access the first time.
        </p>
      )}

      {suggestions.length > 0 && (
        <div className="flex flex-col gap-2 pt-3 border-t border-light-outline-variant">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label-md font-label text-light-primary">Found in your Gmail</span>
            <Button variant="tertiary" size="sm" onClick={addAll} disabled={Boolean(busy)}>
              Add All
            </Button>
          </div>
          {suggestions.map((s) => (
            <div key={s.email} className="flex flex-wrap items-center gap-3 rounded border border-light-outline-variant bg-light-surface-container-low px-3 py-2.5">
              <div className="flex-1 min-w-[200px]">
                <p className="text-title-sm font-title text-light-on-surface">
                  {s.name || s.email}
                  {(s.role || s.company) && (
                    <span className="font-body font-normal text-light-on-surface-variant"> · {[s.role, s.company].filter(Boolean).join(", ")}</span>
                  )}
                </p>
                <p className="text-body-sm font-body text-light-on-surface-variant">{s.reason || s.email}</p>
              </div>
              <Button variant="primary" size="sm" onClick={() => add(s.email)} disabled={Boolean(busy)}>
                Add
              </Button>
              <Button variant="secondary" size="sm" onClick={() => dismiss(s.email)} disabled={Boolean(busy)}>
                Dismiss
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
