// Heart (save on this device), share, and "Add to my calendar".
// Buttons are found by data attributes, so pv-design's components can carry them:
//   data-save-id="<listing id>"             heart; aria-pressed shows the state
//   (share buttons, data-share-url, open the share panel: scripts/share-panel.ts)
//   data-calendar-toggle (aria-controls)   opens the "Add to my calendar" list (components/CalendarMenu.astro)
//   data-ics="<calendar file text>" data-ics-name="<file name>"
import { withoutPastReminders } from "../lib/ics.ts";
import { readSaved, writeSaved } from "./device.ts";

export const SAVED_CHANGED = "cvh:saved-changed";

function wireSave(): void {
  const saved = readSaved();
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-save-id]")) {
    const id = button.dataset.saveId ?? "";
    button.setAttribute("aria-pressed", String(saved.has(id)));
    button.addEventListener("click", () => {
      const now = readSaved();
      if (now.has(id)) now.delete(id);
      else now.add(id);
      writeSaved(now);
      for (const same of document.querySelectorAll<HTMLButtonElement>(`[data-save-id="${CSS.escape(id)}"]`)) {
        same.setAttribute("aria-pressed", String(now.has(id)));
      }
      document.dispatchEvent(new CustomEvent(SAVED_CHANGED));
    });
  }
}

function wireCalendarMenu(): void {
  for (const toggle of document.querySelectorAll<HTMLButtonElement>("[data-calendar-toggle]")) {
    const list = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    if (!list) continue;
    const show = (open: boolean) => {
      list.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    };
    show(false);
    toggle.hidden = false;
    toggle.addEventListener("click", () => show(list.hidden));
    // Escape closes the list from the button or from inside the list (accessibility gate, 2026-11-18).
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !list.hidden) {
        show(false);
        toggle.focus();
      }
    };
    toggle.addEventListener("keydown", closeOnEscape);
    list.addEventListener("keydown", closeOnEscape);
  }
}

function wireIcs(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-ics]")) {
    button.hidden = false;
    button.addEventListener("click", () => {
      // Made in the browser: no request reaches any server. Reminders whose
      // time has already passed are left out at this moment (decision 0066).
      const text = withoutPastReminders(button.dataset.ics ?? "", Date.now());
      const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = button.dataset.icsName ?? "shift.ics";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
    });
  }
}

wireSave();
wireCalendarMenu();
wireIcs();
