// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { liveReveal, type RevealPolicy } from "../../live-reveal";
import { parsedView } from "./test-support";

// Un plugin della vista non può dare decorazioni replace che attraversano un
// fine riga: qui si prova che una nota con segni su due righe si apre sempre e
// regge anche mentre la persona va a capo nel mezzo.

vi.mock("mermaid", () => ({
  default: { initialize() {}, render: async () => ({ svg: "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>" }) },
}));

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.innerHTML = "";
});

function extensions(policy: RevealPolicy) {
  return [markdown({ base: markdownGrammar }), Prec.highest(liveReveal.of(policy)), livePreview({ openWikilink() {}, searchTag() {} })];
}

function liveView(doc: string, policy: RevealPolicy, anchor = 0): EditorView {
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({ parent, state: EditorState.create({ doc, selection: EditorSelection.single(anchor), extensions: extensions(policy) }) });
  views.push(view);
  parsedView(view);
  return view;
}

describe("segni della Live che attraversano un fine riga", () => {
  for (const policy of ["mai", "elemento"] as const) {
    describe(`politica ${policy}`, () => {
      it("apre una nota con un promemoria spezzato dopo la sveglia", () => {
        const view = liveView("- [ ] Chiamare ⏰\n2026-12-25 09:00", policy);
        const text = view.contentDOM.textContent ?? "";
        expect(text).toContain("Chiamare ⏰");
        expect(text).toContain("2026-12-25 09:00");
        expect(view.contentDOM.querySelector(".cm-fub-reminder")).toBeNull();
        expect(view.contentDOM.querySelector(".cm-fub-reminder-text")).not.toBeNull();
      });

      it("apre una nota con un promemoria spezzato prima dell'ora", () => {
        const view = liveView("- [ ] Chiamare ⏰ 2026-12-25\n  09:00", policy);
        const text = view.contentDOM.textContent ?? "";
        expect(text).toContain("Chiamare ⏰ 2026-12-25");
        expect(text).toContain("09:00");
        expect(view.contentDOM.querySelector(".cm-fub-reminder")).toBeNull();
        expect(view.contentDOM.querySelector(".cm-fub-reminder-text")).not.toBeNull();
      });

      it("apre una nota con il tag di apertura del colore su due righe", () => {
        const view = liveView('Testo <span\nclass="fub-color-red">rosso</span> fine', policy);
        const text = view.contentDOM.textContent ?? "";
        expect(text).toContain("Testo <span");
        expect(text).toContain('class="fub-color-red">rosso</span> fine');
        const colored = view.contentDOM.querySelector(".fub-color-red");
        expect(colored).not.toBeNull();
        expect(colored?.textContent).toBe("rosso");
        const near = [...view.contentDOM.querySelectorAll(".cm-fub-near")].map((el) => el.textContent).join("");
        expect(near).toContain("<span");
        expect(near).toContain("</span>");
      });

      it("regge un a capo digitato dopo la sveglia e ritrova la pastiglia annullandolo", () => {
        const doc = "- [ ] Chiamare ⏰ 2026-12-25 09:00";
        const view = liveView(doc, policy, 0);
        expect(view.contentDOM.querySelector(".cm-fub-reminder")).not.toBeNull();

        const at = doc.indexOf("⏰") + "⏰".length;
        expect(() => view.dispatch({ changes: { from: at, insert: "\n" } })).not.toThrow();
        parsedView(view);
        expect(view.contentDOM.querySelector(".cm-fub-reminder")).toBeNull();
        expect(view.contentDOM.querySelector(".cm-fub-reminder-text")).not.toBeNull();

        view.dispatch({ changes: { from: at, to: at + 1, insert: "" } });
        parsedView(view);
        expect(view.contentDOM.querySelector(".cm-fub-reminder")).not.toBeNull();
      });

      it("apre una nota con il tag di chiusura del colore su due righe", () => {
        // Con meno di quattro spazi il segno > aprirebbe una citazione.
        const view = liveView('Testo <span class="fub-color-red">rosso</span\n    > fine', policy);
        const text = view.contentDOM.textContent ?? "";
        expect(text).toContain("Testo ");
        expect(text).toContain('<span class="fub-color-red">');
        expect(text).toContain("rosso");
        expect(text).toContain("</span");
        expect(text).toContain("> fine");
      });

      it("apre una nota con una citazione dopo un tag di chiusura rimasto a metà", () => {
        const view = liveView('Testo <span class="fub-color-red">rosso</span\n> fine', policy);
        const text = view.contentDOM.textContent ?? "";
        expect(text).toContain("rosso");
        expect(text).toContain("</span");
        expect(text).toContain("fine");
      });
    });
  }
});
