/**
 * Cleans up bank descriptions and sorts spending into categories.
 *
 * Pre-dates the hackathon: ported from the Wingmo check-up (wingmo.app).
 * Changed here: `categorize` returns null when no rule matches, so the
 * merchant can be handed to the on-device model instead of being dumped into
 * "Other".
 *
 * Rules are plain keyword lists tuned for Canada. They're deliberately
 * conservative: anything we're unsure about is left for the model (or you)
 * rather than being guessed into a category that would skew the numbers.
 */

export type CategoryKey =
  | "delivery"
  | "eating_out"
  | "groceries"
  | "transport"
  | "subscriptions"
  | "phone_internet"
  | "shopping"
  | "entertainment"
  | "housing"
  | "health"
  | "fees"
  | "transfers_people"
  | "internal" // credit card payments, transfers between your own accounts, investments
  | "other";

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  delivery: "Food delivery",
  eating_out: "Eating out & coffee",
  groceries: "Groceries",
  transport: "Transit, rides & gas",
  subscriptions: "Subscriptions",
  phone_internet: "Phone & internet",
  shopping: "Shopping",
  entertainment: "Going out & fun",
  housing: "Rent & utilities",
  health: "Health & pharmacy",
  fees: "Bank fees & interest",
  transfers_people: "E-transfers to people",
  internal: "Transfers & card payments",
  other: "Other",
};

