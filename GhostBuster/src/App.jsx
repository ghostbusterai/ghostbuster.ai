import React, { useState, useEffect, useRef } from "react"
import Dashboard from "./components/Dashboard"
import ContactHub from "./components/ContactHub"
import Reminders from "./components/Reminders"
import Tracker from "./components/Tracker"
import Updates from "./components/Updates"
import ProfileMenu from "./components/ProfileMenu"
import NotificationBell from "./components/NotificationBell"
import Notifications from "./components/Notifications"
import About from "./components/About"
import AskGhostBuster from "./components/AskGhostBuster"
import Applications from "./components/Applications"
import Login from "./components/Login"
import CinematicBackground from "./components/CinematicBackground"
import AppLoading from "./components/AppLoading"
import { font } from "./theme"
import GhostBusterLogo from "./components/GhostBusterLogo"
import BrandName from "./components/BrandName"
import { PAGE_PADDING_X } from "./layout"
import { GETTING_STARTED_RESTORED_EVENT, normalizeProfile, saveLocalProfile } from "./profile"
import { api } from "./api"
import { requestPendingFillReports } from "./autofillBridge"
import { GMAIL_CONTACTS_RETURN_KEY } from "./components/GmailContacts"
import { GMAIL_FOLLOWUPS_EVENT } from "./components/Reminders"
import MessageComposer from "./components/MessageComposer"
import AppShell from "./pages/AppShell"
import HomePage from "./pages/HomePage"
import NetworkPage from "./pages/NetworkPage"
import ContactProfilePage from "./pages/ContactProfilePage"
import AddContactPage from "./pages/AddContactPage"
import FollowUpsPage from "./pages/FollowUpsPage"
import AssistantPage from "./pages/AssistantPage"
import SettingsPage from "./pages/SettingsPage"
import Tutorial, { tutorialShouldAutoOpen } from "./pages/Tutorial"
import ConversationsPage from "./pages/ConversationsPage"
import FeedbackPage from "./pages/FeedbackPage"
import OpportunityRadarPage from "./pages/OpportunityRadarPage"
import { Icon } from "./pages/ui"

function localDateString() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const NAV = [
  { id: "dashboard", label: "Home" },
  { id: "contacts", label: "Contacts" },
  { id: "tracker", label: "Tracker" },
  { id: "updates", label: "Resume" },
  { id: "applications", label: "Job applications" },
  { id: "reminders", label: "Reminders" },
  { id: "about", label: "About us" },
]

const HEADER_LOGO_SIZE = 35

