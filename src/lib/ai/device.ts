/**
 * Is Gemini Nano usable in this browser?
 *
 * Firebase AI Logic decides on-device vs cloud by itself in the "prefer" modes.
 * The privacy router needs to know beforehand, because a private request that
 * can't run on the device must be rewritten (redacted) before it goes anywhere.
 * So we ask Chrome's Prompt API the same question the SDK asks, with the same
 * options our models use.
 */

export type DeviceState = "unsupported" | "unavailable" | "downloadable" | "downloading" | "available";

/** Text in, text out, English. Matches the onDeviceParams every model in the app uses. */
export const DEVICE_IO = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

type LanguageModelStatic = {
  availability(options?: unknown): Promise<DeviceState>;
};

function languageModel(): LanguageModelStatic | undefined {
  return (globalThis as unknown as { LanguageModel?: LanguageModelStatic }).LanguageModel;
}

export async function deviceAvailability(): Promise<DeviceState> {
  const lm = languageModel();
  if (!lm?.availability) return "unsupported";
  try {
    return await lm.availability(DEVICE_IO);
  } catch {
    return "unavailable";
  }
}

export const DEVICE_LABEL: Record<DeviceState, string> = {
  available: "Gemini Nano is ready on this device",
  downloadable: "Gemini Nano can be downloaded to this device",
  downloading: "Gemini Nano is downloading",
  unavailable: "This device can't run Gemini Nano",
  unsupported: "This browser doesn't have on-device AI",
};
