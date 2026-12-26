// What is done on the Access screen: a waiting login is allowed or denied, a person is added or taken out, a token is made, removed, or told to expire at another moment, every browser is signed out. Each change is sent and its result said in one line.

import type { InferRequestType } from "hono/client";

import type { Review, Token } from "@/access/access-queries";
import { type Expiry, sentFor } from "@/dialog/expiry/expiry-moments";
import { answerOf, api, Refused } from "@/lib/api";
import { copy, sayDone, sayRefused, send, unsay } from "@/lib/notify";

/** What each decision says once it is done. */
const DECIDED = {
  allowed: "Approved. Its token shows here in a few seconds.",
  lowered: "Approved as a publisher, for its own sites only. Its token shows here in a few seconds.",
  denied: "Denied. The machine was not logged in.",
} as const;

/** What a sign-out of everyone says once it is done: the login in front takes some seconds to ask again, and the page works until then. */
const SIGNED_OUT = "Everyone is signed out. This can take a few seconds.";

/** How long after a login is allowed its computer has surely asked for its token, in milliseconds: it asks every five seconds. */
const COLLECTED_AFTER_MS = 6000;

/** The code of the refusal that says a token no longer works: there is nothing left to choose for it. */
const TOKEN_GONE = "token_gone";

/** What a person's change says once it is done; the sentence of a change that did not reach the domain's login follows it. */
const PEOPLE_SAID = {
  added: "Added.",
  removed: "Removed.",
  gone: "That user was removed already.",
} as const;

/** The name of the line that says a person was added: the line is taken away under it once the person is out again, since its Undo then has nobody to take out. */
function addedLine(email: string): string {
  return `added ${email}`;
}

/** What follows "Added." once the login lets the new user in: nobody mails them, so the line names the address to pass on. */
function passOn(): string {
  return `Send them ${window.location.origin}: poplin sends no mail.`;
}

/** What a decision about a login asks for, as its route takes it: the login's id, and to keep the computer out, or to let it in with what it may change and the code the person typed or pasted. */
export type Decision = InferRequestType<typeof api.logins.decide.$post>["json"];

/** How a decision ended. `code` is a refusal of what was typed, with its sentence to say at the field; `gone` a login that no longer waits; `refused` any other refusal. The last two were said in a line. */
export type Decided = { readonly kind: "done" | "gone" | "refused" } | { readonly kind: "code"; readonly sentence: string };

/** What a token made on the screen asks for, as its route takes it: its name, its role, and when it expires. */
export type NewToken = InferRequestType<typeof api.tokens.add.$post>["json"];

/** A token that was made: the token itself, which is shown this once, and its record, as the list will show it. */
export type Made = { readonly kind: "done"; readonly token: string; readonly record: Token };

/** How adding a token ended: the token with its record, or a refusal with the field it is about, which is said at that field. */
export type Added = Made | { readonly kind: "refused"; readonly about: string | null; readonly sentence: string };

/** The changes of the Access screen. */
export interface AccessActions {
  /** Allows or denies the login under review. `asked` is what that login asked to change: a done decision that gives it less says so. */
  readonly decide: (decision: Decision, asked: Review["scope"]) => Promise<Decided>;

  /** Adds a person. It answers the sentence of a refusal, which is shown at the field, or nothing when the person was added. */
  readonly addPerson: (email: string) => Promise<string | undefined>;

  /** Takes a person out. */
  readonly removePerson: (email: string) => Promise<void>;

  /** Makes a token here. It answers the token, which is shown this once, or the refusal with the field it is about; the list reads again once the token is made. */
  readonly addToken: (request: NewToken) => Promise<Added>;

  /** Removes a token, which stops working at once. */
  readonly removeToken: (token: Token) => Promise<void>;

  /** Sets when a token that works expires. It answers the sentence of a refusal, which is shown in the dialog, or nothing when it is saved and when the token is gone, which is said in a line. */
  readonly changeExpiry: (token: Token, expires: Expiry) => Promise<string | undefined>;

  /** Copies the command that logs a computer in, and says so. */
  readonly copyCommand: (command: string) => Promise<void>;

  /** Copies a token that was just made, and says so. */
  readonly copyToken: (token: string) => Promise<void>;

  /** Ends every login of the dashboard and of private sites, this one too, and says so. The page stays: the login in front asks again within some seconds. */
  readonly signEveryoneOut: () => Promise<void>;
}

/** The line of a done decision: a computer that asked for everything and got less is told apart. */
function decisionWords(decision: Decision, asked: Review["scope"]): string {
  if (!decision.allow) return DECIDED.denied;

  return asked === "admin" && decision.scope === "publisher" ? DECIDED.lowered : DECIDED.allowed;
}

