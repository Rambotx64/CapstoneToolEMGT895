// Modal dialogs for confirming an action or entering a name. Built on <dialog>, which keeps focus
// inside while open and closes on Escape. Callers put focus back where it belongs afterwards,
// because the control that opened the dialog may have been redrawn or removed.

import { el } from "./dom.js";

let dialog = null;

function open(children, { onSubmit, initialFocus }) {
  if (!dialog) {
    dialog = el("dialog", { class: "dialog", "aria-labelledby": "dialogTitle" });
    document.body.append(dialog);
  }
  const form = el("form", { novalidate: "" }, ...children);
  dialog.replaceChildren(form);

  return new Promise((resolve) => {
    let result = null;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const outcome = onSubmit();
      if (outcome === undefined) return; // stays open, for example to show an error
      result = outcome;
      dialog.close();
    });
    form.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => resolve(result), { once: true });
    dialog.showModal();
    initialFocus?.focus();
    if (initialFocus instanceof HTMLInputElement) initialFocus.select(); // typing replaces the old text
  });
}

function buttons(confirmLabel, confirmClass) {
  const cancel = el("button", { type: "button", "data-cancel": "" }, "Cancel");
  const confirm = el("button", { type: "submit", class: confirmClass }, confirmLabel);
  return { cancel, confirm, row: el("div", { class: "dialog-actions" }, cancel, confirm) };
}

/**
 * Asks to confirm an action that loses something, such as a plant or unsaved changes. title and
 * message are arrays of strings and nodes, set as text; details, if given, are nodes shown after the
 * message, such as a list. Focus starts on Cancel, so pressing Enter straight away loses nothing.
 * danger styles the confirm button for an action that can't be undone.
 * Resolves true if confirmed, false if cancelled.
 */
export async function confirmAction({ title, message, details = [], confirmLabel, danger = false }) {
  const { cancel, row } = buttons(confirmLabel, danger ? "danger" : "primary");
  const result = await open(
    [el("h2", { id: "dialogTitle" }, ...title), el("p", {}, ...message), ...details, row],
    { onSubmit: () => true, initialFocus: cancel },
  );
  return result === true;
}

/**
 * Asks for a name. check(value) returns an error message, shown in the dialog, or null to accept.
 * Resolves the trimmed name, or null if cancelled.
 */
export function askName({ title, label, value, maxLength, confirmLabel, check }) {
  const input = el("input", {
    id: "dialogInput",
    type: "text",
    maxlength: maxLength,
    autocomplete: "off",
    "aria-describedby": "dialogError",
  });
  input.value = value;
  const error = el("p", { class: "field-error", id: "dialogError", role: "alert", hidden: "" });
  const { row } = buttons(confirmLabel, "primary");
  input.addEventListener("input", () => {
    error.hidden = true;
    input.removeAttribute("aria-invalid");
  });

  return open(
    [
      el("h2", { id: "dialogTitle" }, ...title),
      el("div", { class: "field" }, el("label", { for: "dialogInput" }, label), input, error),
      row,
    ],
    {
      initialFocus: input,
      onSubmit() {
        const problem = check(input.value);
        if (!problem) return input.value.trim();
        error.textContent = problem;
        error.hidden = false;
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return undefined;
      },
    },
  );
}
