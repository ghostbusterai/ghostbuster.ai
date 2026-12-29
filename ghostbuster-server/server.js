const express = require("express")
const cors = require("cors")
const multer = require("multer")
const path = require("path")
const fs = require("fs")
const session = require("express-session")
const MongoStore = require("connect-mongo").MongoStore || require("connect-mongo").default || require("connect-mongo")
require("dotenv").config()
const Anthropic = require("@anthropic-ai/sdk")
const { askGhostBuster, markUserDataChanged } = require("./ask")
const { findPeople } = require("./peopleFinder")
const gmailContacts = require("./gmailContacts")

const { connectDb, getDb } = require("./db")
const aiLog = require("./aiLog")
let USE_MONGO = Boolean(String(process.env.MONGODB_URI || "").trim())
let store = USE_MONGO ? require("./mongoStore") : require("./fileStore")
const LEGACY_USER_ID = "legacy"
const authGoogle = require("./authGoogle")
const { maybeMigrateLegacyJson } = require("./migrateLegacy")
const { extractResumeText, MAX_BYTES } = require("./resumeExtract")
const { buildPrompt, parseSuggestionsJson } = require("./resumeSuggestions")
const { buildAtsPrompt, parseAtsResponse } = require("./atsResumeText")
const { suggestContactsForUpdateSmart } = require("./contactRelevance")
const googleCal = require("./googleCalendar")
const gmail = require("./gmail")
const gmailFollowups = require("./gmailFollowups")
const { SUGGESTED_BUCKET_NAMES } = require("./resumeBucketMatch")
const { buildGhostItSummaryPrompt, parseGhostItSummaryJson } = require("./ghostwriterSummary")
const { searchJobs } = require("./jobSearch")
const { withAutofillDefaults, fillQuestions } = require("./autofill")
const demo = require("./demo")
const applicationSync = require("./applicationSync")
const {
  buildPrompt: buildApplicationSuggestPrompt,
  parseSuggestionsJson: parseApplicationSuggestionsJson,
  fallbackSuggestions: fallbackApplicationSuggestions,
} = require("./applicationSuggestions")
const {
  buildResumeUpdateJobPrompt,
  parseSuggestionsJson: parseResumeUpdateJobSuggestionsJson,
  fallbackResumeUpdateJobSuggestions,
} = require("./resumeUpdateJobSuggestions")
const { searchGithubUsers, searchWebForPerson } = require("./publicPeopleSearch")
const {
  buildPrompt: buildConnectionDiscoverPrompt,
  buildProfileDiscoverPrompt,
  parseSuggestionsJson: parseConnectionSuggestionsJson,
  enrichSuggestion,
  fallbackSuggestions: fallbackConnectionSuggestions,
  dedupeSuggestions,
  mapGithubUser,
  mapWebResult,
  searchEngineLeads,
} = require("./connectionDiscovery")

const app = express()
const PORT = process.env.PORT || 3001

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
})

const apiKey = process.env.ANTHROPIC_API_KEY
// Organization-level keys (not scoped to a workspace) must name the workspace to bill.
const workspaceId = String(process.env.ANTHROPIC_WORKSPACE_ID || "").trim()
const anthropic = apiKey
  ? new Anthropic.default({
      apiKey,
      ...(workspaceId ? { defaultHeaders: { "anthropic-workspace-id": workspaceId } } : {}),
    })
  : null
aiLog.traceAnthropic(anthropic) // logs latency, tokens, cost, and errors for every Claude call
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-6"

function extractAssistantText(content) {
  if (!Array.isArray(content)) return ""
  const textBlock = content.find((b) => b.type === "text")
  return textBlock?.text ?? ""
}

function formatAnthropicError(err) {
  const body = err?.error
  if (typeof body?.message === "string") return body.message
  if (typeof body?.error?.message === "string") return body.error.message
  const raw = typeof err?.message === "string" ? err.message : ""
  const jsonStart = raw.indexOf("{")
  if (jsonStart !== -1) {
    try {
      const j = JSON.parse(raw.slice(jsonStart))
      const m = j?.error?.message
      if (m) return m
    } catch {
      /* keep raw */
    }
  }
  return raw || "Failed to generate message"
}

function parseId(param) {
  const id = Number(param)
  return Number.isFinite(id) ? id : null
}

