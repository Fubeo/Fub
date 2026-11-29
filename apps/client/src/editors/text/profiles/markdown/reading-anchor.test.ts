import { describe, expect, it, vi } from "vitest";
import { ANCHOR_WINDOW_MS, ArrivalHold, USER_GESTURES, listenUserGestures, rebaseReadingAnchor } from "./reading-anchor";

// La parte comune a Scrittura e Lettura (UX-019): quanto dura la tutela del
// punto di lettura e quali gesti la fanno smettere.
describe("la tutela del punto di lettura nel tempo", () => {
  function clock() {
    let time = 1000;
    return { now: () => time, advance: (ms: number) => { time += ms; } };
  }

  it("un arrivo tiene la riga per un secondo e mezzo, poi la lascia", () => {
    const { now, advance } = clock();
    const hold = new ArrivalHold<string>(now);
    hold.arrive(() => "riga");
    expect(hold.current()).toBe("riga");
    advance(ANCHOR_WINDOW_MS);
    expect(hold.current()).toBe("riga");
    advance(1);
    expect(hold.current()).toBeNull();
  });

  it("due arrivi vicini tengono la riga del primo e allungano la finestra", () => {
    const { now, advance } = clock();
    const hold = new ArrivalHold<string>(now);
    const second = vi.fn(() => "seconda");
    hold.arrive(() => "prima");
    advance(1000);
    hold.arrive(second);
    expect(second).not.toHaveBeenCalled();
    advance(1000);
    expect(hold.current()).toBe("prima");
    expect(hold.until).toBe(now() - 1000 + ANCHOR_WINDOW_MS);
  });

  it("release smette subito; l'arrivo dopo legge una riga nuova", () => {
    const { now } = clock();
    const hold = new ArrivalHold<string>(now);
    hold.arrive(() => "prima");
    hold.release();
    expect(hold.current()).toBeNull();
    hold.arrive(() => "dopo");
    expect(hold.current()).toBe("dopo");
  });

  it("niente da tenere: l'arrivo dopo prova di nuovo a leggere", () => {
    const { now } = clock();
    const hold = new ArrivalHold<string>(now);
    hold.arrive(() => null);
    expect(hold.current()).toBeNull();
    hold.arrive(() => "riga");
    expect(hold.current()).toBe("riga");
  });
});

describe("un secondo arrivo sulla riga tenuta", () => {
  it("la riga tenuta sta dentro l'incorporato che arriva: passa alla riga dopo di lui", () => {
    // Il primo arrivo (più su) ha tenuto la riga 40, che è il posto di una
    // scheda, a 230 sotto la cima; ora arriva la scheda: si tiene la riga 50,
    // che sta 35 più giù della 40 nella stessa misura.
    const moved = rebaseReadingAnchor({ pos: 40, offset: 230 }, { from: 40, to: 49 }, { from: 50, to: 59, top: 1435 }, 1400);
    expect(moved).toEqual({ pos: 50, offset: 265 });
  });

  it("la riga tenuta sta fuori, o dopo l'incorporato non c'è niente: resta quella", () => {
    const held = { pos: 10, offset: 230 };
    expect(rebaseReadingAnchor(held, { from: 40, to: 49 }, { from: 50, to: 59, top: 1435 }, 1400)).toBe(held);
    const inside = { pos: 40, offset: 230 };
    expect(rebaseReadingAnchor(inside, { from: 40, to: 49 }, null, 1400)).toBe(inside);
  });

  it("ArrivalHold passa la riga tenuta a rebase e tiene quella che ne esce", () => {
    let time = 1000;
    const hold = new ArrivalHold<string>(() => time);
    hold.arrive(() => "prima");
    time += 200;
    const capture = vi.fn(() => "mai");
    hold.arrive(capture, (held) => `${held} spostata`);
    expect(capture).not.toHaveBeenCalled();
    expect(hold.current()).toBe("prima spostata");
  });
});

describe("i gesti che fanno smettere la tutela", () => {
  it("rotella, tocco, clic e tasto chiamano; tolto l'ascolto, niente", () => {
    expect([...USER_GESTURES]).toEqual(["wheel", "touchstart", "pointerdown", "keydown"]);
    const target = new EventTarget();
    const onGesture = vi.fn();
    const stop = listenUserGestures(target, onGesture);
    for (const gesture of USER_GESTURES) target.dispatchEvent(new Event(gesture));
    expect(onGesture).toHaveBeenCalledTimes(USER_GESTURES.length);
    // Lo scorrimento in sé non è un gesto: è anche quello della correzione.
    target.dispatchEvent(new Event("scroll"));
    expect(onGesture).toHaveBeenCalledTimes(USER_GESTURES.length);
    stop();
    target.dispatchEvent(new Event("wheel"));
    expect(onGesture).toHaveBeenCalledTimes(USER_GESTURES.length);
  });
});
