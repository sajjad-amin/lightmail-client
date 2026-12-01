import { useState } from "react";
import { Minus, Plus, RotateCcw, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_DISPLAY_PREFS,
  clampScale,
  loadDisplayPrefs,
  saveDisplayPrefs,
  type DisplayPrefs,
} from "@/lib/displayPrefs";
import { cn } from "@/lib/utils";

export function DisplayPrefsPopover() {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<DisplayPrefs>(() => loadDisplayPrefs());

  const update = (next: DisplayPrefs) => {
    const normalized = { ...next, scale: clampScale(next.scale) };
    setPrefs(normalized);
    saveDisplayPrefs(normalized);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <span>Display / Zoom</span>
          {prefs.scale !== 100 && (
            <span className="rounded bg-muted px-1 text-[10px] font-medium">
              {prefs.scale}%
            </span>
          )}
        </span>
        <ZoomIn className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-0 z-50 mb-1.5 w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Display Scale</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                {prefs.scale}%
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-0.5">
              <button
                type="button"
                onClick={() => update({ ...prefs, mode: "ui" })}
                className={cn(
                  "rounded py-1 text-[11px] font-medium transition-colors cursor-pointer",
                  prefs.mode === "ui"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Full UI
              </button>
              <button
                type="button"
                onClick={() => update({ ...prefs, mode: "text" })}
                className={cn(
                  "rounded py-1 text-[11px] font-medium transition-colors cursor-pointer",
                  prefs.mode === "text"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Text Only
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 shrink-0"
                disabled={prefs.scale <= 90}
                onClick={() => update({ ...prefs, scale: prefs.scale - 5 })}
              >
                <Minus className="h-3 w-3" />
              </Button>
              <input
                type="range"
                min={90}
                max={130}
                step={5}
                value={prefs.scale}
                onChange={(e) =>
                  update({ ...prefs, scale: Number(e.target.value) })
                }
                className="flex-1 accent-primary cursor-pointer"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-7 w-7 shrink-0"
                disabled={prefs.scale >= 130}
                onClick={() => update({ ...prefs, scale: prefs.scale + 5 })}
              >
                <Plus className="h-3 w-3" />
              </Button>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[11px] text-muted-foreground">
                {prefs.mode === "ui" ? "Scales entire interface" : "Scales reading & compose text"}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-[11px]"
                onClick={() => update(DEFAULT_DISPLAY_PREFS)}
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
