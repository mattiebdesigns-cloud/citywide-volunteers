// One card for a recurring series (decision 0066 item 3; owner Q275). Browser
// only, nothing sent or stored. The page builds one card per date, each with
// data-series; the filter scripts show only the first date that matches
// (foldSeries in lib/filter-logic.ts). This moves the series' list of dates
// (components/SeriesDates.astro) under the card that is showing.
import { foldSeries } from "../lib/filter-logic.ts";

/** Hides every date of a series but the first that passed; `visible` is in list order. Returns what stays showing. */
export function foldList(items: HTMLElement[], visible: boolean[], keepAll: boolean): boolean[] {
  const shown = foldSeries(
    items.map((li, i) => ({ series: li.dataset.series ?? "", visible: visible[i] })),
    keepAll,
  );
  items.forEach((li, i) => (li.hidden = !shown[i]));
  placeDates(items);
  return shown;
}

/** Puts each series' list of dates right after the card of its showing date (it stays open or closed as it was). */
export function placeDates(items: HTMLElement[]): void {
  const lists = new Map<string, HTMLElement>();
  for (const li of items) {
    const box = li.querySelector<HTMLElement>(":scope > [data-series-dates]");
    if (box?.dataset.seriesDates) lists.set(box.dataset.seriesDates, box);
  }
  for (const [series, box] of lists) {
    const li = items.find((x) => !x.hidden && x.dataset.series === series);
    if (!li || box.parentElement === li) continue;
    const card = li.querySelector(":scope > article");
    if (card) card.after(box);
    else li.prepend(box);
  }
}