export default function App() {
  const [page, setPageState] = useState("dashboard")
  const [composeOpen, setComposeOpen] = useState(false)
  const [composePrefill, setComposePrefill] = useState(null)
  const [googleNotice, setGoogleNotice] = useState(null)
  const [googleNoticeTarget, setGoogleNoticeTarget] = useState(null)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [accountMenuView, setAccountMenuView] = useState("menu")
  const [authUser, setAuthUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState(null)
  // Redesigned shell: selected contact, top-bar search, and sidebar counts.
  const [contactId, setContactId] = useState(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [counts, setCounts] = useState({ contacts: 0, followUps: 0 })
  const [dataVersion, setDataVersion] = useState(0)
  const refreshCounts = () => setDataVersion((v) => v + 1)

  // —— Back navigation: every page change is a browser history entry, so the top-bar back arrow,
  // the browser Back button, and trackpad swipes all return to the previous page. ——
  const [canGoBack, setCanGoBack] = useState(false)
  const fromPopRef = useRef(false)
  const navRef = useRef({ page: "dashboard", contactId: null })
  navRef.current = { page, contactId }

  useEffect(() => {
    if (!authUser) return
    if (fromPopRef.current) {
      fromPopRef.current = false
      return
    }
    const cur = window.history.state
    if (cur?.gb && cur.page === page && (cur.contactId ?? null) === (contactId ?? null)) return
    const first = !cur?.gb
    const idx = first ? 0 : (cur.idx || 0) + 1
    const entry = { gb: true, page, contactId: contactId ?? null, idx }
    if (first) window.history.replaceState(entry, "")
    else window.history.pushState(entry, "")
    setCanGoBack(idx > 0)
  }, [page, contactId, authUser])

  useEffect(() => {
    function onPop(e) {
      const st = e.state
      if (!st?.gb) return
      const now = navRef.current
      if (st.page !== now.page || (st.contactId ?? null) !== (now.contactId ?? null)) fromPopRef.current = true
      setContactId(st.contactId ?? null)
      setPageState(st.page)
      setCanGoBack((st.idx || 0) > 0)
      setComposeOpen(false)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  function openContact(id) {
    setContactId(id)
    setPageState("contact")
    window.scrollTo({ top: 0 })
  }

  function openCompose(prefill) {
    setComposePrefill(prefill || null)
    setComposeOpen(true)
  }

  function setPage(next) {
    if (next === "compose") {
      setComposeOpen(true)
      return
    }
    if (next === "notifications") next = "reminders"
    setPageState(next)
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const auth = params.get("auth")
    const google = params.get("google")
    const returnTo = params.get("page")

    if (auth === "error") {
      setAuthError(params.get("message") || "Could not sign in with Google.")
    }

    // Back from granting Gmail access for "Add contacts from Gmail": the Contacts page runs the first scan.
    if (returnTo === "gmailcontacts" && (google === "connected" || google === "error")) {
      try {
        sessionStorage.setItem(
          GMAIL_CONTACTS_RETURN_KEY,
          JSON.stringify(google === "connected" ? { ok: true } : { ok: false, message: params.get("message") || "" })
        )
      } catch {
        /* the card just won't auto-run */
      }
      setPageState("contacts")
      window.history.replaceState({}, "", window.location.pathname || "/")
      return
    }
    if (google === "connected") {
      if (returnTo === "settings") {
        setAccountMenuView("settings")
        setAccountMenuOpen(true)
        setGoogleNoticeTarget("settings")
      } else if (returnTo === "compose" || returnTo === "contacts") {
        setComposeOpen(true)
        setPageState("contacts")
        setGoogleNoticeTarget("compose")
      } else if (returnTo === "applications") {
        setPageState("applications")
        setGoogleNoticeTarget("applications")
      } else {
        setPageState("reminders")
        setGoogleNoticeTarget("reminders")
      }
      setGoogleNotice({
        type: "success",
        text:
          returnTo === "gmailscan"
            ? "Gmail follow-up reminders are on. GhostBuster checks your recruiter emails a couple of times a day."
            : returnTo === "applications"
              ? "Google connected. Use Import & update from Gmail on Job applications."
              : returnTo === "compose" || returnTo === "contacts"
                ? "Google connected. You can save drafts and schedule emails."
                : returnTo === "settings"
                  ? "Google account connected."
                  : "Google Calendar connected.",
      })
    } else if (google === "error") {
      if (returnTo === "settings") {
        setAccountMenuView("settings")
        setAccountMenuOpen(true)
        setGoogleNoticeTarget("settings")
      } else if (returnTo === "compose" || returnTo === "contacts") {
        setComposeOpen(true)
        setPageState("contacts")
        setGoogleNoticeTarget("compose")
      } else if (returnTo === "applications") {
        setPageState("applications")
        setGoogleNoticeTarget("applications")
      } else {
        setPageState("reminders")
        setGoogleNoticeTarget("reminders")
      }
      setGoogleNotice({
        type: "error",
        text: params.get("message") || "Could not connect Google account.",
      })
    }
    if (auth || google) {
      window.history.replaceState({}, "", window.location.pathname || "/")
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const AUTH_TIMEOUT_MS = 8000

    async function loadSession() {
      const demoCode = new URLSearchParams(window.location.search).get("demo")
      if (demoCode) {
        window.history.replaceState({}, "", window.location.pathname || "/")
        try {
          const { user } = await api.demoLogin(demoCode)
          if (!cancelled) {
            setAuthUser(user)
            setAuthError(null)
            requestPendingFillReports()
          }
          return
        } catch (e) {
          if (!cancelled) setAuthError(e.message)
        }
      }

      const retryUntil = Date.now() + 18000

      function authTimeout(ms = AUTH_TIMEOUT_MS) {
        return new Promise((_, reject) => {
          window.setTimeout(() => reject(new Error("Can't reach API (timed out).")), ms)
        })
      }

      async function tryGetMe() {
        return Promise.race([api.getMe(), authTimeout()])
      }

      try {
        let user = null
        let lastErr = null
        while (!cancelled && Date.now() < retryUntil) {
          try {
            const data = await tryGetMe()
            user = data?.user
            lastErr = null
            break
          } catch (e) {
            lastErr = e
            const msg = e?.message || ""
            const transient = /Can't reach API|timed out|Failed to fetch|NetworkError|Load failed/i.test(msg)
            if (!transient) break
            // eslint-disable-next-line no-await-in-loop
            await new Promise((r) => window.setTimeout(r, 700))
          }
        }

        if (cancelled) return

        if (user) {
          setAuthUser(user)
          setAuthError(null)
          requestPendingFillReports()
          if (!user.demo) {
            api
              .scanGmailFollowups({ auto: true, localDate: localDateString() })
              .then((r) => {
                if (r?.created) window.dispatchEvent(new CustomEvent(GMAIL_FOLLOWUPS_EVENT, { detail: r }))
              })
              .catch(() => {})
          }
          return
        }

        setAuthUser(null)
        const msg = lastErr?.message || ""
        if (/Can't reach API|returned HTML|timed out|Failed to fetch|NetworkError|connection failed|Load failed/i.test(msg)) {
          setAuthError(
            "Connection failed — the GhostBuster API is not reachable. From the GhostBuster folder run: npm run dev (starts API + UI), or in another terminal: cd ghostbuster-server && npm start. Then refresh this page."
          )
        }
      } finally {
        if (!cancelled) setAuthLoading(false)
      }
    }

    loadSession()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    function goHome() {
      setPage("dashboard")
    }
    window.addEventListener(GETTING_STARTED_RESTORED_EVENT, goHome)
    return () => window.removeEventListener(GETTING_STARTED_RESTORED_EVENT, goHome)
  }, [])

  // Site tutorial: opens after sign-in until "Don't show this again" (saved on the profile).
  const [tutorialOpen, setTutorialOpen] = useState(false)
  useEffect(() => {
    if (!authUser) return
    let cancelled = false
    api
      .getProfile()
      .then(({ profile }) => profile && saveLocalProfile(normalizeProfile(profile)))
      .catch(() => {})
      .finally(() => {
        if (!cancelled && tutorialShouldAutoOpen()) setTutorialOpen(true)
      })
    return () => {
      cancelled = true
    }
  }, [authUser])

  // Sidebar counts: contacts, and follow-ups due today or overdue.
  useEffect(() => {
    if (!authUser) return
    let cancelled = false
    Promise.all([
      api.getContacts().catch(() => null),
      api.getReminders().catch(() => null),
      (api.getRadar ? api.getRadar() : Promise.resolve(null)).catch(() => null),
    ]).then(([c, r, radar]) => {
      if (cancelled) return
      const today = localDateString()
      setCounts({
        contacts: c?.contacts?.length || 0,
        followUps: (r?.reminders || []).filter((x) => !x.done && x.dueDate && x.dueDate <= today).length,
        radar: (radar?.signals || []).filter((x) => !x.dismissed && !x.approved).length,
      })
    })
    return () => {
      cancelled = true
    }
  }, [authUser, page, dataVersion])

  async function handleLogout() {
    try {
      await api.logout()
    } catch {
      /* still clear local session */
    }
    setAuthUser(null)
    setPage("dashboard")
  }

  function handleAccountDeleted() {
    setAuthUser(null)
    setAccountMenuOpen(false)
    setAccountMenuView("menu")
    setPage("dashboard")
  }

  if (authLoading) {
    return <AppLoading />
  }

  if (!authUser) {
    return <Login error={authError} onDemoLogin={setAuthUser} />
  }

  const pageProps = { setPage, openContact, openCompose, user: authUser, onDataChanged: refreshCounts }
  // Pages not in the redesigned navigation still render (reachable from links) in their old styling.
  const legacy = (node) => (
    <div className="gb-app gb-ui-premium gb-ui-spacex" style={{ background: "transparent" }}>
      {node}
    </div>
  )

  return (
    <>
      <AppShell
        page={page}
        setPage={setPage}
        user={authUser}
        counts={counts}
        hasUnread={counts.followUps > 0}
        onQuickAdd={() => setPage("addContact")}
        canGoBack={canGoBack}
        onBack={() => window.history.back()}
        onSearch={(q) => {
          setSearchQuery(q)
          setPage("contacts")
        }}
      >
        {authUser.demo && (
          <div
            role="note"
            className="flex items-center gap-3 rounded-md border border-light-outline-variant bg-warning-container px-4 py-3 text-body-sm font-body text-warning"
          >
            <Icon name="info" size={18} />
            You&apos;re in a demo account with sample data. It&apos;s deleted after a week, AI requests are limited, and
            Gmail and Calendar aren&apos;t available.
          </div>
        )}
        {googleNotice && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-body-sm font-body ${
              googleNotice.type === "error"
                ? "border-light-error-container bg-light-error-container text-light-error"
                : "border-lavender-border bg-lavender-soft text-light-on-secondary-container"
            }`}
          >
            <span>{googleNotice.text}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                setGoogleNotice(null)
                setGoogleNoticeTarget(null)
              }}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        )}

        {page === "dashboard" && <HomePage {...pageProps} />}
        {page === "contacts" && <NetworkPage key={searchQuery} {...pageProps} searchQuery={searchQuery} />}
        {page === "contact" && <ContactProfilePage key={contactId} {...pageProps} contactId={contactId} />}
        {page === "addContact" && <AddContactPage {...pageProps} />}
        {page === "reminders" && <FollowUpsPage {...pageProps} />}
        {page === "assistant" && <AssistantPage {...pageProps} />}
        {page === "conversations" && <ConversationsPage {...pageProps} />}
        {page === "radar" && <OpportunityRadarPage {...pageProps} />}
        {page === "feedback" && <FeedbackPage />}
        {page === "settings" && (
          <SettingsPage {...pageProps} onOpenTutorial={() => setTutorialOpen(true)} onLogout={handleLogout} onAccountDeleted={handleAccountDeleted} />
        )}
        {page === "tracker" && legacy(<Tracker />)}
        {page === "updates" && legacy(<Updates setPage={setPage} setComposePrefill={openCompose} />)}
        {page === "applications" && legacy(<Applications />)}
        {page === "about" && legacy(<About />)}
      </AppShell>

      <Tutorial open={tutorialOpen} onClose={() => setTutorialOpen(false)} setPage={setPage} />

      {composeOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-light-scrim/30" onClick={() => setComposeOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-label="Compose a message"
            className="gb-app relative h-full w-full max-w-[560px] overflow-y-auto bg-light-surface-container-lowest border-l border-light-outline-variant shadow-xl"
          >
            <MessageComposer
              embedded
              composePrefill={composePrefill}
              onConsumePrefill={() => setComposePrefill(null)}
              googleNotice={googleNoticeTarget === "compose" ? googleNotice : null}
              onConsumeGoogleNotice={() => {
                setGoogleNotice(null)
                setGoogleNoticeTarget(null)
              }}
              onClose={() => setComposeOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  )
}