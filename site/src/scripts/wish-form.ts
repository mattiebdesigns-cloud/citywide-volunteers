// The wish form in the browser (decision 0066 item 6; PROJECT.md 4.1, 13).
// components/WishForm.astro draws it only when all four settings are set.
//
// - The bot check (Cloudflare Turnstile) script is added only when the person
//   first focuses something in the form, never before (owner's layout,
//   2026-11-18: the form always shows).
// - Send posts each chosen menu answer as a one-item list (lib/wish.ts
//   menuChoices; activities always empty), the optional idea, the page's language and
//   the bot check's token to account-wish (lib/wish.ts), with no cookies and no
//   referrer. Nothing about the person is sent.
// - The only thing kept in the browser is the month of the last answer, so the
//   form can say "You can answer again next month." If storage is blocked, the
//   form simply shows again.
import { IDEA_MAX, WISH_MARK, WISH_MENUS, ideaLength, menuChoices, wishBody, wishMonth, wishProblem, wishReply, wishRequest } from "../lib/wish.ts";
import type { WishMenu, WishReply } from "../lib/wish.ts";

const TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string | undefined;
  getResponse(id?: string): string | undefined;
  reset(id?: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

function readMark(): string {
  try {
    return localStorage.getItem(WISH_MARK) ?? "";
  } catch {
    return "";
  }
}
function writeMark(month: string): void {
  try {
    localStorage.setItem(WISH_MARK, month);
  } catch {
    // Storage blocked: nothing is kept, and the form shows again next time.
  }
}

for (const box of document.querySelectorAll<HTMLElement>("section[data-wish]")) {
  const d = box.dataset;
  const form = box.querySelector<HTMLFormElement>("[data-wish-form]")!;
  const answered = box.querySelector<HTMLElement>("[data-wish-answered]")!;
  const status = box.querySelector<HTMLElement>("[data-wish-status]")!;
  const bot = box.querySelector<HTMLElement>("[data-wish-bot]")!;
  const idea = form.querySelector<HTMLTextAreaElement>("#wish-idea")!;
  const ideaError = form.querySelector<HTMLElement>("[data-wish-idea-error]")!;
  const problemLine = form.querySelector<HTMLElement>("[data-wish-problem]")!;
  const send = form.querySelector<HTMLButtonElement>("[data-wish-send]")!;
  const lang = d.lang ?? "en";
  let widget: string | undefined;
  let loading = false;

  // The status line (outside the form) says "Sending…" and the thanks; the
  // form's own message line, tied to Send, says what went wrong.
  const say = (text: string) => {
    status.textContent = text;
  };
  const problem = (text: string) => {
    problemLine.textContent = text;
  };
  const replyText = (reply: WishReply) => box.getAttribute(`data-reply-${reply}`) ?? "";
  // "Your idea is too long" shows in its own line under the idea box (named in
  // the box's aria-describedby), never in the status line, and moves focus there.
  const ideaTooLong = (on: boolean) => {
    ideaError.hidden = !on;
    if (on) {
      idea.setAttribute("aria-invalid", "true");
      say("");
      problem("");
      idea.focus();
    } else {
      idea.removeAttribute("aria-invalid");
    }
  };

  // Already answered this month on this device: say so instead of the form.
  if (readMark() === wishMonth(new Date())) {
    form.hidden = true;
    answered.hidden = false;
  }

  function renderBotCheck(): void {
    if (!window.turnstile || widget !== undefined) return;
    widget = window.turnstile.render(bot, { sitekey: d.sitekey, language: lang, action: "wish" });
  }

  // Adds the bot check's script the first time the person focuses something
  // in the form, and only then.
  form.addEventListener("focusin", () => {
    if (form.hidden || loading) return;
    loading = true;
    if (window.turnstile) return renderBotCheck();
    const script = document.createElement("script");
    script.src = TURNSTILE;
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.addEventListener("load", renderBotCheck);
    script.addEventListener("error", () => problem(d.botFailed ?? ""));
    document.head.append(script);
  });

  idea.addEventListener("input", () => {
    if (ideaLength(idea.value) <= IDEA_MAX) ideaTooLong(false);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    problem("");
    // One choice per menu; "No preference" sends nothing for it.
    const chosen = Object.fromEntries(
      WISH_MENUS.map(({ menu }) => [menu, form.querySelector<HTMLSelectElement>(`select[data-wish-menu="${menu}"]`)?.value ?? ""]),
    ) as Record<WishMenu, string>;
    const choices = menuChoices(chosen);
    const before = wishProblem(choices, idea.value);
    if (before === "idea_long") return ideaTooLong(true);
    ideaTooLong(false);
    if (before) {
      // Said beside Send, and focus stays there: Send is tied to the message.
      problem(replyText(before));
      send.focus();
      return;
    }
    const token = (widget !== undefined && window.turnstile?.getResponse(widget)) || "";
    if (!token) {
      problem(replyText("bot_check"));
      return;
    }
    send.disabled = true;
    say(d.sending ?? "");
    let reply: WishReply = "failed";
    try {
      const { url, init } = wishRequest(d.endpoint ?? "", d.key ?? "", wishBody(choices, idea.value, lang, token));
      const res = await fetch(url, init);
      reply = wishReply(res.status, await res.json().catch(() => null));
    } catch {
      reply = "failed";
    }
    send.disabled = false;
    if (reply === "received") {
      writeMark(wishMonth(new Date()));
      form.reset();
      form.hidden = true;
      // Focus would be lost with the form, so it moves to the heading.
      box.querySelector<HTMLElement>("#wish-heading")?.focus();
      say(replyText("received"));
      return;
    }
    say("");
    // A bot check token works once: get a fresh one for the next try.
    if (widget !== undefined) window.turnstile?.reset(widget);
    if (reply === "idea_long") return ideaTooLong(true);
    problem(replyText(reply));
  });
}
