/** Normalizes the optional profile fields on a contact (tags, industry, relationship type, interests, location, photo). */
const RELATIONSHIP_TYPES = ["Inner circle", "Mentor", "Peer", "Recruiter", "Alumni", "Advisor", "Investor", "Other"]

function cleanList(value, max = 12) {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : []
  const out = []
  const seen = new Set()
  for (const v of raw) {
    const s = String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 40)
    if (!s || seen.has(s.toLowerCase())) continue
    seen.add(s.toLowerCase())
    out.push(s)
    if (out.length >= max) break
  }
  return out
}

function cleanString(value, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : ""
}

function relationshipType(value) {
  const v = cleanString(value)
  return RELATIONSHIP_TYPES.find((t) => t.toLowerCase() === v.toLowerCase()) || ""
}

function cleanPhotoUrl(value) {
  const v = cleanString(value, 2000)
  return /^https?:\/\//i.test(v) ? v : ""
}

const MAX_TAGS = 30
const TAG_CATEGORIES = ["Industry", "Expertise", "Relationship", "Networking Goals", "Interests", "Priority"]

/** Which category a custom tag was typed under: [{ tag, category }]. */
function cleanTagCategories(value) {
  if (!Array.isArray(value)) return []
  return value
    .map((c) => ({ tag: cleanList([c?.tag])[0] || "", category: TAG_CATEGORIES.find((t) => t === c?.category) || "" }))
    .filter((c) => c.tag && c.category)
    .slice(0, MAX_TAGS)
}

const NORMALIZERS = {
  tags: (v) => cleanList(v, MAX_TAGS),
  tagCategories: cleanTagCategories,
  industry: (v) => cleanString(v, 80),
  relationshipType,
  interests: (v) => cleanList(v),
  location: (v) => cleanString(v, 120),
  photoUrl: cleanPhotoUrl,
}

/** All profile fields with defaults (for create). */
function profileFields(body = {}) {
  const out = {}
  for (const [k, fn] of Object.entries(NORMALIZERS)) out[k] = fn(body?.[k])
  return out
}

/** Only the profile fields present in the body (for update). */
function profileFieldUpdates(body = {}) {
  const out = {}
  for (const [k, fn] of Object.entries(NORMALIZERS)) if (body && body[k] !== undefined) out[k] = fn(body[k])
  return out
}

module.exports = { RELATIONSHIP_TYPES, cleanList, profileFields, profileFieldUpdates }