// Order matters: the first matching rule wins (e.g. Uber Eats before Uber).
const RULES: [CategoryKey, RegExp][] = [
  // People first: e-transfer descriptions often also say "transfer to".
  ["transfers_people", /e-?transfer|e-?tfr|interac e|etransfer|send money|request money/i],
  ["internal", /payment[\s-]*(thank you|received|recu|merci)|^payment$|pymt|credit card payment|card payment|visa payment|mastercard payment|amex|bill payment.*(visa|mastercard|card)|transfer to|transfer from|tfr|^transfer|own account|wealthsimple|questrade|tfsa|rrsp|fhsa|investment|savings transfer/i],
  ["fees", /monthly fee|service charge|account fee|plan fee|maintenance fee|nsf|overdraft|interest charge|purchase interest|cash advance interest|annual fee|foreign (transaction|exchange|currency)|fx fee|atm fee|non-?network|withdrawal fee|transaction fee|paper statement/i],
  ["delivery", /uber\s*eats|ubereats|doordash|door dash|skipthedishes|skip the dishes|instacart|grubhub|foodora|fantuan/i],
  ["subscriptions", /netflix|spotify|apple\.com\/bill|apple music|itunes|disney|crave|prime video|amazon prime|primevideo|youtube premium|google\s*\*?youtube|youtube music|tidal|deezer|audible|paramount|openai|chatgpt|anthropic|claude\.ai|adobe|canva|microsoft\s*\*?365|xbox|playstation|nintendo|patreon|twitch|onlyfans|dropbox|icloud|google\s*\*?(one|storage)|duolingo|notion|grammarly|nordvpn|expressvpn|tinder|bumble|hinge|strava|peloton/i],
  ["phone_internet", /rogers|bell canada|bell mobility|bell aliant|telus|fido|koodo|virgin (plus|mobile)|freedom mobile|public mobile|chatr|lucky mobile|fizz|videotron|\bshaw\b(?!arma)|cogeco|eastlink|teksavvy|start\.ca/i],
  ["eating_out", /tim hortons|tims|starbucks|second cup|mcdonald|mcdonalds|a&w|a & w|burger king|wendy|subway|harvey|popeyes|kfc|taco bell|chipotle|freshii|pizza|domino|pita pit|mary brown|osmow|chatime|boba|bubble tea|coffee|cafe|caf[eé]|restaurant|sushi|ramen|\bpho\b|shawarma|grill|bistro|diner|bar & grill|pub\b|kitchen|thai|noodle|bakery|dairy queen|baskin|krispy|booster juice|jugo juice|panera|five guys|hero burger|st-hubert|swiss chalet|east side mario|kelseys|montana|boston pizza|the keg/i],
  ["groceries", /loblaw|no frills|nofrills|metro\b|sobeys|food basics|freshco|fresh co|farm boy|zehrs|fortinos|valu-?mart|independent|superstore|real canadian|save-?on-?foods|safeway|iga\b|provigo|maxi\b|longo|t&t|t & t|walmart supercenter|costco|whole foods|nations fresh|galleria|h mart|bulk barn|grocery|supermarket|foodland|co-?op food/i],
  ["transport", /presto|go transit|ttc|oc transpo|stm\b|translink|compass card|grt\b|grand river transit|via rail|uber\b|uber trip|uber \*trip|lyft|taxi|petro-?canada|esso|shell\b|husky|pioneer|ultramar|canadian tire gas|costco gas|gas bar|parking|impark|green p|honk|turo|evo car|communauto|bixi|lime\b|bird\b/i],
  ["housing", /rent\b|landlord|property management|residence|hydro|enbridge|utilities|water bill|toronto hydro|hydro one|alectra|fortis|insurance|tenant/i],
  ["health", /shoppers drug|pharmacy|pharmasave|rexall|london drugs|jean coutu|guardian|dental|dentist|clinic|physio|massage|optometr|lenscrafters|goodlife|fit4less|planet fitness|ymca|gym\b|anytime fitness/i],
  ["entertainment", /cineplex|landmark cinema|ticketmaster|stubhub|eventbrite|steam|steamgames|epic games|riot|lcbo|beer store|saq\b|bc liquor|wine rack|cannabis|ocs\b|bowling|arcade|museum|golf/i],
  ["shopping", /amazon|amzn|walmart|canadian tire|best buy|ikea|winners|marshalls|homesense|h&m|zara|uniqlo|gap\b|old navy|aritzia|lululemon|nike|adidas|sport chek|indigo|chapters|dollarama|shein|temu|aliexpress|etsy|ebay|apple store|staples|sephora|simons|hudson's bay|the bay|roots|urban outfitters|foot locker|structube|wayfair|shopify|paypal/i],
];

/** The rule-based category, or null if no rule knows this merchant. */
export function categorize(description: string, detail = ""): CategoryKey | null {
  const text = `${description} ${detail}`;
  for (const [key, re] of RULES) if (re.test(text)) return key;
  return null;
}

/** Categories the model may pick from when sorting an unknown merchant. */
export const MODEL_CATEGORIES = [
  "delivery",
  "eating_out",
  "groceries",
  "transport",
  "subscriptions",
  "phone_internet",
  "shopping",
  "entertainment",
  "housing",
  "health",
  "fees",
  "other",
] as const satisfies readonly CategoryKey[];

/**
 * Bills and money moves that aren't day-to-day choices. Everything else counts
 * toward the weekly "safe to spend" number.
 */
export const FIXED_CATEGORIES: CategoryKey[] = ["housing", "phone_internet", "subscriptions", "fees", "internal"];

const PREFIXES = /^(sq \*|sq\*|tst\*\s*|tst-|sp \*|sp\*|pp\*|paypal \*|in \*|ib \*|dd \*|pos |pos purchase |purchase |debit |visa debit |idp purchase |point of sale - |interac purchase - |contactless |opos |apos |mb-|fpos )+/i;

// Big Canadian cities that banks tack onto the end of descriptions.
const CITY_SUFFIX =
  /\s+(toronto|north york|scarborough|etobicoke|mississauga|brampton|markham|vaughan|oakville|burlington|hamilton|waterloo|kitchener|cambridge|guelph|london|windsor|kingston|ottawa|gatineau|montreal|montr[eé]al|laval|quebec|qu[eé]bec|halifax|winnipeg|regina|saskatoon|calgary|edmonton|vancouver|burnaby|surrey|richmond|victoria)$/i;

/** "SQ *TIM HORTONS #4521 WATERLOO ON" → "Tim Hortons". Used for grouping and display. */
export function cleanMerchant(description: string): string {
  let s = description.replace(PREFIXES, "");
  s = s.replace(/https?:\/\/\S+/gi, "");
  s = s.replace(/\b(www\.)?([a-z0-9-]+)\.(com|ca|net|io|co)\b(\/\S*)?/gi, "$2"); // spotify.com/ca → spotify
  s = s.replace(/[#*]\s*\w*\d\w*/g, ""); // store numbers like #4521, *2X8Y7
  s = s.replace(/\b\d{3,}\b/g, ""); // long digit runs (terminal ids, phone numbers)
  s = s.replace(/\b(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{5,}\b/gi, ""); // reference codes like P1A2B3C4
  s = s.replace(/\b(on|qc|bc|ab|mb|sk|ns|nb|nl|pe|yt|nt|nu|can|ca|canada|usa|us)\b\.?\s*$/i, ""); // trailing province/country
  s = s.replace(/\s{2,}/g, " ").trim();
  s = s.replace(CITY_SUFFIX, "").replace(/[\s,-]+$/g, ""); // "STARBUCKS WATERLOO" → "STARBUCKS"
  if (!s) s = description.trim();
  return titleCase(s.slice(0, 40));
}

// Short words that are words, not abbreviations ("Transfer To Savings", not "Transfer TO Savings").
const SMALL_WORDS = new Set(["a", "to", "of", "at", "in", "on", "by", "my", "up", "or", "an", "as", "is", "it", "we", "go"]);

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(" ")
    .map((w) => (w.length <= 2 && !SMALL_WORDS.has(w) ? w.toUpperCase() : w[0]?.toUpperCase() + w.slice(1)))
    .join(" ")
    .replace(/\bMcdonald/g, "McDonald")
    .replace(/\b(\w)&(\w)\b/g, (_, a: string, b: string) => `${a.toUpperCase()}&${b.toUpperCase()}`); // T&T, A&W
}

/** Subscription families where paying for two usually means one is spare. */
export const OVERLAP_GROUPS: { label: string; re: RegExp }[] = [
  { label: "music", re: /spotify|apple music|youtube music|tidal|deezer|amazon music/i },
  { label: "video streaming", re: /netflix|disney|crave|prime video|primevideo|paramount|apple tv/i },
  { label: "cloud storage", re: /icloud|google\s*\*?(one|storage)|dropbox/i },
  { label: "AI chat", re: /openai|chatgpt|claude\.ai|anthropic|gemini|perplexity/i },
];
