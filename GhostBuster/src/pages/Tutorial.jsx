/**
 * Site tutorial: a step-by-step walkthrough of each part of GhostBuster.
 * Opens automatically after sign-in until the person ticks "Don't show this again" (saved as
 * profile.hideGettingStarted on the server, with a local copy). "Close" alone hides it for this
 * browser session. Settings > Tutorial can reopen it or turn it back on.
 */
import React, { useEffect, useRef, useState } from "react"
import { api } from "../api"
import { normalizeProfile, readLocalProfile, saveLocalProfile, GETTING_STARTED_SESSION_KEY } from "../profile"
import { Button, Icon, cx } from "./ui"

export const STEPS = [
  {
    icon: "waving_hand",
    title: "Welcome To GhostBuster",
    body: "GhostBuster helps you keep in touch with the people in your network so no one goes cold. This quick tour shows where everything is. It takes about a minute.",
  },
  {
    icon: "home",
    page: "dashboard",
    title: "Home",
    body: "Your daily overview: who to follow up with today, your relationship health score, recent activity and Opportunity Radar picks. Use Quick Add Contact to save someone in seconds.",
  },
  {
    icon: "group",
    page: "contacts",
    title: "My Network",
    body: "Everyone you know, in a list, grid or grouped by company. Filter by industry, relationship or tag. Add people by hand, import a CSV, add them from Gmail, or find new people on the web.",
  },
  {
    icon: "forum",
    page: "conversations",
    title: "Conversations",
    body: "Log every coffee chat, email or call. Type notes or record a voice note. Each contact's profile then shows a tracker of how often you've been in touch.",
  },
  {
    icon: "auto_awesome",
    page: "assistant",
    title: "AI Assistant",
    body: "Ask questions about your own network, like \"Who could refer me at Stripe?\". Answers come only from what you've saved and link back to the records. It can also draft messages and suggest introductions.",
  },
  {
    icon: "radar",
    page: "radar",
    title: "Opportunity Radar",
    body: "GhostBuster reads your notes and points out warm paths: referrals, mentors and people worth introducing. Approve what's useful and dismiss the rest.",
  },
  {
    icon: "schedule",
    page: "reminders",
    title: "Follow-ups",
    body: "Reminders for who to contact and when. Pick any due date, set a priority, track replies you're waiting on and promises you made. Reminders can sync to Google Calendar.",
  },
  {
    icon: "settings",
    page: "settings",
    title: "Settings And Feedback",
    body: "Connect Google, set your message tone, switch to dark mode, and reopen this tutorial any time from Settings. Found a bug or have an idea? Send it anonymously from the Feedback tab.",
  },
]

/** Should the tutorial open on its own? */
export function tutorialShouldAutoOpen() {
  if (readLocalProfile().hideGettingStarted) return false
  try {
    return sessionStorage.getItem(GETTING_STARTED_SESSION_KEY) !== "1"
  } catch {
    return true
  }
}

/** Save "don't show again" (hidden = true) or turn the tutorial back on (hidden = false). */
export async function setTutorialHidden(hidden) {
  const local = normalizeProfile({ ...readLocalProfile(), hideGettingStarted: hidden })
  saveLocalProfile(local)
  try {
    if (hidden) sessionStorage.setItem(GETTING_STARTED_SESSION_KEY, "1")
    else sessionStorage.removeItem(GETTING_STARTED_SESSION_KEY)
  } catch {
    /* ignore */
  }
  try {
    const { profile } = await api.patchProfile({ hideGettingStarted: hidden })
    if (profile) saveLocalProfile(normalizeProfile(profile))
  } catch {
    /* the local copy still applies */
  }
}

export default function Tutorial({ open, onClose, setPage }) {
  const [step, setStep] = useState(0)
  const [dontShow, setDontShow] = useState(false)
  const dialogRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setStep(0)
    setDontShow(readLocalProfile().hideGettingStarted)
    setTimeout(() => dialogRef.current?.focus(), 0)
  }, [open])

  function close() {
    try {
      sessionStorage.setItem(GETTING_STARTED_SESSION_KEY, "1")
    } catch {
      /* ignore */
    }
    if (dontShow !== readLocalProfile().hideGettingStarted) setTutorialHidden(dontShow)
    onClose()
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === "Escape") close()
      if (e.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1))
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  if (!open) return null
  const s = STEPS[step]
  const last = step === STEPS.length - 1

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-light-scrim/50" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tutorial-title"
        className="w-full max-w-lg rounded-lg bg-light-surface-container-lowest border border-light-outline-variant shadow-xl p-6 flex flex-col gap-5 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
            Step {step + 1} of {STEPS.length}
          </span>
          <button
            type="button"
            onClick={close}
            aria-label="Close tutorial"
            className="p-1.5 -m-1.5 rounded text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface"
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className="flex flex-col gap-3 min-h-[180px]">
          <span className="w-12 h-12 rounded-md bg-lavender-soft border border-lavender-border text-light-primary flex items-center justify-center">
            <Icon name={s.icon} size={26} />
          </span>
          <h2 id="tutorial-title" className="font-headline text-headline-md text-light-on-surface">
            {s.title}
          </h2>
          <p className="text-body-lg font-body text-light-on-surface-variant text-pretty">{s.body}</p>
          {s.page && (
            <button
              type="button"
              onClick={() => {
                setPage(s.page)
                close()
              }}
              className="self-start inline-flex items-center gap-1 text-label-lg font-label text-light-primary hover:underline"
            >
              Go To {s.title.split(" And ")[0]}
              <Icon name="arrow_forward" size={16} />
            </button>
          )}
        </div>

        <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
          {STEPS.map((_, i) => (
            <button
              key={i}
              type="button"
              tabIndex={-1}
              onClick={() => setStep(i)}
              className={cx("h-1.5 rounded-full transition-all", i === step ? "w-6 bg-light-primary" : "w-1.5 bg-light-outline-variant")}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-light-outline-variant">
          <label className="inline-flex items-center gap-2 pt-4 text-body-sm font-body text-light-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={dontShow}
              onChange={(e) => setDontShow(e.target.checked)}
              className="rounded-sm border-light-outline text-light-primary focus:ring-light-primary"
            />
            Don't show this again
          </label>
          <div className="flex items-center gap-2 pt-4">
            {step > 0 && (
              <Button variant="tertiary" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            {last ? (
              <Button icon="check" onClick={close}>
                Done
              </Button>
            ) : (
              <Button onClick={() => setStep(step + 1)}>Next</Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
