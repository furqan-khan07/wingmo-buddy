/** Small models like to open with "Hey!" even when told not to; drop it in code. */
export function tidy(text: string): string {
  const t = text.trim();
  const stripped = t.replace(/^(hey|hi|hello|hiya|yo)( there)?\s*[!,.:—-]*\s+/i, "");
  if (stripped === t || !stripped) return t;
  // Keep strict mode's sentence case; chill and roast are lowercase anyway.
  return /^[A-Z]/.test(t) ? stripped[0].toUpperCase() + stripped.slice(1) : stripped;
}
