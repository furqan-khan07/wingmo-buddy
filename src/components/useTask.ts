import { useCallback, useEffect, useRef, useState } from "react";
import { deviceReady } from "../lib/ai/router";
import type { TaskResult } from "../lib/ai/tasks";
import { useApp } from "../state/app";

/**
 * Runs one AI feature and remembers the answer for this session.
 *
 * It only runs by itself when Gemini Nano is ready (free, private, instant
 * enough). Otherwise it waits for a click, because the fallback asks before
 * sending anything to the cloud and a dialog popping up on page load would be
 * rude.
 */
export function useTask(name: string, runner: () => Promise<TaskResult>, enabled = true) {
  const { answers, setAnswer, prefs, txns, planInput, router, today } = useApp();
  const key = `${name}|${prefs.tone}|${txns.length}|${JSON.stringify(planInput)}|${router.settings.simulateNoDevice}|${today}`;
  const result = answers[key];
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);

  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      setAnswer(key, await runner());
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [key, runner, setAnswer]);

  const auto = enabled && !result && deviceReady();
  useEffect(() => {
    if (auto) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, key]);

  return { result, loading, run };
}
