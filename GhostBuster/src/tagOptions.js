/** Suggested contact tags by category. People can also type their own ("Other"). Labels are unique across categories. */
export const TAG_GROUPS = [
  {
    category: "Industry",
    tags: [
      "Technology", "Software", "Artificial Intelligence", "Cybersecurity", "Finance", "Fintech", "Banking", "Insurance", "Accounting",
      "Venture Capital", "Private Equity", "Consulting", "Healthcare", "Biotech", "Pharmaceuticals", "Education", "Edtech", "Government",
      "Nonprofit", "Law", "Media", "Entertainment", "Gaming", "Advertising", "Retail", "E-commerce", "Consumer Goods", "Hospitality",
      "Food And Beverage", "Real Estate", "Construction", "Manufacturing", "Automotive", "Aerospace", "Transportation", "Logistics",
      "Energy", "Climate Tech", "Agriculture", "Telecommunications",
    ],
  },
  {
    category: "Expertise",
    tags: [
      "Product Management", "Project Management", "Program Management", "Software Engineering", "Data Science", "Data Analytics",
      "Machine Learning", "Cloud Computing", "DevOps", "IT", "UX Design", "UI Design", "Graphic Design", "UX Research",
      "Academic Research", "Marketing", "Brand Strategy", "Content Creation", "Communications", "Public Relations", "Sales",
      "Business Development", "Customer Success", "Operations", "Supply Chain", "Strategy", "Financial Analysis", "Investing",
      "Fundraising", "Human Resources", "Recruiting", "Legal", "Public Policy", "Teaching", "Writing", "Public Speaking",
      "Leadership", "Entrepreneurship",
    ],
  },
  {
    category: "Relationship",
    tags: [
      "Mentor", "Mentee", "Friend", "Family", "Classmate", "Alumni", "Professor", "Advisor", "Colleague", "Former Colleague",
      "Manager", "Former Manager", "Direct Report", "Client", "Former Client", "Vendor", "Business Partner", "Investor", "Founder",
      "Recruiter", "Hiring Manager", "Interviewer", "Referral", "Mutual Connection", "Met At Event", "Online Connection",
    ],
  },
  {
    category: "Networking Goals",
    tags: [
      "Career Growth", "Job Opportunity", "Internship", "Partnership", "Mentorship", "Career Change", "Informational Interview",
      "Referral Request", "Interview Prep", "Resume Feedback", "Industry Insights", "Skill Building", "Collaboration", "Hiring",
      "Finding Clients", "Raising Funding", "Startup Advice", "Speaking Opportunity", "Introductions", "Graduate School",
      "Giving Back",
    ],
  },
  {
    category: "Interests",
    tags: [
      "Travel", "Food", "Cooking", "Coffee", "Fitness", "Running", "Hiking", "Cycling", "Yoga", "Sports", "Basketball", "Soccer",
      "Tennis", "Golf", "Music", "Art", "Photography", "Film", "Theater", "Dance", "Reading", "Podcasts", "Video Games", "Board Games",
      "Chess", "Fashion", "Architecture", "Gardening", "Pets", "Volunteering", "Sustainability", "Personal Finance", "Languages",
      "History", "Science", "Startups",
    ],
  },
  {
    category: "Priority",
    tags: ["High Priority", "Medium Priority", "Low Priority", "Stay Connected", "Reconnect", "Follow Up Soon", "New Connection", "Long Term"],
  },
]

/** Most tags one contact can have, across all categories. Keep in step with ghostbuster-server/contactFields.js. */
export const MAX_TAGS = 30

const same = (a, b) => a.toLowerCase() === b.toLowerCase()
const KNOWN = new Map(TAG_GROUPS.flatMap((g) => g.tags.map((tag) => [tag.toLowerCase(), { tag, category: g.category }])))

/** The suggested spelling when the text matches a suggestion ("mentor" -> "Mentor"), otherwise the text as typed. */
export function canonicalTag(text) {
  const t = String(text || "").replace(/,/g, " ").replace(/\s+/g, " ").trim()
  return KNOWN.get(t.toLowerCase())?.tag || t
}

/** Which dropdown a tag belongs in: where it was typed, else its suggested category, else "" (e.g. from a CSV import). */
export function tagCategory(tag, tagCategories = []) {
  return (tagCategories || []).find((c) => same(c.tag, tag))?.category || KNOWN.get(tag.toLowerCase())?.category || ""
}

/** Remembers categories only for tags that aren't already suggested under that category. */
export function rememberCategories(tags, categoryOf) {
  return tags
    .map((tag) => ({ tag, category: categoryOf(tag) }))
    .filter(({ tag, category }) => category && KNOWN.get(tag.toLowerCase())?.category !== category)
}

/** One category's suggestions, narrowed to what's typed. Matches the start of any word first. */
export function matchTags(category, query, taken = []) {
  const q = String(query || "").trim().toLowerCase()
  const open = (TAG_GROUPS.find((g) => g.category === category)?.tags || []).filter((t) => !taken.some((x) => same(x, t)))
  if (!q) return open
  const best = open.filter((t) => t.toLowerCase().startsWith(q) || t.toLowerCase().includes(` ${q}`))
  return best.length ? best : open.filter((t) => t.toLowerCase().includes(q))
}
