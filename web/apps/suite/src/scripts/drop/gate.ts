/** The first screen: open a room, or enter one with its code and then its password. */
import { t } from "../../lib/i18n";
import { showCode } from "../../lib/drop/room";
import { DROP_TURN } from "../../lib/site";
import { $, bindSeg, store } from "../ui";
import { avatar } from "./avatar";

export interface Gate {
  /** Resolves to an explanation when it could not be done. */
  create(name: string, minutes: number): Promise<string>;
  /** Whether a room with that code is open. */
  exists(code: string): Promise<string>;
  join(name: string, code: string, password: string): Promise<string>;
  read(text: string): { code: string; password: string };
}
const NAME = "holi.drop.name";
export const HIDE = "holi.drop.hide";

export function showGate(gate: Gate, face: string, guess: string) {
  const root = $("#gate");
  const name = $<HTMLInputElement>("#g-name");
  const code = $<HTMLInputElement>("#g-code");
  const password = $<HTMLInputElement>("#g-pass");
  let minutes = 60;
  let room = "";

  $("#g-face").replaceChildren(avatar(face, 44));
  name.value = store.read<string>(NAME) ?? guess;
  name.onchange = () => {
    name.value = name.value.trim().slice(0, 30) || guess;
    store.write(NAME, name.value);
  };
  const hide = $<HTMLInputElement>("#g-hide");
  hide.checked = DROP_TURN && store.read<boolean>(HIDE) === true;
  hide.onchange = () => store.write(HIDE, hide.checked);
  bindSeg("g-time", (value) => (minutes = Number(value))).set("60");

  function step(next: "start" | "password") {
    root.dataset.step = next;
    $("#g-ask-code").hidden = next !== "start";
    $("#g-ask-pass").hidden = next !== "password";
    (next === "password" ? password : code).focus();
  }
  function wrong(id: string, why: string) {
    const note = $(`#${id}-bad`);
    note.textContent = why;
    note.hidden = !why;
    if (!why) return;
    const box = $(`#${id}`);
    box.classList.remove("shake");
    void box.offsetWidth;
    box.classList.add("shake");
    $<HTMLInputElement>(`#${id}`).select();
  }
  /** One thing at a time: creating while entering would open two rooms. */
  let working = false;
  async function busy(button: HTMLButtonElement, job: () => Promise<void>) {
    if (working) return;
    working = true;
    button.dataset.busy = "";
    try {
      await job();
    } finally {
      working = false;
      delete button.dataset.busy;
    }
  }
  const enter = async (secret: string) => wrong("g-pass", await gate.join(name.value, room, secret));

  root.dataset.wait = "";
  $("#g-create").onclick = () =>
    void busy($("#g-create"), async () => {
      const why = await gate.create(name.value, minutes);
      $("#g-create-bad").textContent = why;
      $("#g-create-bad").hidden = !why;
    });
  code.oninput = () => {
    wrong("g-code", "");
    const found = gate.read(code.value);
    // A whole invitation holds both: nothing left to ask.
    if (found.code && (found.password || code.value.replace(/[\s-]/g, "").length === found.code.length)) $<HTMLFormElement>("#g-ask-code").requestSubmit();
  };
  $("#g-ask-code").onsubmit = (event) => {
    event.preventDefault();
    const found = gate.read(code.value);
    if (!found.code) return wrong("g-code", t("El código tiene 6 letras y números, como K7P-M4X."));
    void busy($("#g-code-go"), async () => {
      const why = await gate.exists(found.code);
      if (why) return wrong("g-code", why);
      room = found.code;
      $("#g-room").textContent = showCode(room);
      wrong("g-pass", "");
      password.value = found.password;
      step("password");
      if (found.password) await enter(found.password);
    });
  };
  $("#g-ask-pass").onsubmit = (event) => {
    event.preventDefault();
    if (password.value.trim()) void busy($("#g-pass-go"), () => enter(password.value));
  };
  $("#g-back").onclick = () => {
    code.value = "";
    step("start");
  };
  return {
    /** The buttons work from here on. */
    ready: () => void delete root.dataset.wait,
    show() {
      delete root.dataset.wait;
      root.hidden = false;
      // It may hold a whole invitation, password included.
      code.value = password.value = "";
      root.dataset.step = "start";
      $("#g-ask-code").hidden = false;
      $("#g-ask-pass").hidden = true;
    },
    hide: () => (root.hidden = true),
    /** Someone opened an invitation link. */
    open(text: string) {
      code.value = text;
      $<HTMLFormElement>("#g-ask-code").requestSubmit();
    },
  };
}
