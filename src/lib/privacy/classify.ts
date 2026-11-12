/**
 * Tags a question as private (about your own money) or general (about how
 * money works in Canada). Private questions are answered on the device when
 * possible; general ones can go to the cloud as-is because they carry nothing
 * about you.
 *
 * When the rules can't tell, the answer is private. Being wrong in that
 * direction costs a slightly weaker answer; being wrong the other way would
 * leak something.
 */

export type Privacy = "private" | "general";

export type Classification = {
  privacy: Privacy;
  /** False when the rules had nothing to go on (the on-device model may take a second look). */
  sure: boolean;
  reason: string;
};

const AMOUNT = /\$\s?\d|\b\d+(?:\.\d+)?\s?(?:dollars|bucks|k)\b/i;
const FIRST_PERSON = /\b(i|i'm|im|i've|ive|i'd|my|me|mine|myself|we|our|us)\b/i;
const MONEY_WORDS =
  /\b(spend|spent|spending|afford|budget|budgeting|save|saving|savings|paycheque|paycheck|pay|paid|salary|wage|rent|plan|week|month|money|buy|bought|cost|costs|subscription|subscriptions|tuition|term|bank|account|balance|owe|debt|loan|income|job|co-?op|card|bill|bills|groceries|food|takeout|delivery|coffee|trip|laptop|phone)\b/i;
const AFFORD = /\b(can|could|should) (i|we) (afford|buy|get|spend|splurge|go)\b/i;
const QUESTION_FORMS =
  /\b(what is|what's|whats|what are|what does|how does|how do (?!i\b)|how is|how are|explain|difference between|vs\.?|versus|define|meaning of|when (?:is|are|do|does)|is it true|pros and cons|which is better|tell me about)\b/i;
const TOPICS =
  /\b(tfsa|fhsa|rrsp|resp|rdsp|osap|gic|gics|etf|etfs|index funds?|mutual funds?|credit score|credit report|credit cards?|interest rates?|compound interest|inflation|taxes|tax return|income tax|cra|gst|hst|gst credit|benefits?|t4|t2202|tuition credit|emergency fund|50\/30\/20|budgeting method|high[- ]interest savings|hisa|bank fees|overdraft|line of credit|student loan|grants?|scholarships?|bursar(?:y|ies)|co-?op fees?)\b/i;

export function classifyQuestion(question: string, merchants: string[] = []): Classification {
  const q = question.trim();
  if (!q) return { privacy: "private", sure: false, reason: "Empty question" };

  if (AMOUNT.test(q)) return { privacy: "private", sure: true, reason: "Mentions an amount" };
  if (AFFORD.test(q)) return { privacy: "private", sure: true, reason: "Asks about your own purchase" };
  const lower = q.toLowerCase();
  const merchant = merchants.find((m) => m.length >= 4 && new RegExp(`\\b${escape(m.toLowerCase())}\\b`).test(lower));
  if (merchant) return { privacy: "private", sure: true, reason: "Mentions a place you shop" };
  if (FIRST_PERSON.test(q) && (MONEY_WORDS.test(q) || TOPICS.test(q))) {
    return { privacy: "private", sure: true, reason: "About your own money" };
  }

  if (TOPICS.test(q) && QUESTION_FORMS.test(q)) return { privacy: "general", sure: true, reason: "Not about your own money" };
  if (TOPICS.test(q)) return { privacy: "general", sure: false, reason: "Sounds general" };
  if (QUESTION_FORMS.test(q) && !FIRST_PERSON.test(q)) return { privacy: "general", sure: false, reason: "Sounds general" };

  return { privacy: "private", sure: false, reason: "Couldn't tell, so it stays private" };
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
