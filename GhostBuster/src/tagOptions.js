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

const CANONICAL = new Map(TAG_GROUPS.flatMap((g) => g.tags.map((t) => [t.toLowerCase(), t])))

/** The suggested spelling when the text matches a suggestion ("mentor" -> "Mentor"), otherwise the text as typed. */
export function canonicalTag(text) {
  const t = String(text || "").replace(/,/g, " ").replace(/\s+/g, " ").trim()
  return CANONICAL.get(t.toLowerCase()) || t
}

/** Groups narrowed to what's typed. Matches the start of any word first; typing a category name shows that whole category. */
export function matchTags(query, selected = []) {
  const q = String(query || "").trim().toLowerCase()
  const taken = new Set(selected.map((t) => t.toLowerCase()))
  const open = TAG_GROUPS.map((g) => ({ ...g, tags: g.tags.filter((t) => !taken.has(t.toLowerCase())) }))
  if (!q) return open.filter((g) => g.tags.length)
  const starts = (s) => s.toLowerCase().startsWith(q) || s.toLowerCase().includes(` ${q}`)
  const narrow = (test) =>
    open.map((g) => ({ ...g, tags: starts(g.category) ? g.tags : g.tags.filter(test) })).filter((g) => g.tags.length)
  const best = narrow(starts)
  return best.length ? best : narrow((t) => t.toLowerCase().includes(q))
}
