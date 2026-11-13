import { useState } from "react";
import { useApp } from "../state/app";
import { Button } from "./ui";

/** Always visible in the demo, so nobody mistakes the made-up student for their own money. */
export function DemoBanner({ onLeave }: { onLeave: () => void }) {
  const { startDemo, leaveDemo } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-jade/40 bg-jade-wash/60 px-4 py-3 sm:px-5" role="status">
      <p className="max-w-[70ch] text-[14px]">
        <span className="font-semibold">You're in the demo.</span> Maya is a made-up co-op student with made-up statements. Everything works: the
        planner, the AI and the privacy preview. Your own data, if you have any, isn't touched.
      </p>
      <div className="flex gap-2">
        <Button
          variant="line"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await startDemo();
            setBusy(false);
          }}
        >
          Start the demo over
        </Button>
        <Button
          variant="quiet"
          size="sm"
          onClick={async () => {
            await leaveDemo();
            onLeave();
          }}
        >
          Leave the demo
        </Button>
      </div>
    </div>
  );
}
