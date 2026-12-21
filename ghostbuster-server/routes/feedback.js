/**
 * Anonymous feedback: POST /api/feedback { type, message, name?, page? }.
 * Nothing about the signed-in account (id, email, IP) is stored with a submission; the name is
 * optional and only kept when the person types one.
 *
 * Each submission is appended to the team's Google Sheet (DEFAULT_SHEET_ID, or FEEDBACK_SHEET_ID). Auth uses the same
 * service account as Vertex (GCP_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS); share
 * the sheet with that service account's email as an Editor. Optional FEEDBACK_SHEET_TAB (default:
 * the first tab). A copy is also kept in the Mongo `feedback` collection so nothing is lost if the
 * sheet is unavailable.
 */
// The team's feedback sheet. Override with FEEDBACK_SHEET_ID.
const DEFAULT_SHEET_ID = "1Iy1Qe5HaVuGdWAX5EqJ9_OCCxnH6w93gCdzTRkn8Nzs"
const TYPES = { feedback: "Site feedback", bug: "Bug report", idea: "Feature idea" }
const MAX_MESSAGE = 4000
const MAX_NAME = 80
const PER_HOUR = 10

let sheetsClient = null
async function getSheets() {
  if (sheetsClient) return sheetsClient
  const { google } = require("googleapis")
  const scopes = ["https://www.googleapis.com/auth/spreadsheets"]
  const auth = process.env.GCP_SERVICE_ACCOUNT_JSON
    ? new google.auth.GoogleAuth({ credentials: JSON.parse(process.env.GCP_SERVICE_ACCOUNT_JSON), scopes })
    : new google.auth.GoogleAuth({ scopes })
  sheetsClient = google.sheets({ version: "v4", auth })
  return sheetsClient
}

// Keep spreadsheet formulas from running: a cell starting with = + - @ is stored as text.
const safeCell = (s) => (/^[=+\-@]/.test(s) ? `'${s}` : s)

async function appendToSheet(row) {
  const spreadsheetId = process.env.FEEDBACK_SHEET_ID || DEFAULT_SHEET_ID
  if (!spreadsheetId) return false
  const tab = process.env.FEEDBACK_SHEET_TAB
  const sheets = await getSheets()
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: tab ? `${tab}!A:E` : "A:E", // no tab name = the sheet's first tab
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [row.map((v) => safeCell(String(v ?? "")))] },
  })
  return true
}

function register(app, ctx) {
  // Rate limit by session in memory only; the key is never stored with the feedback.
  const recent = new Map()

  app.post("/api/feedback", async (req, res) => {
    const type = TYPES[req.body?.type] ? req.body.type : "feedback"
    const message = String(req.body?.message || "").trim().slice(0, MAX_MESSAGE)
    const name = String(req.body?.name || "").trim().slice(0, MAX_NAME)
    const page = String(req.body?.page || "").trim().slice(0, 60)
    if (message.length < 3) return res.status(400).json({ error: "Please write a little more before sending." })

    const key = ctx.userId(req) || req.ip
    const now = Date.now()
    const times = (recent.get(key) || []).filter((t) => now - t < 3600_000)
    if (times.length >= PER_HOUR) {
      return res.status(429).json({ error: "Thanks! You've sent a lot of feedback this hour. Please try again later." })
    }
    times.push(now)
    recent.set(key, times)

    const at = new Date().toISOString()
    const doc = { at, type: TYPES[type], message, name, page }
    let saved = false
    if (ctx.useMongo()) {
      try {
        await ctx.getDb().collection("feedback").insertOne({ ...doc })
        saved = true
      } catch (err) {
        console.error("[feedback] db save failed:", err.message)
      }
    }
    try {
      if (await appendToSheet([at, TYPES[type], message, name || "Anonymous", page])) saved = true
    } catch (err) {
      console.error("[feedback] sheet append failed:", err.message)
    }
    if (!saved) return res.status(503).json({ error: "Feedback couldn't be saved right now. Please try again later." })
    res.json({ ok: true })
  })
}

module.exports = { register }
