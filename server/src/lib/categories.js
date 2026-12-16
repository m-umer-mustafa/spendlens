// Spending categories. `prototype` is embedded and compared with a merchant
// and its line items when no rule matches; `synonyms` are words people use
// for the category in questions ("eating out" -> Food & Dining).
export const CATEGORIES = [
  {
    name: "Food & Dining",
    color: "#ff9f43",
    prototype: "restaurant cafe fast food burger pizza biryani karahi coffee tea food delivery takeaway lunch dinner",
    synonyms: ["food", "eating out", "restaurant", "restaurants", "dining", "takeaway", "delivery", "lunch", "dinner", "coffee"],
  },
  {
    name: "Groceries",
    color: "#7ee0b5",
    prototype: "supermarket grocery store milk bread eggs vegetables fruit rice flour cooking oil household items",
    synonyms: ["grocery", "groceries", "supermarket", "kitchen"],
  },
  {
    name: "Transport",
    color: "#7cc4ff",
    prototype: "ride hailing taxi fuel petrol station car parking bus metro motorway toll",
    synonyms: ["transport", "rides", "ride", "taxi", "fuel", "petrol", "travel to work", "commute"],
  },
  {
    name: "Shopping",
    color: "#ff8fab",
    prototype: "clothes shoes fashion electronics online shopping store gadgets accessories",
    synonyms: ["shopping", "clothes", "online shopping", "electronics"],
  },
  {
    name: "Bills & Utilities",
    color: "#ffe066",
    prototype: "electricity bill gas bill water bill internet broadband mobile phone recharge utility",
    synonyms: ["bills", "utilities", "electricity", "internet", "gas bill", "phone bill"],
  },
  {
    name: "Subscriptions",
    color: "#b197fc",
    prototype: "monthly subscription streaming music video software cloud storage membership",
    synonyms: ["subscriptions", "subscription", "streaming"],
  },
  {
    name: "Entertainment",
    color: "#ff6b6b",
    prototype: "cinema movie tickets games concert bowling arcade event",
    synonyms: ["entertainment", "fun", "movies", "games"],
  },
  {
    name: "Health",
    color: "#63e6be",
    prototype: "pharmacy medicine doctor clinic hospital lab test gym fitness",
    synonyms: ["health", "medicine", "pharmacy", "doctor", "gym", "medical"],
  },
  {
    name: "Education",
    color: "#74c0fc",
    prototype: "books course tuition university fees stationery online course certification",
    synonyms: ["education", "books", "courses", "course", "learning", "university"],
  },
  {
    name: "Other",
    color: "#ced4da",
    prototype: "miscellaneous other",
    synonyms: ["other", "misc", "miscellaneous"],
  },
];

export const CATEGORY_NAMES = CATEGORIES.map((c) => c.name);

// Well-known merchants (mostly Pakistani) mapped straight to a category.
export const MERCHANT_RULES = [
  [/foodpanda|kfc|mcdonald|burger|pizza|hardee|savour|cafe|coffee|chai|tea|bakery|restaurant|kitchen|grill|biryani|tikka|subway|domino|gloria jean|tim hortons|howdy|ranchers|optp/i, "Food & Dining"],
  [/imtiaz|carrefour|al-?fatah|metro cash|chase up|naheed|greenvalley|green valley|jalal sons|hyperstar|mart|grocer|super ?store|utility store/i, "Groceries"],
  [/careem|uber|indrive|bykea|yango|pso|shell|total ?parco|attock|petrol|fuel|motorway|m-tag|parking|metro bus|\bbus\b|daewoo|faisal movers|skyways|airline|\bpia\b|airblue|serene air/i, "Transport"],
  [/netflix|spotify|youtube premium|amazon prime|disney|apple\.com|icloud|google one|chatgpt|claude|github|canva|adobe|notion/i, "Subscriptions"],
  [/k-?electric|lesco|iesco|fesco|mepco|pesco|sui (northern|southern)|ssgc|sngpl|ptcl|nayatel|stormfiber|jazz|zong|telenor|ufone|water board|wasa/i, "Bills & Utilities"],
  [/daraz|khaadi|sapphire|gul ahmed|outfitters|bata|servis|junaid jamshed|ideas|limelight|breakout|telemart|ishopping|amazon/i, "Shopping"],
  [/cinepax|nueplex|cinema|cinestar|steam|playstation|xbox|bowling|arcade|concert|bookme/i, "Entertainment"],
  [/pharma|d\.? ?watson|dvago|servaid|clinic|hospital|chughtai|lab|shaukat khanum|gym|fitness/i, "Health"],
  [/coursera|udemy|book|liberty books|readings|university|tuition|stationer|educative|leetcode/i, "Education"],
];

export function normaliseMerchant(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9& ]+/g, " ")
    .replace(/\b(pvt|ltd|limited|private|co|store|branch|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function categoryFromRules(merchant) {
  const hit = MERCHANT_RULES.find(([re]) => re.test(merchant));
  return hit ? hit[1] : null;
}
