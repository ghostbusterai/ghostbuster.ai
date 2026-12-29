/**
 * Feedback: anonymous site feedback, bug reports and ideas. Submissions go to the team's Google
 * Sheet (routes/feedback.js) without the account's email or id. Name is optional.
 */
import React, { useState } from "react"
import { api } from "../api"
import { nameInputValue } from "../nameCase"
import { Button, Card, Chip, EmptyNote, Field, Icon, INPUT_CLASS, PageHeader } from "./ui"

const TYPES = [
  { id: "feedback", label: "Site Feedback", icon: "chat" },
  { id: "bug", label: "Bug Report", icon: "bug_report" },
  { id: "idea", label: "Feature Idea", icon: "lightbulb" },
]

const PLACEHOLDER = {
  feedback: "What's working, what's confusing, what you'd change...",
  bug: "What happened, what you expected, and the steps to make it happen again...",
  idea: "What would make GhostBuster more useful for you?",
}

export default function FeedbackPage() {
  const [type, setType] = useState("feedback")
  const [message, setMessage] = useState("")
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [sent, setSent] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError("")
    if (message.trim().length < 3) {
      setError("Please write a little more before sending.")
      return
    }
    setBusy(true)
    try {
      await api.sendFeedback({ type, message: message.trim(), name: name.trim() })
      setSent(true)
      setMessage("")
      setName("")
    } catch (err) {
      setError(err?.message || "Feedback couldn't be sent. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <PageHeader
        title="Feedback"
        subtitle="Tell us what you think of GhostBuster or report a bug. Feedback is anonymous: your account and email are not attached."
      />

      {sent ? (
        <Card className="p-6 flex flex-col items-start gap-3">
          <div className="flex items-center gap-2 text-success">
            <Icon name="check_circle" size={22} />
            <h2 className="text-title-md font-title text-light-on-surface">Thanks, we got it.</h2>
          </div>
          <p className="text-body-md font-body text-light-on-surface-variant">
            Your feedback was sent anonymously. We read every response.
          </p>
          <Button variant="secondary" icon="add" onClick={() => setSent(false)}>
            Send More Feedback
          </Button>
        </Card>
      ) : (
        <Card as="form" onSubmit={submit} className="p-6 flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-label-sm font-label text-light-on-surface mb-2">What Kind Of Feedback?</legend>
            <div className="flex flex-wrap gap-2">
              {TYPES.map((t) => (
                <Chip key={t.id} active={type === t.id} onClick={() => setType(t.id)} aria-pressed={type === t.id}>
                  <Icon name={t.icon} size={16} />
                  {t.label}
                </Chip>
              ))}
            </div>
          </fieldset>

          <Field label={type === "bug" ? "Describe The Bug" : "Your Feedback"} htmlFor="fb-message">
            <textarea
              id="fb-message"
              rows={7}
              maxLength={4000}
              className={INPUT_CLASS + " resize-y"}
              placeholder={PLACEHOLDER[type]}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
            />
          </Field>

          <Field label="Name (Optional)" htmlFor="fb-name">
            <input
              id="fb-name"
              maxLength={80}
              className={INPUT_CLASS}
              placeholder="Leave blank to stay anonymous"
              value={name}
              onChange={(e) => setName(nameInputValue(e))}
              aria-describedby="fb-name-help"
            />
            <span id="fb-name-help" className="text-body-sm font-body text-light-on-surface-variant mt-1">
              Optional. Add it only if you'd like us to know who sent this.
            </span>
          </Field>

          {error && <EmptyNote icon="error">{error}</EmptyNote>}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-body-sm font-body text-light-on-surface-variant">
              <Icon name="lock" size={16} />
              Sent anonymously unless you add your name.
            </span>
            <Button type="submit" icon="send" disabled={busy}>
              {busy ? "Sending..." : "Send Feedback"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}