function normalizeHttpUrl(raw) {
  const s = String(raw || "").trim()
  if (!s) return ""
  if (/^https?:\/\//i.test(s)) return s
  return `https://${s}`
}

function appOrigin(req) {
  if (process.env.APP_URL) return String(process.env.APP_URL).replace(/\/$/, "")
  const proto = req.get("x-forwarded-proto") || req.protocol || "https"
  const host = req.get("x-forwarded-host") || req.get("host")
  return `${proto}://${host}`
}

const ADMIN_EMAILS = new Set(
  String(process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
)

function isAdminEmail(email) {
  return Boolean(email) && ADMIN_EMAILS.has(String(email).trim().toLowerCase())
}

function userId(req) {
  return req.session?.userId || null
}

function requireAuth(req, res, next) {
  if (!req.session?.userId) {
    return res.status(401).json({ error: "Sign in required" })
  }
  next()
}

async function syncReminderCreate(uid, reminder) {
  const refreshToken = await store.getGoogleRefreshToken(uid)
  if (!refreshToken || !reminder.dueDate || reminder.googleEventId) return reminder
  const eventId = await googleCal.createReminderEvent(refreshToken, reminder)
  if (!eventId) return reminder
  const out = await store.setReminderGoogleEventId(uid, reminder.id, eventId)
  return out?.reminder || { ...reminder, googleEventId: eventId }
}

async function syncReminderUpdate(uid, prev, next) {
  const refreshToken = await store.getGoogleRefreshToken(uid)
  if (!refreshToken || !next.dueDate) return next
  if (next.googleEventId) {
    await googleCal.updateReminderEvent(refreshToken, next.googleEventId, next)
    return next
  }
  return syncReminderCreate(uid, next)
}

async function syncReminderDelete(uid, reminder) {
  const refreshToken = await store.getGoogleRefreshToken(uid)
  if (!refreshToken || !reminder?.googleEventId) return
  await googleCal.deleteReminderEvent(refreshToken, reminder.googleEventId)
}

async function processScheduledEmails() {
  const due = await store.getDueScheduledEmails()
  for (const item of due) {
    if (!item.refreshToken) {
      await store.markScheduledEmailFailed(item.userId, item.id, "Google not connected")
      continue
    }
    try {
      const { messageId } = await gmail.sendNow(item.refreshToken, {
        to: item.to,
        subject: item.subject || "Networking outreach",
        body: item.body || "",
      })
      await store.markScheduledEmailSent(item.userId, item.id, messageId)
    } catch (e) {
      console.warn("Scheduled email send failed:", item.id, e.message)
      await store.markScheduledEmailFailed(item.userId, item.id, e.message)
    }
  }
}

async function start() {
  if (!USE_MONGO) {
    console.warn(
      "MONGODB_URI is not set â€” running in legacy single-user mode (JSON file storage, no Google sign-in)."
    )
    console.warn("Set MONGODB_URI for multi-user MongoDB storage and Google account login.")
  }
  if (!process.env.SESSION_SECRET) {
    console.warn("SESSION_SECRET is not set â€” using an insecure default (set SESSION_SECRET in .env)")
  }

  if (USE_MONGO) {
    try {
      await connectDb()
      aiLog.setAiLogSink((row) => getDb().collection("aiCalls").insertOne({ ...row }))
      require("./embeddings").useMongo(getDb)
    } catch (err) {
      if (process.env.NODE_ENV === "production") throw err
      console.error("MongoDB connection failed:", err.message)
      console.warn(
        "Falling back to JSON file storage so you can still run locally. Start MongoDB, or use your Atlas URI in .env, for Google sign-in."
      )
      USE_MONGO = false
      store = require("./fileStore")
    }
  }

  const corsOrigin = process.env.APP_URL
    ? String(process.env.APP_URL).replace(/\/$/, "")
    : true
  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  )
  app.use(express.json())
  app.set("trust proxy", 1)

  const sessionOptions = {
    secret: process.env.SESSION_SECRET || "ghostbuster-dev-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure:
        process.env.NODE_ENV === "production" ||
        String(process.env.APP_URL || "").startsWith("https://"),
      maxAge: 1000 * 60 * 60 * 24 * 14,
    },
  }
  if (USE_MONGO) {
    sessionOptions.store = MongoStore.create({
      mongoUrl: process.env.MONGODB_URI,
      ttl: 60 * 60 * 24 * 14,
    })
  }
  app.use(session(sessionOptions))

  if (!USE_MONGO) {
    app.use((req, res, next) => {
      if (req.session && !req.session.userId) {
        req.session.userId = LEGACY_USER_ID
      }
      next()
    })
  }

  // â€”â€” Auth (public) â€”â€”
  app.get("/api/auth/google", (req, res) => {
    if (!authGoogle.isLoginConfigured()) {
      return res.status(503).json({ error: "Google login is not configured on the server" })
    }
    try {
      res.redirect(authGoogle.getLoginAuthUrl())
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to start Google sign-in" })
    }
  })

  app.get("/api/auth/google/callback", async (req, res) => {
    const origin = appOrigin(req)
    const fail = (msg) =>
      res.redirect(`${origin}/?auth=error&message=${encodeURIComponent(msg)}`)

    if (!authGoogle.isLoginConfigured()) return fail("Google login is not configured")
    const code = typeof req.query.code === "string" ? req.query.code : ""
    if (!code) return fail("Google sign-in was cancelled or failed")

    try {
      const profile = await authGoogle.exchangeLoginCode(code)
      const user = await store.upsertGoogleUser(profile)
      await store.ensureProfile(String(user._id), { name: user.name || profile.name || "" })
      try {
        await maybeMigrateLegacyJson(String(user._id))
      } catch (migErr) {
        console.warn("Legacy migration failed:", migErr.message)
      }
      req.session.userId = String(user._id)
      req.session.save((err) => {
        if (err) {
          console.error(err)
          return fail("Could not create session")
        }
        res.redirect(`${origin}/?auth=ok`)
      })
    } catch (e) {
      console.error(e)
      fail(e.message || "Failed to sign in with Google")
    }
  })

  // â€”â€” Demo access (reviewers who aren't on the Google beta-tester list) â€”â€”
  app.get("/api/auth/demo", (req, res) => {
    res.json({ enabled: USE_MONGO && demo.demoEnabled() })
  })

  app.post("/api/auth/demo", async (req, res) => {
    if (!USE_MONGO || !demo.demoEnabled()) {
      return res.status(404).json({ error: "Demo access isn't enabled." })
    }
    if (!demo.checkDemoCode(req.body?.code)) {
      return res.status(401).json({ error: "That demo code isn't valid." })
    }
    try {
      const user = await store.createDemoUser({ ttlDays: demo.DEMO_TTL_DAYS })
      const uid = String(user._id)
      await store.ensureProfile(uid, { name: user.name })
      await demo.seedDemoAccount(store, uid)
      req.session.regenerate((err) => {
        if (err) {
          console.error(err)
          return res.status(500).json({ error: "Could not start the demo" })
        }
        req.session.userId = uid
        req.session.demo = true
        req.session.save(() => res.status(201).json({ user: store.toPublicUser(user) }))
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Could not start the demo" })
    }
  })

  app.get("/api/auth/me", async (req, res) => {
    try {
      if (!USE_MONGO) {
        const profileOut = await store.getProfile(LEGACY_USER_ID)
        const googleStatus = await store.getGoogleCalendarStatus(LEGACY_USER_ID)
        return res.json({
          user: {
            id: LEGACY_USER_ID,
            email: "",
            name: profileOut?.profile?.name || "Guest",
            picture: "",
          },
          googleConnected: Boolean(googleStatus?.connected),
          loginConfigured: false,
          legacyMode: true,
        })
      }
      if (!req.session?.userId) {
        return res.status(401).json({ error: "Not signed in" })
      }
      const user = await store.findUserById(req.session.userId)
      if (!user) {
        req.session.destroy(() => {})
        return res.status(401).json({ error: "Not signed in" })
      }
      res.json({
        user: store.toPublicUser(user),
        isAdmin: isAdminEmail(user.email),
        googleConnected: Boolean(user.googleRefreshToken),
        loginConfigured: authGoogle.isLoginConfigured(),
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load session" })
    }
  })

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        console.error(err)
        return res.status(500).json({ error: "Failed to sign out" })
      }
      res.clearCookie("connect.sid")
      res.status(204).end()
    })
  })

  app.delete("/api/auth/account", requireAuth, async (req, res) => {
    if (!USE_MONGO) {
      return res.status(400).json({
        error: "Account deletion is only available when you are signed in with Google.",
      })
    }
    try {
      const { refreshToken } = await store.deleteAccount(userId(req))
      if (refreshToken) {
        await googleCal.revokeToken(refreshToken)
      }
      req.session.destroy((err) => {
        if (err) {
          console.error(err)
          res.clearCookie("connect.sid")
          return res.status(200).json({ ok: true, warning: "Account deleted; sign-out cookie may linger." })
        }
        res.clearCookie("connect.sid")
        res.status(204).end()
      })
    } catch (e) {
      console.error(e)
      if (e.code === "legacy") {
        return res.status(400).json({ error: e.message })
      }
      res.status(500).json({ error: "Failed to delete account" })
    }
  })

  app.get("/api/health", (req, res) => {
    res.json({
      status: "GhostBuster server running",
      storage: USE_MONGO ? "mongodb" : "json-file",
      auth: USE_MONGO
        ? authGoogle.isLoginConfigured()
          ? "google"
          : "not-configured"
        : "legacy-single-user",
      claudeModel: CLAUDE_MODEL,
      endpoints: [
        "/api/auth/google",
        "/api/auth/me",
        "/api/contacts",
        "/api/contacts/discover",
        "/api/reminders",
        "/api/profile",
        "/api/outreach-logs",
        "/api/resume-updates",
        "/api/resume",
        "/api/ghostwriter",
        "/api/applications",
        "/api/jobs/search",
        "/api/autofill/profile",
        "/compose",
      ],
    })
  })

  // All app data routes require auth (login OAuth + health + calendar OAuth callback stay public)
  app.use((req, res, next) => {
    const pathOnly = String(req.originalUrl || req.url || "").split("?")[0]
    if (
      pathOnly.startsWith("/api/auth") ||
      pathOnly === "/api/health" ||
      pathOnly.startsWith("/api/google/callback")
    ) {
      return next()
    }
    if (pathOnly.startsWith("/api") || pathOnly === "/compose") {
      return requireAuth(req, res, next)
    }
    next()
  })

  // Demo accounts can't connect Google (the OAuth app only allows listed beta testers).
  app.use((req, res, next) => {
    if (!req.session?.demo) return next()
    const pathOnly = req.path
    if (
      pathOnly.startsWith("/api/google/auth") ||
      pathOnly.startsWith("/api/gmail/") ||
      /^\/api\/reminders\/[^/]+\/sync-calendar$/.test(pathOnly)
    ) {
      return res.status(403).json({ error: "Gmail and Google Calendar aren't available in the demo." })
    }
    next()
  })

  // Tag Claude calls made while handling this request with its route and user (see aiLog.js).
  app.use(aiLog.aiContextMiddleware(userId))

  // Any successful change to a user's data invalidates their Ask GhostBuster records cache.
  app.use((req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" || req.path === "/api/ask") return next()
    const uid = userId(req)
    if (uid) res.on("finish", () => res.statusCode < 400 && markUserDataChanged(uid))
    next()
  })

  // Cap AI requests per demo account so a shared demo link can't run up the API bill.
  const AI_ROUTES = [
    /^\/compose$/,
    /^\/api\/resume\/suggestions$/,
    /^\/api\/resume\/ats-text$/,
    /^\/api\/ghostwriter\/[^/]+\/summarize$/,
    /^\/api\/ask$/,
    /^\/api\/people\/find$/,
  ]
  app.use(async (req, res, next) => {
    if (!req.session?.demo || req.method !== "POST" || !AI_ROUTES.some((r) => r.test(req.path))) return next()
    try {
      if (await store.useDemoAiCall(userId(req), demo.DEMO_AI_LIMIT)) return next()
      res.status(429).json({
        error: `This demo account has used its ${demo.DEMO_AI_LIMIT} AI requests. Ask the GhostBuster team for beta access to keep going.`,
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Request failed" })
    }
  })

  // â€”â€” Contacts â€”â€”
  app.get("/api/contacts", async (req, res) => {
    try {
      const { contacts } = await store.getContacts(userId(req))
      res.json({ contacts })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load contacts" })
    }
  })

  app.post("/api/contacts", async (req, res) => {
    const { name, email, phone, company, role, notes, lastContacted, linkedin, website } = req.body || {}
    const { tags, tagCategories, industry, relationshipType, interests, location, photoUrl } = req.body || {}
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "Name is required" })
    }
    try {
      const { contact } = await store.createContact(userId(req), {
        name,
        email,
        phone,
        company,
        role,
        notes,
        lastContacted,
        linkedin,
        website,
        tags,
        tagCategories,
        industry,
        relationshipType,
        interests,
        location,
        photoUrl,
      })
      res.status(201).json({ contact })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to save contact" })
    }
  })

  app.post("/api/contacts/discover", async (req, res) => {
    const body = req.body || {}
    const criteria = {
      name: String(body.name || "").trim(),
      role: String(body.role || "").trim(),
      industry: String(body.industry || "").trim(),
      company: String(body.company || "").trim(),
      school: String(body.school || "").trim(),
      location: String(body.location || "").trim(),
      keywords: String(body.keywords || "").trim(),
    }
    const includeGithub = body.includeGithub !== false
    const includeWeb = body.includeWeb !== false && Boolean(criteria.name)
    const ghQuery = criteria.name
      ? [criteria.name, criteria.company, criteria.role, criteria.keywords].filter(Boolean).join(" ")
      : [criteria.role, criteria.keywords, criteria.industry].filter(Boolean).join(" ") || "student developer"

    try {
      const uid = userId(req)
      const [{ contacts }, { profile }, resumeOut] = await Promise.all([
        store.getContacts(uid),
        store.getProfile(uid),
        store.getFullResume(uid),
      ])
      const careerGoals = profile?.careerGoals || profile?.profile?.careerGoals || ""
      const resumeText = resumeOut?.resume?.text || ""
      const userName = profile?.name || profile?.profile?.name || ""

      const [githubRaw, webHitsRaw] = await Promise.all([
        includeGithub
          ? searchGithubUsers({
              query: ghQuery,
              location: criteria.location,
              limit: criteria.name ? 8 : 6,
            })
          : Promise.resolve([]),
        includeWeb
          ? searchWebForPerson({
              name: criteria.name,
              company: criteria.company,
              role: criteria.role,
              school: criteria.school,
              limit: 8,
            })
          : Promise.resolve([]),
      ])
      const webHits =
        includeWeb && !webHitsRaw.length ? searchEngineLeads(criteria) : webHitsRaw

      let aiSuggestions = []
      let source = "fallback"
      let warning = null

      if (anthropic) {
        try {
          const message = await anthropic.messages.create({
            model: CLAUDE_MODEL,
            max_tokens: 1800,
            messages: [
              {
                role: "user",
                content: buildConnectionDiscoverPrompt({
                  criteria,
                  careerGoals,
                  resumeText,
                  contacts: contacts || [],
                  userName,
                }),
              },
            ],
          })
          const text = extractAssistantText(message.content)
          const parsed = parseConnectionSuggestionsJson(text)
          aiSuggestions = parsed
            .map((s, i) => enrichSuggestion(s, i, criteria))
            .filter(Boolean)
          source = "ai"
        } catch (err) {
          console.warn("Connection discover AI failed:", err.message)
          warning = "AI matching was unavailable; showing public search targets and GitHub results."
        }
      } else {
        warning = "Add ANTHROPIC_API_KEY for personalized matches. Showing search targets and GitHub."
      }

      if (!aiSuggestions.length) {
        aiSuggestions = fallbackConnectionSuggestions({
          criteria,
          careerGoals,
          contacts: contacts || [],
        })
      }

      const githubSuggestions = githubRaw.map((u, i) => mapGithubUser(u, i))
      const webSuggestions = webHits.map((h, i) => mapWebResult(h, i, criteria))
      const suggestions = dedupeSuggestions(
        criteria.name
          ? [...webSuggestions, ...githubSuggestions, ...aiSuggestions]
          : [...aiSuggestions, ...githubSuggestions, ...webSuggestions]
      )

      let mergedWarning = warning
      if (includeWeb && !webHitsRaw.length && webSuggestions.length) {
        const extra =
          "Live web scrape returned no pages (network or privacy block). Showing LinkedIn and Google search links instead."
        mergedWarning = mergedWarning ? `${mergedWarning} ${extra}` : extra
      }

      res.json({
        suggestions,
        source,
        warning: mergedWarning,
        criteria,
        public: { github: githubSuggestions.length, web: webSuggestions.length },
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Failed to discover connections" })
    }
  })

  /** Suggested people from career goals, rÃ©sumÃ©, contacts, applications â€” no manual search fields. */
  app.post("/api/contacts/discover/profile", async (req, res) => {
    try {
      const uid = userId(req)
      const [{ contacts }, { profile }, resumeOut, { updates }, { applications }] = await Promise.all([
        store.getContacts(uid),
        store.getProfile(uid),
        store.getFullResume(uid),
        store.getResumeUpdates(uid),
        store.getApplications(uid),
      ])
      const careerGoals = profile?.careerGoals || ""
      const resumeText = resumeOut?.resume?.text || ""
      const userName = profile?.name || ""
      const autofill = profile?.autofill || {}
      const school =
        String(autofill.school || "").trim() ||
        String(req.body?.school || "").trim() ||
        "Carnegie Mellon University"
      const recentUpdate = (updates || []).sort((a, b) => (b.id || 0) - (a.id || 0))[0] || null

      let aiSuggestions = []
      let source = "fallback"
      let warning = null

      const ghQuery = [careerGoals, resumeText.split(/\s+/).slice(0, 12).join(" ")]
        .filter(Boolean)
        .join(" ")
        .slice(0, 120) || "student internship"

      const githubRaw = await searchGithubUsers({ query: ghQuery, limit: 4 })

      if (anthropic) {
        try {
          const message = await anthropic.messages.create({
            model: CLAUDE_MODEL,
            max_tokens: 1800,
            messages: [
              {
                role: "user",
                content: buildProfileDiscoverPrompt({
                  careerGoals,
                  resumeText,
                  contacts: contacts || [],
                  applications: applications || [],
                  recentUpdate,
                  userName,
                  school,
                }),
              },
            ],
          })
          const text = extractAssistantText(message.content)
          const parsed = parseConnectionSuggestionsJson(text)
          aiSuggestions = parsed
            .map((s, i) => {
              const row = enrichSuggestion(s, i, { school })
              return row ? { ...row, source: "profile", matchType: "profile" } : null
            })
            .filter(Boolean)
          source = "ai"
        } catch (err) {
          console.warn("Profile discover AI failed:", err.message)
          warning = "AI profile matching was unavailable; showing starter targets and GitHub."
        }
      } else {
        warning = "Add career goals in Settings and ANTHROPIC_API_KEY on the server for personalized matches."
      }

      if (!aiSuggestions.length) {
        aiSuggestions = fallbackConnectionSuggestions({
          criteria: { school, role: careerGoals.split("\n")[0]?.slice(0, 60) || "" },
          careerGoals,
          contacts: contacts || [],
        }).map((s) => ({ ...s, source: "profile", matchType: "profile" }))
      }

      const githubSuggestions = githubRaw.map((u, i) => ({
        ...mapGithubUser(u, i),
        matchType: "github",
      }))

      const suggestions = dedupeSuggestions([...aiSuggestions, ...githubSuggestions])

      res.json({
        suggestions,
        source,
        warning,
        profileSummary: {
          careerGoals: careerGoals.slice(0, 280),
          hasResume: Boolean(resumeText?.trim()),
          hasGoals: Boolean(careerGoals?.trim()),
          school,
          recentUpdateTitle: recentUpdate?.title || "",
          contactCount: (contacts || []).length,
        },
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Failed to load profile suggestions" })
    }
  })

  app.put("/api/contacts/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.updateContact(userId(req), id, req.body || {})
      if (out == null) {
        return res.status(404).json({ error: "Contact not found" })
      }
      if (!out.contact?.name) {
        return res.status(400).json({ error: "Name is required" })
      }
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to update contact" })
    }
  })

  app.delete("/api/contacts/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const ok = await store.deleteContact(userId(req), id)
      if (!ok) return res.status(404).json({ error: "Contact not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete contact" })
    }
  })

  // â€”â€” Reminders â€”â€”
  app.get("/api/reminders", async (req, res) => {
    try {
      const { reminders } = await store.getReminders(userId(req))
      res.json({ reminders })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load reminders" })
    }
  })

  app.post("/api/reminders", async (req, res) => {
    const { contactName, reason, dueDate, done, customReason, syncToCalendar } = req.body || {}
    if (!contactName || typeof contactName !== "string" || !contactName.trim()) {
      return res.status(400).json({ error: "Contact name is required" })
    }
    try {
      const uid = userId(req)
      let { reminder } = await store.createReminder(uid, {
        contactName,
        reason,
        dueDate,
        done,
        customReason,
      })
      const shouldSync = syncToCalendar !== false
      if (shouldSync && reminder.dueDate) {
        try {
          reminder = await syncReminderCreate(uid, reminder)
        } catch (e) {
          console.warn("Google Calendar sync failed on create:", e.message)
        }
      }
      res.status(201).json({ reminder })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to save reminder" })
    }
  })

  app.patch("/api/reminders/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const uid = userId(req)
      const { reminders } = await store.getReminders(uid)
      const prev = reminders.find((r) => r.id === id)
      const out = await store.patchReminder(uid, id, req.body || {})
      if (out == null) return res.status(404).json({ error: "Reminder not found" })
      let reminder = out.reminder
      try {
        reminder = await syncReminderUpdate(uid, prev, reminder)
      } catch (e) {
        console.warn("Google Calendar sync failed on update:", e.message)
      }
      res.json({ reminder })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to update reminder" })
    }
  })

  app.delete("/api/reminders/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const uid = userId(req)
      const { reminders } = await store.getReminders(uid)
      const prev = reminders.find((r) => r.id === id)
      try {
        if (prev) await syncReminderDelete(uid, prev)
      } catch (e) {
        console.warn("Google Calendar sync failed on delete:", e.message)
      }
      const ok = await store.deleteReminder(uid, id)
      if (!ok) return res.status(404).json({ error: "Reminder not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete reminder" })
    }
  })

  app.post("/api/reminders/:id/sync-calendar", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    if (!googleCal.isConfigured()) {
      return res.status(503).json({ error: "Google Calendar is not configured on the server" })
    }
    const uid = userId(req)
    const refreshToken = await store.getGoogleRefreshToken(uid)
    if (!refreshToken) {
      return res.status(400).json({ error: "Connect Google Calendar first" })
    }
    try {
      const { reminders } = await store.getReminders(uid)
      const reminder = reminders.find((r) => r.id === id)
      if (!reminder) return res.status(404).json({ error: "Reminder not found" })
      if (!reminder.dueDate) {
        return res.status(400).json({ error: "Set a due date before adding to Google Calendar" })
      }
      let updated = reminder
      if (reminder.googleEventId) {
        await googleCal.updateReminderEvent(refreshToken, reminder.googleEventId, reminder)
      } else {
        updated = await syncReminderCreate(uid, reminder)
      }
      res.json({ reminder: updated })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Failed to sync reminder to Google Calendar" })
    }
  })

  // â€”â€” Applications â€”â€”
  app.get("/api/applications", async (req, res) => {
    try {
      const { applications } = await store.getApplications(userId(req))
      res.json({ applications })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load applications" })
    }
  })

  app.post("/api/applications", async (req, res) => {
    const body = req.body || {}
    try {
      const out = await store.createApplication(userId(req), {
        company: body.company,
        role: body.role,
        url: normalizeHttpUrl(body.url),
        notes: body.notes,
        status: body.status,
        source: body.source,
      })
      res.status(201).json(out)
    } catch (e) {
      if (e.message === "empty") {
        return res.status(400).json({ error: "Add a company, role, or application link." })
      }
      console.error(e)
      res.status(500).json({ error: "Failed to save application" })
    }
  })

  // Live postings from public Greenhouse / Lever / Ashby boards, or a Workday careers URL.
  app.get("/api/jobs/search", async (req, res) => {
    const company = typeof req.query.company === "string" ? req.query.company.trim() : ""
    const query = typeof req.query.q === "string" ? req.query.q.trim() : ""
    const workdayUrl = typeof req.query.workdayUrl === "string" ? req.query.workdayUrl.trim() : ""
    if (!company && !workdayUrl) {
      return res.status(400).json({ error: "Enter a company name or a Workday careers URL." })
    }
    try {
      res.json(await searchJobs({ company, query, workdayUrl }))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Job search failed" })
    }
  })

  // Answers the browser extension types into application forms.
  app.get("/api/autofill/profile", async (req, res) => {
    try {
      const uid = userId(req)
      const { profile } = await store.getProfile(uid)
      let email = ""
      if (USE_MONGO) {
        const user = await store.findUserById(uid)
        email = user?.email || ""
      }
      res.json({ autofill: withAutofillDefaults(profile?.autofill, { name: profile?.name, email }) })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load autofill profile" })
    }
  })

  /**
   * The extension reports what it filled. Nothing is ever submitted automatically:
   * a filled application waits for the user's review, and written questions create a reminder.
   */
  app.post("/api/applications/:id/fill-report", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    const body = req.body || {}
    const questions = fillQuestions(body.questions)
    try {
      const uid = userId(req)
      const { applications } = await store.getApplications(uid)
      const prev = applications.find((a) => a.id === id)
      if (!prev) return res.status(404).json({ error: "Application not found" })

      let patch
      if (body.submitted) {
        patch = { status: "completed", fillStatus: "reviewed", fillQuestions: [] }
      } else if (body.reviewed) {
        patch = { fillStatus: "reviewed", fillQuestions: [] }
      } else if (questions.length) {
        patch = { fillStatus: "needs_input", fillQuestions: questions }
      } else {
        patch = { fillStatus: "needs_review", fillQuestions: [] }
      }
      const out = await store.patchApplication(uid, id, patch)

      // Ping once per application when it first needs written answers.
      let reminder = null
      if (patch.fillStatus === "needs_input" && prev.fillStatus !== "needs_input") {
        const what = [prev.role, prev.company].filter(Boolean).join(" at ") || "an application"
        const text = `Answer ${questions.length} written question${questions.length === 1 ? "" : "s"} for ${what}`
        ;({ reminder } = await store.createReminder(uid, {
          contactName: prev.company || prev.role || "Application",
          reason: text,
          customReason: text,
          dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.localDate || ""))
            ? body.localDate
            : new Date().toISOString().slice(0, 10),
        }))
      }
      res.json({ ...out, reminder })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to save autofill result" })
    }
  })

  app.post("/api/applications/suggest", async (req, res) => {
    try {
      const uid = userId(req)
      const [{ applications }, { contacts }, { profile }, resumeOut] = await Promise.all([
        store.getApplications(uid),
        store.getContacts(uid),
        store.getProfile(uid),
        store.getFullResume(uid),
      ])
      const resumeText = resumeOut?.resume?.text || ""
      const ctx = {
        careerGoals: profile?.careerGoals || "",
        resumeText,
        contacts: contacts || [],
        existing: applications || [],
        userName: profile?.name || "",
      }

      if (!anthropic) {
        return res.json({
          suggestions: fallbackApplicationSuggestions(ctx),
          source: "fallback",
        })
      }

      const message = await anthropic.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 1600,
        messages: [{ role: "user", content: buildApplicationSuggestPrompt(ctx) }],
      })
      const text = extractAssistantText(message.content)
      const suggestions = parseApplicationSuggestionsJson(text)
      res.json({ suggestions, source: "ai" })
    } catch (err) {
      console.error(err)
      try {
        const uid = userId(req)
        const [{ applications }, { contacts }, { profile }] = await Promise.all([
          store.getApplications(uid),
          store.getContacts(uid),
          store.getProfile(uid),
        ])
        res.json({
          suggestions: fallbackApplicationSuggestions({
            careerGoals: profile?.careerGoals || "",
            contacts: contacts || [],
            existing: applications || [],
          }),
          source: "fallback",
          warning: "AI suggestions were unavailable, so these are based on your contacts and goals.",
        })
      } catch (e) {
        const msg = formatAnthropicError(err)
        res.status(500).json({ error: msg || "Failed to suggest applications" })
      }
    }
  })

  app.patch("/api/applications/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    const body = req.body || {}
    const patch = { ...body }
    if (body.url !== undefined) patch.url = normalizeHttpUrl(body.url)
    try {
      const out = await store.patchApplication(userId(req), id, patch)
      if (!out) return res.status(404).json({ error: "Application not found" })
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to update application" })
    }
  })

  app.post("/api/applications/sync/email", async (req, res) => {
    if (!googleCal.isConfigured()) {
      return res.status(503).json({ error: "Google is not configured on the server." })
    }
    const refreshToken = await store.getGoogleRefreshToken(userId(req))
    if (!refreshToken) {
      return res.status(400).json({
        error: "Connect Google in Settings to sync application updates from Gmail.",
        needsGoogle: true,
      })
    }
    const dryRun = req.body?.dryRun !== false
    try {
      const result = await applicationSync.syncApplicationsFromEmail(store, userId(req), refreshToken, { dryRun })
      res.json(result)
    } catch (e) {
      console.error(e)
      const msg = String(e.message || "")
      if (/insufficient|permission|403|scope/i.test(msg)) {
        return res.status(403).json({
          error: "Gmail read access is required. Disconnect Google in Settings and connect again to grant inbox read.",
          needsReconnect: true,
        })
      }
      res.status(500).json({ error: msg || "Email sync failed" })
    }
  })

  app.post("/api/applications/sync/email/apply", async (req, res) => {
    try {
      const updates = req.body?.updates
      const imports = req.body?.imports
      const result = await applicationSync.applyEmailSyncUpdates(store, userId(req), updates, imports)
      res.json(result)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Failed to apply email sync" })
    }
  })

  app.post("/api/applications/sync/portal", async (req, res) => {
    try {
      const out = await applicationSync.applyPortalSync(store, userId(req), req.body || {})
      if (!out) return res.status(404).json({ error: "Application not found" })
      res.json({ application: out })
    } catch (e) {
      console.error(e)
      res.status(400).json({ error: e.message || "Portal sync failed" })
    }
  })

  app.patch("/api/applications/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    const body = req.body || {}
    const patch = { ...body }
    if (body.url !== undefined) patch.url = normalizeHttpUrl(body.url)
    try {
      const out = await store.patchApplication(userId(req), id, patch)
      if (!out) return res.status(404).json({ error: "Application not found" })
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to update application" })
    }
  })

  app.delete("/api/applications/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const ok = await store.deleteApplication(userId(req), id)
      if (!ok) return res.status(404).json({ error: "Application not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete application" })
    }
  })

  // â€”â€” Google Calendar / Gmail connect â€”â€”
  app.get("/api/google/status", async (req, res) => {
    try {
      const status = await store.getGoogleCalendarStatus(userId(req))
      const scan = status.connected ? await store.getGmailScan(userId(req)) : null
      res.json({
        ...status,
        gmailScan: {
          enabled: Boolean(scan?.enabled),
          importContacts: Boolean(scan?.importContacts),
          lastScanAt: scan?.lastScanAt || "",
        },
        configured: googleCal.isConfigured(),
        redirectUri: process.env.GOOGLE_REDIRECT_URI || null,
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load Google Calendar status" })
    }
  })

  app.get("/api/google/auth", (req, res) => {
    if (!googleCal.isConfigured()) {
      return res.status(503).json({ error: "Google is not configured on the server" })
    }
    try {
      const returnTo = ["compose", "settings", "gmailscan", "gmailcontacts", "applications"].includes(
        req.query.returnTo
      )
        ? req.query.returnTo
        : "reminders"
      res.redirect(googleCal.getAuthUrl(returnTo))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to start Google sign-in" })
    }
  })

  app.get("/api/google/callback", async (req, res) => {
    const origin = appOrigin(req)
    const returnPage = ["compose", "settings", "gmailcontacts", "applications"].includes(req.query.state)
      ? req.query.state
      : "reminders"
    const fail = (msg) =>
      res.redirect(`${origin}/?google=error&page=${returnPage}&message=${encodeURIComponent(msg)}`)

    if (!req.session?.userId) return fail("Sign in to GhostBuster first, then connect Google")
    if (!googleCal.isConfigured()) return fail("Google is not configured")
    const code = typeof req.query.code === "string" ? req.query.code : ""
    if (!code) return fail("Google sign-in was cancelled or failed")

    try {
      const tokens = await googleCal.exchangeCode(code)
      await store.saveGoogleCalendarTokens(req.session.userId, tokens)
      if (req.query.state === "gmailscan") {
        // The user can untick Gmail access on Google's consent screen; only turn scanning on if granted.
        if (!String(tokens.scope || "").includes("gmail.readonly")) {
          return fail("Gmail read access wasn't granted, so follow-up reminders stay off")
        }
        await store.setGmailScan(req.session.userId, { enabled: true, readGranted: true, lastScanAt: "" })
        return res.redirect(`${origin}/?google=connected&page=gmailscan`)
      }
      if (req.query.state === "gmailcontacts") {
        if (!String(tokens.scope || "").includes("gmail.readonly")) {
          return fail("Gmail read access wasn't granted, so contacts can't be added from Gmail")
        }
        await store.setGmailScan(req.session.userId, { importContacts: true, readGranted: true, lastScanAt: "" })
        return res.redirect(`${origin}/?google=connected&page=gmailcontacts`)
      }
      res.redirect(`${origin}/?google=connected&page=${returnPage}`)
    } catch (e) {
      console.error(e)
      fail(e.message || "Failed to connect Google account")
    }
  })

  app.delete("/api/google/disconnect", async (req, res) => {
    try {
      const ok = await store.clearGoogleCalendar(userId(req))
      if (!ok) return res.status(404).json({ error: "Google account was not connected" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to disconnect Google account" })
    }
  })

  // â€”â€” Gmail follow-up reminders â€”â€”
  // Scans recent mail for recruiter threads waiting on a reply or a follow-up and adds reminders.
  // auto: true is the background scan on app load; it runs at most every GMAIL_AUTO_SCAN_HOURS.
  const GMAIL_AUTO_SCAN_HOURS = 12
  const gmailScansRunning = new Map() // userId -> promise of the running scan's { status, body }

  app.post("/api/gmail/scan-followups", async (req, res) => {
    const id = userId(req)
    const scan = await store.getGmailScan(id)
    const anyOn = Boolean(scan?.enabled || scan?.importContacts)
    if (!anyOn && req.body?.auto) return res.json({ skipped: true, created: 0 })
    if (!anyOn) return res.status(400).json({ error: "Turn on Gmail follow-up reminders first", needsPermission: true })
    const refreshToken = await store.getGoogleRefreshToken(id)
    if (!refreshToken) return res.status(400).json({ error: "Connect Google first", needsPermission: true })

    const auto = Boolean(req.body?.auto)
    const last = Date.parse(scan.lastScanAt || "") || 0
    if (auto && Date.now() - last < GMAIL_AUTO_SCAN_HOURS * 3600 * 1000) {
      return res.json({ skipped: true, created: 0, lastScanAt: scan.lastScanAt })
    }

    // A scan is already running for this user (e.g. the background scan right after granting access):
    // the background caller skips; a manual "Scan now" waits for it and gets its result.
    if (gmailScansRunning.has(id)) {
      if (auto) return res.json({ skipped: true, created: 0, running: true })
      const out = await gmailScansRunning.get(id)
      return res.status(out.status).json(out.body)
    }
    const ok = (body) => ({ status: 200, body })
    const fail = (status, body) => ({ status, body })
    const run = (async () => {
      const localDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.localDate || "")
        ? req.body.localDate
        : new Date().toISOString().slice(0, 10)

      try {
        // Contacts first, so new follow-up reminders can use their names.
        let contactsAdded = []
        let contactSuggestions = 0
        let contactsRenamed = 0
        if (scan.importContacts && anthropic) {
          const out = await gmailContacts.importContacts({ refreshToken, store, uid: id, anthropic })
          contactsAdded = out.added
          contactSuggestions = out.suggested
          contactsRenamed = out.renamed || 0
          if (contactsAdded.length) {
            await store.setGmailScan(id, {
              lastImport: { at: new Date().toISOString(), contactIds: contactsAdded.map((c) => c.id) },
            })
          }
        }
        if (!scan.enabled) {
          if (contactsAdded.length || contactsRenamed) markUserDataChanged(id)
          const lastScanAt = new Date().toISOString()
          await store.setGmailScan(id, { lastScanAt })
          return ok({ created: 0, contactsAdded: contactsAdded.length, contactSuggestions, contactsRenamed, lastScanAt })
        }

        const { contacts } = await store.getContacts(id)
        const found = await gmailFollowups.findFollowUps(refreshToken, { contacts })
        const existing = await store.gmailReminderKeys(id)
        const seenKeys = new Set(existing.map((r) => r.gmailKey))
        // One open reminder per thread; new activity after it's done can create a fresh one.
        const openThreads = new Set(existing.filter((r) => !r.done).map((r) => r.gmailThreadId))

        let created = 0
        for (const f of found) {
          if (seenKeys.has(f.key) || openThreads.has(f.threadId)) continue
          await store.createReminder(id, {
            contactName: f.name,
            reason: f.kind === "reply" ? `Reply to "${f.subject}"` : `Follow up on "${f.subject}"`,
            dueDate: localDate,
            done: false,
            customReason: "",
            gmailThreadId: f.threadId,
            gmailKey: f.key,
          })
          openThreads.add(f.threadId)
          created++
        }
        if (created || contactsAdded.length || contactsRenamed) markUserDataChanged(id)
        const lastScanAt = new Date().toISOString()
        await store.setGmailScan(id, { lastScanAt })
        return ok({ created, found: found.length, contactsAdded: contactsAdded.length, contactSuggestions, contactsRenamed, lastScanAt })
      } catch (e) {
        if (gmailFollowups.isQuotaError(e)) {
          return fail(429, { error: "Gmail is limiting how fast GhostBuster can read right now. Try again in a minute." })
        }
        if (gmailFollowups.isPermissionError(e) || /invalid_grant/i.test(e?.message || "")) {
          await store.setGmailScan(id, { enabled: false, importContacts: false, readGranted: false })
          return fail(403, { error: "GhostBuster no longer has Gmail read access. Turn Gmail features on again in Settings.", needsPermission: true })
        }
        console.error("Gmail scan failed:", e)
        // Say why, so a failing scan can be diagnosed without server logs.
        const detail = formatAnthropicError(e) || e?.message || ""
        return fail(500, { error: `Couldn't scan Gmail${detail ? `: ${String(detail).slice(0, 200)}` : ""}` })
      }
    })()
    gmailScansRunning.set(id, run)
    try {
      const out = await run
      res.status(out.status).json(out.body)
    } finally {
      gmailScansRunning.delete(id)
    }
  })

  app.delete("/api/gmail/scan-followups", async (req, res) => {
    await store.setGmailScan(userId(req), { enabled: false })
    res.status(204).end()
  })

  // —— Contacts from Gmail (gmailContacts.js) ——
  // Adds people you have two-way work/school conversations with. Turning it on needs Gmail read access;
  // without it the client sends the user to /api/google/auth?returnTo=gmailcontacts.
  app.patch("/api/gmail/contact-import", async (req, res) => {
    try {
      const id = userId(req)
      const enabled = Boolean(req.body?.enabled)
      if (!enabled) {
        await store.setGmailScan(id, { importContacts: false })
        return res.json({ importContacts: false })
      }
      if (!anthropic) return res.status(503).json({ error: "Adding contacts from Gmail requires ANTHROPIC_API_KEY on the server" })
      const scan = await store.getGmailScan(id)
      const refreshToken = await store.getGoogleRefreshToken(id)
      if (!refreshToken || !(scan?.enabled || scan?.readGranted)) {
        return res.status(400).json({ needsPermission: true, authUrl: "/api/google/auth?returnTo=gmailcontacts" })
      }
      await store.setGmailScan(id, { importContacts: true, lastScanAt: "" })
      res.json({ importContacts: true })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Couldn't update the setting" })
    }
  })

  app.get("/api/gmail/contact-suggestions", async (req, res) => {
    try {
      const scan = await store.getGmailScan(userId(req))
      const suggestions = await store.getGmailContactSuggestions(userId(req))
      res.json({ suggestions, lastImport: scan?.lastImport || null })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Couldn't load suggestions" })
    }
  })

  app.post("/api/gmail/contact-suggestions/:email/add", async (req, res) => {
    try {
      const id = userId(req)
      const s = await store.takeGmailContactSuggestion(id, req.params.email)
      if (!s) return res.status(404).json({ error: "Suggestion not found" })
      const { contact } = await store.createContact(id, {
        name: s.name || s.email,
        email: s.email,
        company: s.company,
        role: s.role,
        lastContacted: String(s.lastAt || "").slice(0, 10),
        notes: s.reason ? `Added from Gmail: ${s.reason}` : "Added from Gmail",
        source: "gmail",
      })
      await store.setGmailContactState(id, [{ email: s.email, status: "added", updatedAt: new Date().toISOString() }])
      markUserDataChanged(id)
      res.status(201).json({ contact })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Couldn't add contact" })
    }
  })

  app.post("/api/gmail/contact-suggestions/:email/dismiss", async (req, res) => {
    try {
      const id = userId(req)
      await store.takeGmailContactSuggestion(id, req.params.email)
      await store.setGmailContactState(id, [
        { email: String(req.params.email).toLowerCase(), status: "dismissed", updatedAt: new Date().toISOString() },
      ])
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Couldn't dismiss" })
    }
  })

  // Removes the contacts the last scan added. They're marked removed so later scans skip them.
  app.post("/api/gmail/contact-import/undo", async (req, res) => {
    try {
      const id = userId(req)
      const scan = await store.getGmailScan(id)
      const ids = scan?.lastImport?.contactIds || []
      let removed = 0
      for (const cid of ids) if (await store.deleteContact(id, cid)) removed++
      await store.setGmailScan(id, { lastImport: null })
      if (removed) markUserDataChanged(id)
      res.json({ removed })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Couldn't undo" })
    }
  })

  // —— Gmail ——
  app.post("/api/gmail/draft", async (req, res) => {
    if (!googleCal.isConfigured()) {
      return res.status(503).json({ error: "Google is not configured on the server" })
    }
    const refreshToken = await store.getGoogleRefreshToken(userId(req))
    if (!refreshToken) {
      return res.status(400).json({ error: "Connect Google first (Calendar or Gmail uses the same sign-in)" })
    }

    const { to, messageText, subject, body } = req.body || {}
    const recipient = typeof to === "string" ? to.trim() : ""
    if (!recipient) return res.status(400).json({ error: "Recipient email is required" })

    const parsed =
      typeof messageText === "string" && messageText.trim()
        ? gmail.parseComposedEmail(messageText)
        : {
            subject: typeof subject === "string" ? subject.trim() : "",
            body: typeof body === "string" ? body.trim() : "",
          }
    if (!parsed.body) return res.status(400).json({ error: "Message body is required" })

    try {
      const out = await gmail.createDraft(refreshToken, {
        to: recipient,
        subject: parsed.subject || "Networking outreach",
        body: parsed.body,
      })
      res.status(201).json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Failed to save Gmail draft" })
    }
  })

  app.post("/api/gmail/schedule", async (req, res) => {
    if (!googleCal.isConfigured()) {
      return res.status(503).json({ error: "Google is not configured on the server" })
    }
    const uid = userId(req)
    const refreshToken = await store.getGoogleRefreshToken(uid)
    if (!refreshToken) {
      return res.status(400).json({ error: "Connect Google first (Calendar or Gmail uses the same sign-in)" })
    }

    const { to, messageText, sendAt, contactName, subject, body } = req.body || {}
    const recipient = typeof to === "string" ? to.trim() : ""
    if (!recipient) return res.status(400).json({ error: "Recipient email is required" })

    const parsed =
      typeof messageText === "string" && messageText.trim()
        ? gmail.parseComposedEmail(messageText)
        : {
            subject: typeof subject === "string" ? subject.trim() : "",
            body: typeof body === "string" ? body.trim() : "",
          }
    if (!parsed.body) return res.status(400).json({ error: "Message body is required" })
    if (!sendAt) return res.status(400).json({ error: "Schedule date and time are required" })

    try {
      const { scheduled } = await store.createScheduledEmail(uid, {
        to: recipient,
        subject: parsed.subject || "Networking outreach",
        body: parsed.body,
        sendAt,
        contactName,
      })
      processScheduledEmails().catch((e) => console.warn("Schedule processor:", e.message))
      res.status(201).json({ scheduled })
    } catch (e) {
      if (e.message === "future") {
        return res.status(400).json({ error: "Scheduled time must be in the future" })
      }
      console.error(e)
      res.status(500).json({ error: e.message || "Failed to schedule email" })
    }
  })

  // â€”â€” Profile â€”â€”
  app.get("/api/profile", async (req, res) => {
    try {
      const out = await store.getProfile(userId(req))
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load profile" })
    }
  })

  app.patch("/api/profile", async (req, res) => {
    try {
      const out = await store.patchProfile(userId(req), req.body || {})
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to update profile" })
    }
  })

  // â€”â€” RÃ©sumÃ© updates â€”â€”
  app.get("/api/resume-updates", async (req, res) => {
    try {
      const { updates } = await store.getResumeUpdates(userId(req))
      res.json({ updates })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load updates" })
    }
  })

  app.post("/api/resume-updates", async (req, res) => {
    const { title, details, effectiveDate } = req.body || {}
    if (!title || typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ error: "Title is required" })
    }
    const bodyText = typeof details === "string" ? details : ""
    if (!bodyText.trim()) {
      return res.status(400).json({
        error: "Details are required. We match keywords from this text to your contacts.",
      })
    }
    try {
      const uid = userId(req)
      const out = await store.createResumeUpdate(uid, { title, details, effectiveDate })
      const [{ contacts }, { profile }, { buckets }] = await Promise.all([
        store.getContacts(uid),
        store.getProfile(uid),
        store.getResumeBuckets(uid),
      ])
      const relevance = await suggestContactsForUpdateSmart({
        anthropic,
        contacts: contacts || [],
        update: out.update,
        profile: profile || {},
        resumeBuckets: buckets || [],
      })
      res.status(201).json({ update: out.update, relevance })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to save update" })
    }
  })

  app.delete("/api/resume-updates/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const ok = await store.deleteResumeUpdate(userId(req), id)
      if (!ok) return res.status(404).json({ error: "Update not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete update" })
    }
  })

  // â€”â€” Full rÃ©sumÃ© â€”â€”
  app.post("/api/resume-updates/jobs/suggest", async (req, res) => {
    try {
      const uid = userId(req)
      const body = req.body || {}
      const updateId = parseId(body.updateId)
      let update = null

      if (updateId != null) {
        const { updates } = await store.getResumeUpdates(uid)
        update = (updates || []).find((u) => u.id === updateId)
        if (!update) return res.status(404).json({ error: "Update not found" })
      } else {
        const title = typeof body.title === "string" ? body.title.trim() : ""
        const details = typeof body.details === "string" ? body.details.trim() : ""
        if (!title || !details) {
          return res.status(400).json({ error: "Provide updateId or both title and details." })
        }
        update = {
          title,
          details,
          effectiveDate: typeof body.effectiveDate === "string" ? body.effectiveDate.trim() : "",
        }
      }

      const [{ applications }, { contacts }, { profile }, resumeOut] = await Promise.all([
        store.getApplications(uid),
        store.getContacts(uid),
        store.getProfile(uid),
        store.getFullResume(uid),
      ])

      const ctx = {
        update,
        careerGoals: profile?.careerGoals || "",
        resumeText: resumeOut?.resume?.text || "",
        contacts: contacts || [],
        existing: applications || [],
        userName: profile?.name || "",
      }

      if (!anthropic) {
        return res.json({
          suggestions: fallbackResumeUpdateJobSuggestions(ctx),
          source: "fallback",
        })
      }

      const message = await anthropic.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 1600,
        messages: [{ role: "user", content: buildResumeUpdateJobPrompt(ctx) }],
      })
      const text = message.content?.find((b) => b.type === "text")?.text || ""
      const suggestions = parseResumeUpdateJobSuggestionsJson(text)
      res.json({ suggestions, source: "ai" })
    } catch (e) {
      console.error(e)
      const msg = e?.message || ""
      if (
        msg.includes("Invalid suggestions") ||
        msg.includes("Empty response") ||
        msg.includes("did not return JSON")
      ) {
        try {
          const uid = userId(req)
          const body = req.body || {}
          const updateId = parseId(body.updateId)
          let update = null
          if (updateId != null) {
            const { updates } = await store.getResumeUpdates(uid)
            update = (updates || []).find((u) => u.id === updateId)
          } else {
            update = {
              title: String(body.title || "").trim(),
              details: String(body.details || "").trim(),
              effectiveDate: String(body.effectiveDate || "").trim(),
            }
          }
          const [{ applications }, { contacts }, { profile }, resumeOut] = await Promise.all([
            store.getApplications(uid),
            store.getContacts(uid),
            store.getProfile(uid),
            store.getFullResume(uid),
          ])
          return res.json({
            suggestions: fallbackResumeUpdateJobSuggestions({
              update,
              careerGoals: profile?.careerGoals || "",
              resumeText: resumeOut?.resume?.text || "",
              contacts: contacts || [],
              existing: applications || [],
            }),
            source: "fallback",
            warning: "AI suggestions were unavailable — showing search-based matches from your update.",
          })
        } catch (inner) {
          console.error(inner)
        }
      }
      res.status(500).json({ error: msg || "Failed to suggest jobs for this update" })
    }
  })

  app.get("/api/resume-buckets/suggestions", (_req, res) => {
    res.json({ names: SUGGESTED_BUCKET_NAMES })
  })

  app.get("/api/resume-buckets", async (req, res) => {
    try {
      const out = await store.getResumeBuckets(userId(req))
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load rÃ©sumÃ© buckets" })
    }
  })

  app.post("/api/resume-buckets", async (req, res) => {
    const { name } = req.body || {}
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "Bucket name is required" })
    }
    try {
      const out = await store.createResumeBucket(userId(req), { name })
      res.status(201).json(out)
    } catch (e) {
      if (e.message === "duplicate") {
        return res.status(409).json({ error: "A bucket with that name already exists" })
      }
      console.error(e)
      res.status(500).json({ error: "Failed to create bucket" })
    }
  })

  app.patch("/api/resume-buckets/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.patchResumeBucket(userId(req), id, req.body || {})
      if (!out) return res.status(404).json({ error: "Bucket not found" })
      res.json(out)
    } catch (e) {
      if (e.message === "duplicate") {
        return res.status(409).json({ error: "A bucket with that name already exists" })
      }
      console.error(e)
      res.status(500).json({ error: "Failed to update bucket" })
    }
  })

  app.delete("/api/resume-buckets/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const ok = await store.deleteResumeBucket(userId(req), id)
      if (!ok) return res.status(404).json({ error: "Bucket not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete bucket" })
    }
  })

  app.post("/api/resume-buckets/:id/upload", upload.single("file"), async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    if (!req.file) return res.status(400).json({ error: "No file uploaded" })
    try {
      const text = await extractResumeText(req.file.buffer, req.file.originalname)
      if (!text.trim()) {
        return res.status(400).json({ error: "Could not extract text from that file" })
      }
      const out = await store.saveBucketResume(userId(req), id, {
        text,
        fileName: req.file.originalname,
      })
      if (!out) return res.status(404).json({ error: "Bucket not found" })
      // Keep the original so the extension can attach it to applications and emails.
      await store.saveResumeFile(userId(req), id, {
        fileName: req.file.originalname,
        mimeType: req.file.mimetype || "application/octet-stream",
        buffer: req.file.buffer,
      })
      res.status(201).json(out)
    } catch (e) {
      const msg = typeof e.message === "string" ? e.message : "Failed to process file"
      const status = /too large|unsupported|empty/i.test(msg) ? 400 : 500
      if (status === 500) console.error(e)
      res.status(status).json({ error: msg })
    }
  })

  // Original rÃ©sumÃ© files for the extension to attach (data URLs; at most one per bucket).
  app.get("/api/resume-files", async (req, res) => {
    try {
      const files = await store.getResumeFiles(userId(req))
      res.json({
        files: files.map((f) => ({
          bucketId: f.bucketId,
          bucketName: f.bucketName,
          fileName: f.fileName,
          mimeType: f.mimeType,
          dataUrl: `data:${f.mimeType};base64,${f.data.toString("base64")}`,
        })),
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load rÃ©sumÃ© files" })
    }
  })

  app.delete("/api/resume-buckets/:id/resume", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.deleteBucketResume(userId(req), id)
      if (!out) return res.status(404).json({ error: "No rÃ©sumÃ© in this bucket" })
      // The stored file no longer matches this bucket's rÃ©sumÃ©.
      await store.deleteResumeFile(userId(req), id)
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to remove rÃ©sumÃ©" })
    }
  })

  app.post("/api/resume-buckets/:bucketId/versions/:versionId/restore", async (req, res) => {
    const bucketId = parseId(req.params.bucketId)
    const versionId = parseId(req.params.versionId)
    if (bucketId == null || versionId == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.restoreResumeVersion(userId(req), bucketId, versionId)
      if (!out) return res.status(404).json({ error: "Archived version not found" })
      // The stored file no longer matches this bucket's rÃ©sumÃ©.
      await store.deleteResumeFile(userId(req), bucketId)
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to restore rÃ©sumÃ© version" })
    }
  })

  app.delete("/api/resume-buckets/:bucketId/versions/:versionId", async (req, res) => {
    const bucketId = parseId(req.params.bucketId)
    const versionId = parseId(req.params.versionId)
    if (bucketId == null || versionId == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.deleteResumeVersion(userId(req), bucketId, versionId)
      if (!out) return res.status(404).json({ error: "Archived version not found" })
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete archived rÃ©sumÃ©" })
    }
  })

  app.get("/api/resume", async (req, res) => {
    try {
      const out = await store.getFullResume(userId(req))
      res.json(out)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load rÃ©sumÃ©" })
    }
  })

  app.post("/api/resume", async (req, res) => {
    const { text, fileName } = req.body || {}
    if (typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ error: "RÃ©sumÃ© text is required" })
    }
    try {
      const out = await store.saveFullResume(userId(req), { text, fileName })
      res.status(201).json(out)
    } catch (e) {
      if (e.message === "empty") {
        return res.status(400).json({ error: "RÃ©sumÃ© text is required" })
      }
      console.error(e)
      res.status(500).json({ error: "Failed to save rÃ©sumÃ©" })
    }
  })

  app.post("/api/resume/upload", upload.single("file"), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" })
    }
    const bucketId = req.body?.bucketId != null ? Number(req.body.bucketId) : null
    try {
      const text = await extractResumeText(req.file.buffer, req.file.originalname)
      if (!text.trim()) {
        return res.status(400).json({ error: "Could not extract text from that file" })
      }
      const out = await store.saveFullResume(userId(req), {
        text,
        fileName: req.file.originalname,
        bucketId: Number.isFinite(bucketId) ? bucketId : undefined,
      })
      if (out?.resume?.bucketId != null) {
        await store.saveResumeFile(userId(req), out.resume.bucketId, {
          fileName: req.file.originalname,
          mimeType: req.file.mimetype || "application/octet-stream",
          buffer: req.file.buffer,
        })
      }
      res.status(201).json(out)
    } catch (e) {
      const msg = typeof e.message === "string" ? e.message : "Failed to process file"
      const status = /too large|unsupported|empty/i.test(msg) ? 400 : 500
      if (status === 500) console.error(e)
      res.status(status).json({ error: msg })
    }
  })

  app.delete("/api/resume", async (req, res) => {
    try {
      const bucketId = req.query.bucketId != null ? Number(req.query.bucketId) : undefined
      const ok = await store.deleteFullResume(userId(req), {
        bucketId: Number.isFinite(bucketId) ? bucketId : undefined,
      })
      if (ok && Number.isFinite(bucketId)) await store.deleteResumeFile(userId(req), bucketId)
      if (!ok) return res.status(404).json({ error: "No rÃ©sumÃ© on file" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete rÃ©sumÃ©" })
    }
  })

  app.post("/api/resume/suggestions", async (req, res) => {
    if (!anthropic) {
      return res.status(503).json({ error: "AI suggestions require ANTHROPIC_API_KEY on the server" })
    }

    try {
      const uid = userId(req)
      const bucketId = req.body?.bucketId != null ? Number(req.body.bucketId) : null
      const [{ profile }, { buckets }] = await Promise.all([
        store.getProfile(uid),
        store.getResumeBuckets(uid),
      ])
      const careerGoals = typeof profile?.careerGoals === "string" ? profile.careerGoals.trim() : ""
      const bucketList = buckets || []
      const bucket =
        (Number.isFinite(bucketId) ? bucketList.find((b) => b.id === bucketId) : null) ||
        bucketList.find((b) => typeof b.text === "string" && b.text.trim())
      const resumeText = typeof bucket?.text === "string" ? bucket.text.trim() : ""

      if (!careerGoals) {
        return res.status(400).json({
          error: "Add career goals in your profile first (profile icon, top right).",
        })
      }
      if (!resumeText) {
        return res.status(400).json({ error: "Upload your full rÃ©sumÃ© before requesting suggestions." })
      }

      const userName = typeof profile?.name === "string" ? profile.name.trim() : ""
      const prompt = buildPrompt(careerGoals, resumeText, userName)

      const message = await anthropic.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 2500,
        messages: [{ role: "user", content: prompt }],
      })

      const text = extractAssistantText(message.content)
      const suggestions = parseSuggestionsJson(text)
      if (suggestions.length === 0) {
        return res.status(502).json({ error: "No suggestions returned. Try again." })
      }

      res.json({ suggestions })
    } catch (err) {
      console.error(err)
      const msg = formatAnthropicError(err)
      const lowCredits =
        /credit balance|billing|Plans & Billing/i.test(msg) || /too low to access/i.test(msg)
      const status = lowCredits ? 402 : err?.status >= 400 ? err.status : 500
      const body =
        status === 500 && /JSON|format|Empty response/i.test(msg)
          ? "Could not parse AI suggestions. Try again."
          : msg || "Failed to generate suggestions"
      res.status(status).json({ error: body })
    }
  })

  app.post("/api/resume/ats-text", async (req, res) => {
    try {
      const uid = userId(req)
      const bucketId = req.body?.bucketId != null ? Number(req.body.bucketId) : null
      const versionId = req.body?.versionId != null ? Number(req.body.versionId) : null
      const pasted = typeof req.body?.text === "string" ? req.body.text.trim() : ""

      const [{ profile }, { buckets }] = await Promise.all([
        store.getProfile(uid),
        store.getResumeBuckets(uid),
      ])
      const bucketList = buckets || []
      const bucket =
        (Number.isFinite(bucketId) ? bucketList.find((b) => b.id === bucketId) : null) ||
        bucketList.find((b) => typeof b.text === "string" && b.text.trim())

      let resumeText = pasted
      if (!resumeText && bucket && Number.isFinite(versionId)) {
        const version = (bucket.versions || []).find((v) => v.id === versionId)
        resumeText = typeof version?.text === "string" ? version.text.trim() : ""
      }
      if (!resumeText) {
        resumeText = typeof bucket?.text === "string" ? bucket.text.trim() : ""
      }
      if (!resumeText) {
        return res.status(400).json({ error: "Upload a rÃ©sumÃ© first, then export a .txt for Workday or other ATS." })
      }

      if (!anthropic) {
        return res.json({ text: resumeText, source: "original" })
      }

      const userName = typeof profile?.name === "string" ? profile.name.trim() : ""
      const message = await anthropic.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 4500,
        messages: [{ role: "user", content: buildAtsPrompt(resumeText, userName) }],
      })
      const formatted = parseAtsResponse(extractAssistantText(message.content))
      if (!formatted) {
        return res.json({ text: resumeText, source: "original", warning: "AI returned empty text." })
      }
      res.json({ text: formatted, source: "ai" })
    } catch (err) {
      console.error(err)
      const msg = formatAnthropicError(err)
      const lowCredits =
        /credit balance|billing|Plans & Billing/i.test(msg) || /too low to access/i.test(msg)
      const status = lowCredits ? 402 : err?.status >= 400 ? err.status : 500
      res.status(status).json({ error: msg || "Failed to format rÃ©sumÃ© for ATS" })
    }
  })

  // â€”â€” Outreach logs â€”â€”
  app.get("/api/outreach-logs", async (req, res) => {
    try {
      const q = req.query.contactId
      const contactId = q !== undefined && q !== "" ? q : undefined
      const { logs } = await store.getOutreachLogs(userId(req), contactId)
      res.json({ logs })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load outreach logs" })
    }
  })

  app.post("/api/outreach-logs", async (req, res) => {
    try {
      const out = await store.createOutreachLog(userId(req), req.body || {})
      if (out === null) return res.status(404).json({ error: "Contact not found" })
      res.status(201).json(out)
    } catch (e) {
      if (e.message === "contactId") {
        return res.status(400).json({ error: "Valid contactId is required" })
      }
      if (e.message === "contactedAt") {
        return res.status(400).json({ error: "contactedAt date is required" })
      }
      console.error(e)
      res.status(500).json({ error: "Failed to save outreach log" })
    }
  })

  app.delete("/api/outreach-logs/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const ok = await store.deleteOutreachLog(userId(req), id)
      if (!ok) return res.status(404).json({ error: "Log not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete log" })
    }
  })

  // â€”â€” Ghostwriter (live meeting notes) â€”â€”
  function toGhostwriterPayload(out) {
    if (!out) return null
    if (out.ghostIts) return { ghostwriters: out.ghostIts }
    if (out.ghostIt) return { ghostwriter: out.ghostIt }
    return out
  }

  app.get("/api/ghostwriter", async (req, res) => {
    try {
      const out = await store.getGhostIts(userId(req))
      res.json(toGhostwriterPayload(out))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load Ghostwriter notes" })
    }
  })

  app.get("/api/ghostwriter/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.getGhostIt(userId(req), id)
      if (!out) return res.status(404).json({ error: "Ghostwriter note not found" })
      res.json(toGhostwriterPayload(out))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load Ghostwriter note" })
    }
  })

  app.post("/api/ghostwriter", async (req, res) => {
    try {
      const out = await store.createGhostIt(userId(req), req.body || {})
      res.status(201).json(toGhostwriterPayload(out))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to create Ghostwriter note" })
    }
  })

  app.patch("/api/ghostwriter/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const out = await store.patchGhostIt(userId(req), id, req.body || {})
      if (!out) return res.status(404).json({ error: "Ghostwriter note not found" })
      res.json(toGhostwriterPayload(out))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to update Ghostwriter note" })
    }
  })

  app.delete("/api/ghostwriter/:id", async (req, res) => {
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const ok = await store.deleteGhostIt(userId(req), id)
      if (!ok) return res.status(404).json({ error: "Ghostwriter note not found" })
      res.status(204).end()
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to delete Ghostwriter note" })
    }
  })

  app.post("/api/ghostwriter/:id/summarize", async (req, res) => {
    if (!anthropic) {
      return res.status(503).json({ error: "AI summary requires ANTHROPIC_API_KEY on the server" })
    }
    const id = parseId(req.params.id)
    if (id == null) return res.status(400).json({ error: "Invalid id" })
    try {
      const uid = userId(req)
      const existing = await store.getGhostIt(uid, id)
      if (!existing) return res.status(404).json({ error: "Ghostwriter note not found" })

      let ghostIt = existing.ghostIt
      if (Array.isArray(req.body?.segments)) {
        const patched = await store.patchGhostIt(uid, id, {
          segments: req.body.segments,
          status: "completed",
          endedAt: new Date().toISOString(),
        })
        ghostIt = patched?.ghostIt || ghostIt
      } else if (ghostIt.status === "recording") {
        const patched = await store.patchGhostIt(uid, id, {
          status: "completed",
          endedAt: new Date().toISOString(),
        })
        ghostIt = patched?.ghostIt || ghostIt
      }

      if (!ghostIt.segments?.length) {
        return res.status(400).json({ error: "Add some live notes before generating a summary" })
      }

      const prompt = buildGhostItSummaryPrompt(ghostIt)
      const message = await anthropic.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 1500,
        messages: [{ role: "user", content: prompt }],
      })
      const text = extractAssistantText(message.content)
      const summary = parseGhostItSummaryJson(text)
      if (!summary || !summary.overview) {
        return res.status(502).json({ error: "Could not parse AI summary. Try again." })
      }

      const out = await store.patchGhostIt(uid, id, { summary, status: "completed" })
      res.json(toGhostwriterPayload(out))
    } catch (err) {
      console.error(err)
      const msg = formatAnthropicError(err)
      const lowCredits =
        /credit balance|billing|Plans & Billing/i.test(msg) || /too low to access/i.test(msg)
      const status = lowCredits ? 402 : err?.status >= 400 ? err.status : 500
      res.status(status).json({ error: msg || "Failed to summarize Ghostwriter note" })
    }
  })

  // â€”â€” Admin: AI metrics (latency, cost, cache hits, errors) â€”â€”
  app.get("/api/admin/ai-metrics", async (req, res) => {
    try {
      if (!USE_MONGO) return res.status(404).json({ error: "AI metrics need MongoDB" })
      const user = await store.findUserById(userId(req))
      if (!user || !isAdminEmail(user.email)) return res.status(403).json({ error: "Admins only" })
      const days = Math.min(30, Math.max(1, Number(req.query.days) || 7))
      const since = new Date(Date.now() - days * 86400000)
      const filter = { createdAt: { $gte: since } }
      if (req.query.includeDemo !== "1") filter.demo = { $ne: true }
      const rows = await getDb()
        .collection("aiCalls")
        .find(filter, { projection: { _id: 0 } })
        .sort({ createdAt: 1 })
        .limit(50000)
        .toArray()
      res.json({ days, since: since.toISOString(), ...aiLog.buildMetrics(rows) })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: "Failed to load AI metrics" })
    }
  })

  // Feature route modules (routes/*.js): Opportunity Radar, contact memory, conversations, promises, …
  require("./routes").register(app, {
    store: new Proxy({}, { get: (_t, k) => store[k] }), // follows the active store if it falls back to files
    anthropic,
    CLAUDE_MODEL,
    userId,
    markUserDataChanged,
    getDb,
    useMongo: () => USE_MONGO,
    AI_ROUTES,
    formatAnthropicError,
    extractAssistantText,
  })

  // â€”â€” People Finder (suggests people to contact from the public web; LinkedIn excluded) â€”â€”
  app.post("/api/people/find", async (req, res) => {
    if (!anthropic) {
      return res.status(503).json({ error: "People Finder requires ANTHROPIC_API_KEY on the server" })
    }
    try {
      const out = await findPeople({ anthropic, model: CLAUDE_MODEL, store, uid: userId(req), body: req.body })
      res.json({ people: out.people, searched: out.searched, note: out.note })
    } catch (err) {
      if (err?.status === 400 || err?.status === 422) return res.status(err.status).json({ error: err.message })
      console.error(err)
      const msg = formatAnthropicError(err)
      const lowCredits =
        /credit balance|billing|Plans & Billing/i.test(msg) || /too low to access/i.test(msg)
      const status = lowCredits ? 402 : err?.status >= 400 ? err.status : 500
      res.status(status).json({ error: msg || "People search failed. Try again." })
    }
  })

  // â€”â€” Ask GhostBuster (answers from the user's own records) â€”â€”
  app.post("/api/ask", async (req, res) => {
    if (!anthropic) {
      return res.status(503).json({ error: "Ask GhostBuster requires ANTHROPIC_API_KEY on the server" })
    }
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : ""
    if (!question) return res.status(400).json({ error: "Ask a question first" })
    if (question.length > 2000) return res.status(400).json({ error: "Keep questions under 2,000 characters" })
    try {
      const out = await askGhostBuster({
        anthropic,
        model: CLAUDE_MODEL,
        store,
        uid: userId(req),
        question,
        history: req.body?.history,
        extractText: extractAssistantText,
      })
      res.json({ answer: out.answer, sources: out.sources })
    } catch (err) {
      console.error(err)
      const msg = formatAnthropicError(err)
      const lowCredits =
        /credit balance|billing|Plans & Billing/i.test(msg) || /too low to access/i.test(msg)
      const status = lowCredits ? 402 : err?.status >= 400 ? err.status : 500
      res.status(status).json({ error: msg || "Ask GhostBuster failed. Try again." })
    }
  })

  // â€”â€” AI compose â€”â€”
  app.post("/compose", async (req, res) => {
    if (!anthropic) {
      return res.status(503).json({ error: "AI compose is not configured (missing ANTHROPIC_API_KEY)" })
    }

    const {
      contactInfo,
      situation,
      tone,
      purpose,
      yourBackground,
      previousCommunication,
      extraContext,
    } = req.body || {}

    if (!situation || typeof situation !== "string" || !situation.trim()) {
      return res.status(400).json({ error: "Situation is required" })
    }

    const toneLine =
      typeof tone === "string" && tone.trim() ? tone.trim() : "Warm & professional (balanced)"

    const purposeRaw = typeof purpose === "string" ? purpose.trim() : ""
    const hasPurpose = purposeRaw.length > 0
    const purposeBlock = hasPurpose
      ? `PRIMARY GOAL â€” The sender filled this in on purpose; the email must pursue it (stay polite, but do not ignore it):

${purposeRaw}

Requirements when PRIMARY GOAL is present:
- The closing paragraph must include a concrete ask, question, or proposed next step that clearly relates to the goal above (not a generic "would love to connect" unless that is literally the goal).
- Reference the goal in the body at least once in plain language (paraphrase is fine) so the reader knows why you are writing.
- Subject line should hint at the same intent when it fits the tone.`
      : "PRIMARY GOAL: Not specified â€” infer one light, appropriate next step from the Situation only."

    const prevRaw = typeof previousCommunication === "string" ? previousCommunication.trim() : ""
    const hasPrev = prevRaw.length > 0
    const lengthHint =
      hasPrev && hasPurpose
        ? "Aim for under 220 words (prior thread + explicit purpose need room)."
        : hasPrev
          ? "Aim for under 200 words so you can naturally reference prior context without sounding rushed."
          : hasPurpose
            ? "Aim for under 180 words so the purpose and ask are clearly stated."
            : "Keep it under 150 words."

    const previousBlock = hasPrev
      ? `Previous communication (paste or detailed notes â€” treat as ground truth only; never invent people, dates, promises, or quotes that are not clearly supported here):

${prevRaw}

How to use this thread in the draft:
- Pull in specific, concrete details: topics they raised, questions left open, advice they gave, dates or deadlines they mentioned, how they signed off, anything they offered or you committed to.
- Use light continuity cues where natural ("Thanks again forâ€¦", "Following up onâ€¦", "As you mentioned aboutâ€¦") â€” do not rehash the whole history.
- Where the prior thread suggests formality vs casualness, blend it sensibly with the user's chosen Tone (below); prefer the chosen Tone if they conflict slightly.
- Prioritize the 1â€“3 details most relevant to the current Situation.`
      : `Previous communication: None provided â€” write the email without assuming a prior email thread (still use Contact info and Extra context).`

    const prompt = `You are a networking assistant helping someone write a professional outreach message.

Contact info: ${contactInfo || "No specific contact selected"}
Situation: ${situation}
Desired tone: ${toneLine}
${purposeBlock}
My background: ${yourBackground || "Not provided"}
Extra context: ${extraContext || "None"}

${previousBlock}

Write a concise, human networking email for this situation.
- Apply "${toneLine}" consistently in both the subject line and body: formality, warmth, energy, and sentence length should match that tone.
${
  hasPurpose
    ? `- The PRIMARY GOAL section is binding: after drafting, verify the last paragraph would make sense to someone who only read that goal â€” they should see you asked for that outcome.\n`
    : ""
}- ${lengthHint}
- Sound genuine, not salesy or template-like
- Do not use em dashes (â€”); use commas, periods, or parentheses instead
- Include a clear subject line
- Format it as:
  Subject: [subject line]
  
  [email body]

Do not add any explanation, just the email.`

    try {
      const message = await anthropic.messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 1000,
        messages: [{ role: "user", content: prompt }],
      })

      const text = extractAssistantText(message.content)
      if (!text) {
        return res.status(502).json({ error: "Empty response from model" })
      }
      res.json({ result: text })
    } catch (err) {
      console.error(err)
      const msg = formatAnthropicError(err)
      const lowCredits =
        /credit balance|billing|Plans & Billing/i.test(msg) || /too low to access/i.test(msg)
      const status = lowCredits ? 402 : err?.status >= 400 ? err.status : 500
      res.status(status).json({ error: msg })
    }
  })

  const frontendDir = path.join(__dirname, "..", "GhostBuster", "dist")
  const hasFrontend = fs.existsSync(path.join(frontendDir, "index.html"))

  app.use((req, res, next) => {
    if (req.path.startsWith("/api") || req.path === "/compose") {
      return res.status(404).json({ error: `Not found: ${req.method} ${req.path}` })
    }
    next()
  })

  if (hasFrontend) {
    app.use(
      express.static(frontendDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith("index.html")) {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")
          }
        },
      })
    )
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next()
      if (req.path.startsWith("/api") || req.path === "/compose") return next()
      res.sendFile(path.join(frontendDir, "index.html"))
    })
  } else {
    app.get("/", (req, res) => {
      res.json({
        status: "GhostBuster API running (no UI build found)",
        hint: "Run: cd GhostBuster && npm run build â€” or visit /api/health",
        storage: USE_MONGO ? "mongodb" : "json-file",
      })
    })
  }

  const HOST = process.env.HOST || "0.0.0.0"
  const server = app.listen(PORT, HOST, () => {
    console.log("GhostBuster API is running â€” keep this terminal open (Ctrl+C to stop).")
    console.log(`  Local:   http://127.0.0.1:${PORT}/`)
    console.log(`  Network: http://localhost:${PORT}/`)
    if (USE_MONGO) {
      console.log("  Data:   MongoDB (", process.env.MONGODB_URI, ")")
    } else {
      console.log("  Data:   JSON file (ghostbuster-server/data/app-data.json)")
    }
    if (!apiKey) console.warn("ANTHROPIC_API_KEY is not set â€” /compose will return 503")
    if (USE_MONGO && !authGoogle.isLoginConfigured()) {
      console.warn("Google login is not configured â€” set GOOGLE_CLIENT_ID/SECRET and GOOGLE_LOGIN_REDIRECT_URI")
    }
    if (USE_MONGO) {
      const cleanupDemos = async () => {
        for (const id of await store.expiredDemoUserIds()) await store.deleteAccount(id)
      }
      setInterval(() => cleanupDemos().catch((e) => console.warn("Demo cleanup:", e.message)), 60 * 60 * 1000)
      cleanupDemos().catch((e) => console.warn("Demo cleanup:", e.message))
    }
    setInterval(() => {
      processScheduledEmails().catch((e) => console.warn("Schedule processor:", e.message))
    }, 60 * 1000)
    processScheduledEmails().catch((e) => console.warn("Schedule processor:", e.message))
  })

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is already in use. Try: lsof -i :${PORT}   or set PORT=3002 in .env`)
    } else {
      console.error(err)
    }
    process.exit(1)
  })
}

start().catch((err) => {
  console.error("Failed to start server:", err)
  process.exit(1)
})