/** The line of a person who was taken out: the word that it is done, and after it what the server says of a change that did not reach the domain's login. */
function peopleWords(done: string, note: string | null): string {
  return note === null ? done : `${done} ${note}`;
}

/**
 * Send when a token that works expires from now on, and say that it is saved.
 *
 * @param onChanged - called once the token is saved or turned out to be gone, so the list reads again
 * @returns the sentence of a refusal, which is said where the moment was chosen, so the choice is kept for another try; nothing when it is saved, and for a token that is gone, which is said in a line
 */
async function changeExpiry(token: Token, expires: Expiry, onChanged: () => void): Promise<string | undefined> {
  try {
    await answerOf(api.tokens[":token"].expiry.$post({ param: { token: token.id }, json: { expires: sentFor(expires) } }));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;

    if (error.code !== TOKEN_GONE) return error.message;

    sayRefused(error.message);
    onChanged();

    return undefined;
  }

  onChanged();
  sayDone("Saved.");

  return undefined;
}

/**
 * Build the changes of the Access screen.
 *
 * @param onChanged - called after every done change, and after a login turned out to be gone, so the lists read again
 * @param onUsersChanged - called after a person was added or taken out, which the domain may then wait a repair for, so what is said of the domain reads again
 */
export function accessActions(onChanged: () => void, onUsersChanged: () => void): AccessActions {
  // A person someone else took out meanwhile is gone as asked: that is said plainly, and is no refusal.
  const removePerson: AccessActions["removePerson"] = async (email) => {
    let note: string | null;

    try {
      ({ note } = await answerOf(api.people.remove.$post({ json: { login: email } })));
    } catch (error) {
      if (!(error instanceof Refused)) throw error;

      if (error.code !== "not_a_user") return sayRefused(error.message);

      onChanged();
      unsay(addedLine(email));

      return sayDone(PEOPLE_SAID.gone);
    }

    onChanged();
    onUsersChanged();
    unsay(addedLine(email));
    sayDone(peopleWords(PEOPLE_SAID.removed, note));
  };

  return {
    removePerson,
    decide: async (decision, asked) => {
      try {
        await answerOf(api.logins.decide.$post({ json: decision }));
      } catch (error) {
        if (!(error instanceof Refused)) throw error;

        if (error.code === "not_confirmed") return { kind: "code", sentence: error.message };

        sayRefused(error.message);
        if (error.code !== "no_such_login") return { kind: "refused" };

        onChanged();

        return { kind: "gone" };
      }

      onChanged();
      // An allowed computer asks for its token every few seconds: the tokens are read once more when it has had the time.
      if (decision.allow) window.setTimeout(onChanged, COLLECTED_AFTER_MS);

      sayDone(decisionWords(decision, asked));

      return { kind: "done" };
    },
    addPerson: async (email) => {
      // A refused email is said at its field, where it is corrected.
      try {
        const added = await answerOf(api.people.add.$post({ json: { login: email } }));
        onChanged();
        onUsersChanged();
        sayDone(PEOPLE_SAID.added, { run: () => void removePerson(added.login), id: addedLine(added.login), next: added.note ?? passOn() });

        return undefined;
      } catch (error) {
        if (error instanceof Refused) return error.message;

        throw error;
      }
    },
    addToken: async (request) => {
      // A refused name or moment is said at its field, where it is corrected.
      try {
        const added = await answerOf(api.tokens.add.$post({ json: request }));
        onChanged();

        return { kind: "done", token: added.token, record: added.record };
      } catch (error) {
        if (error instanceof Refused) return { kind: "refused", about: error.about, sentence: error.message };

        throw error;
      }
    },
    removeToken: async (token) => {
      const done = await send(api.tokens[":token"].remove.$post({ param: { token: token.id }, json: {} }));
      if (done === undefined) return;

      onChanged();
      sayDone("Revoked. Its token works nowhere now.");
    },
    changeExpiry: (token, expires) => changeExpiry(token, expires, onChanged),
    copyCommand: (command) => copy(command, { done: "Copied.", failed: "Not copied. Select the command and copy it." }),
    copyToken: (token) => copy(token, { done: "Copied.", failed: "Not copied. Select the token and copy it." }),
    signEveryoneOut: async () => {
      const done = await send(api.settings["sign-everyone-out"].$post({ json: {} }));
      if (done !== undefined) sayDone(SIGNED_OUT);
    },
  };
}
