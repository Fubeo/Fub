// Il riquadro del commento della cella attiva (`xlCommentPop` di `PLAN-ui/src/
// xlsx-ops.js`), aperto accanto alla cella: il filo con le risposte e il campo
// per rispondere, o il campo per un commento nuovo. Invio manda, Maiusc+Invio
// va a capo. Il commento si legge da `cell.get`; i testi del file entrano
// sempre come testo, mai come HTML.
import { composingKey } from "../../../kit/ime";
import { officePop, officePopOff } from "../../../kit/office-bar";
import { tellRefusedComment } from "../comment-card";
import { readResult } from "../dialogs/result";
import { whenText } from "../riquadri/pannelli";
import { ask, button, editing, give, node, toGrid, usable, where } from "./pop-comune";
import type { TrayContext } from "./sezioni";
import { t } from "./strings";

const NEW = "review.newComment";
const REPLY = "review.replyComment";
const DELETE = "review.deleteComment";

interface Said {
  readonly who: string;
  readonly text: string;
  readonly when: string;
}

interface Read {
  /** La cella in A1. */
  readonly cell: string;
  /** Il testo che la cella mostra. */
  readonly shown: string;
  readonly thread: readonly Said[] | null;
  readonly threaded: boolean;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** Il commento di `at` da `cell.get`, di serie la cella attiva, o `null` se non si legge. */
async function readComment(ctx: TrayContext, at?: string): Promise<Read | null> {
  let result = readResult(await ctx.engine.query("cell.get", JSON.stringify(at === undefined ? {} : { cell: at })));
  if (result && typeof result === "object" && "value" in result && !("cell" in result)) result = (result as { value: unknown }).value;
  if (!result || typeof result !== "object") return null;
  const { cell, text, comment } = result as Record<string, unknown>;
  if (typeof cell !== "string" || cell === "") return null;
  let thread: Said[] | null = null;
  let threaded = false;
  if (comment && typeof comment === "object") {
    const c = comment as Record<string, unknown>;
    const dates = Array.isArray(c.dates) ? c.dates : [];
    threaded = c.threaded === true;
    thread = [{ who: str(c.author), text: str(c.text), when: whenText(dates[0]) }];
    (Array.isArray(c.replies) ? c.replies : []).forEach((reply, at) => {
      const [who, said] = Array.isArray(reply) ? reply : [];
      thread!.push({ who: str(who), text: str(said), when: whenText(dates[at + 1]) });
    });
  }
  return { cell, shown: str(text), thread, threaded };
}

/** Il riquadro del commento della cella attiva; non mentre si scrive una cella. */
export async function commentPop(ctx: TrayContext, anchor: HTMLElement): Promise<HTMLElement | null> {
  if (editing(ctx)) return null;
  const cell = where(ctx);
  const first = await readComment(ctx);
  if (!first || ctx.life.closed || !anchor.isConnected) return null;
  // Intanto si è andati altrove o si è cominciato a scrivere: il riquadro
  // starebbe accanto a un'altra cella, o prenderebbe il fuoco a chi scrive.
  if (editing(ctx) || where(ctx) !== cell) return null;
  const canNew = usable(ctx, NEW);
  if (!first.thread && !canNew) return null;
  const back = toGrid(ctx);
  const box = ctx.engine.activeCellBox?.() ?? null;
  // Un rettangolo semplice: basta a `officePop`, che ne legge i lati.
  const at = box ? ({ left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.right - box.left, height: box.bottom - box.top } as DOMRect) : undefined;
  let now = first;
  /** Si può rispondere: la cartella lo serve e il filo è un filo, non una nota. */
  const replies = (): boolean => now.threaded && usable(ctx, REPLY);
  const writes = (): boolean => (now.thread ? replies() : canNew);

  return officePop(
    anchor,
    (el) => {
      const doc = el.ownerDocument;
      el.classList.add("of-form", "dx-thread");
      const fill = (): void => {
        el.replaceChildren();
        if (now.thread) {
          el.append(node(doc, "q", undefined, now.shown ? `${now.cell} · ${now.shown}` : now.cell));
          const says = node(doc, "div", "dx-says");
          for (const said of now.thread) {
            const say = node(doc, "div", "dx-say");
            const head = doc.createElement("div");
            head.append(node(doc, "b", undefined, said.who), node(doc, "time", undefined, said.when));
            say.append(head, node(doc, "p", undefined, said.text));
            says.append(say);
          }
          el.append(says);
          const row = node(doc, "div", "of-row");
          if (usable(ctx, DELETE)) {
            const rm = button(doc, "of-btn");
            rm.textContent = t("cm.delete");
            rm.addEventListener("click", () => {
              officePopOff();
              back();
              give(ctx, DELETE, { cell: now.cell });
            });
            row.append(rm);
          }
          if (replies()) {
            const area = node(doc, "textarea", "of-in");
            area.rows = 2;
            area.placeholder = t("cm.reply.placeholder");
            area.setAttribute("aria-label", t("cm.reply"));
            el.append(area);
            row.append(node(doc, "span", "grow"));
            const ok = button(doc, "of-btn of-btn-pri");
            ok.textContent = t("cm.reply");
            ok.addEventListener("click", () => void send());
            row.append(ok);
          }
          if (row.childElementCount > 0) el.append(row);
        } else {
          const label = node(doc, "label", undefined, t("cm.new.on", { cell: now.cell }));
          const area = node(doc, "textarea", "of-in");
          area.rows = 3;
          area.placeholder = t("cm.placeholder");
          label.append(area);
          const row = node(doc, "div", "of-row");
          const ok = button(doc, "of-btn of-btn-pri");
          ok.textContent = t("cm.send");
          ok.addEventListener("click", () => void send());
          row.append(node(doc, "span", "of-note", t("cm.note")), node(doc, "span", "grow"), ok);
          el.append(label, row);
        }
      };
      const error = node(doc, "p", "of-note");
      error.setAttribute("role", "alert");
      let sending = false;
      const send = async (): Promise<void> => {
        const area = el.querySelector("textarea");
        if (!area || ctx.life.closed || sending) return;
        const text = area.value.trim();
        if (!text) {
          area.focus();
          return;
        }
        // Il testo resta nel campo finché il comando non è entrato, e intanto
        // non parte due volte né cambia.
        sending = true;
        area.readOnly = true;
        try {
          const refused = await ask(ctx, now.thread ? REPLY : NEW, { cell: now.cell, text });
          if (ctx.life.closed || !el.isConnected) {
            // Il riquadro o la scheda si sono chiusi prima della risposta: il
            // rifiuto si dice comunque, col testo.
            if (refused !== null) tellRefusedComment(refused, text);
            return;
          }
          if (refused !== null) {
            error.textContent = refused;
            el.append(error);
            return;
          }
          if (!now.thread) {
            officePopOff();
            back();
            return;
          }
          const again = await readComment(ctx, now.cell);
          if (ctx.life.closed || !el.isConnected) return;
          if (again) now = again;
          fill();
          el.querySelector("textarea")?.focus();
        } finally {
          sending = false;
          area.readOnly = false;
        }
      };
      fill();
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.shiftKey || composingKey(e) || !(e.target instanceof HTMLTextAreaElement)) return;
        e.preventDefault();
        void send();
      });
    },
    {
      label: first.thread ? t("cm.on", { cell: first.cell }) : t("i-cm"),
      at,
      focus: writes() ? "textarea" : false,
      back,
      typed: true,
      lifetime: ctx.life,
    },
  );
}
