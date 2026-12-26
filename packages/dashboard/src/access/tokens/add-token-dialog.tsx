// The dialog that makes a token here: its name, its role, when it expires, and Add. The token is then shown this once, with Copy, and never again: the list holds its record alone.
// While the answer to Add is on its way the dialog is inert, closes by no way, and holds a move inside the console: what was sent is what the token is made of, and the token is shown to the one who asked.
// A machine a person sits at logs itself in instead, and its token never passes through a clipboard: the command stands at the dialog's foot.

import { MAX_NOTE_LENGTH } from "@poplin/core/src/actions/access/manage-tokens";
import { defaultExpiry } from "@poplin/core/src/auth/tokens";
import { useBlocker } from "@tanstack/react-router";
import { CopyIcon } from "lucide-react";
import { type FormEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

import type { AccessActions, Added, Made } from "@/access/access-actions";
import type { Token } from "@/access/access-queries";
import { computerName, SCOPE_WORDS } from "@/access/access-values";
import { ExpiresChoice } from "@/access/tokens/expires-choice";
import { LoginCommand } from "@/access/tokens/login-command";
import { ROLES_GIVE, RoleChoice } from "@/access/tokens/role-choice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { type Expiry, sentFor } from "@/dialog/expiry/expiry-moments";
import { useOnePress } from "@/dialog/one-press";
import { thenHome } from "@/lib/focus";
import { expiryOf } from "@/lib/sites";
import { leaves } from "@/shared/leave-guard";
import { PanelFact, PanelFacts } from "@/shared/side-panel";

/** The two variables a machine takes the token in, which the CLI reads before its saved login. */
const VARIABLES = { server: "POPLIN_SERVER", token: "POPLIN_TOKEN" } as const;

/** What the dialog says of a machine a person sits at, which logs itself in instead. */
const SITTING_AT = "For a machine you sit at, run this instead; it then waits here for Review.";

/** What the dialog says once the token is made. */
const SHOWN_ONCE = "Copy it now: it is shown this once.";

/** What the dialog is drawn from. */
interface AddTokenDialogProps {
  /** Which opening of the dialog this is; `undefined` shows no dialog. Each opening starts blank, and the token of the one before is gone with it. */
  readonly opening: number | undefined;

  /** The changes of the screen. */
  readonly actions: AccessActions;

  /** Called when the dialog ends: Done, Cancel, Escape, or a press outside. */
  readonly onClose: () => void;
}

/** What the inside of the dialog is drawn from. */
interface AddTokenFormProps extends Omit<AddTokenDialogProps, "opening"> {
  /** Whether the answer to Add is on its way, told to the dialog around the form: it then closes by no way until the answer came. */
  readonly pending: RefObject<boolean>;
}

/** A refusal of what was sent, with the field it is about. */
type Refusal = Extract<Added, { readonly kind: "refused" }>;

/** The token, shown this once: in a field a screen reader names, with Copy, its record as the list will show it, and the two variables a machine takes it in. */
function MadeToken({ made, onCopy, onClose }: { readonly made: Made; readonly onCopy: AccessActions["copyToken"]; readonly onClose: () => void }): ReactNode {
  const { token, record } = made;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">Token added</DialogTitle>
        <DialogDescription>{SHOWN_ONCE}</DialogDescription>
      </DialogHeader>
      <Field className="gap-1.5">
        <FieldLabel className="font-normal">Token</FieldLabel>
        <div className="flex items-center gap-1">
          <Input readOnly value={token} spellCheck={false} className="min-w-0 flex-1 font-mono text-xs" onFocus={(event) => event.currentTarget.select()} />
          <Button type="button" variant="ghost" size="sm" aria-label="Copy the token" className="shrink-0 pointer-coarse:min-h-10" onClick={() => void onCopy(token)}>
            <CopyIcon data-icon="inline-start" />
            Copy
          </Button>
        </div>
        <FieldDescription className="text-[13px]">
          Set it as <code>{VARIABLES.token}</code> on the machine, with <code>{VARIABLES.server}</code>={window.location.origin}.
        </FieldDescription>
      </Field>
      <PanelFacts>
        <PanelFact name="Name">
          <span className="wrap-anywhere">{computerName(record.note).shown}</span>
        </PanelFact>
        <PanelFact name="Can change">{SCOPE_WORDS[record.scope]}</PanelFact>
        <PanelFact name="Expires">{expiryOf(record.expires)}</PanelFact>
      </PanelFacts>
      <DialogFooter>
        <Button type="button" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}

/** The name of the token: what the list shows it as. */
function NameField({
  name,
  refusal,
  disabled,
  field,
  onType,
}: {
  readonly name: string;
  readonly refusal: string | undefined;
  readonly disabled: boolean;
  readonly field: RefObject<HTMLInputElement | null>;
  readonly onType: (name: string) => void;
}): ReactNode {
  return (
    <Field invalid={refusal !== undefined} className="gap-1.5">
      <FieldLabel className="font-normal">Name</FieldLabel>
      <Input ref={field} value={name} disabled={disabled} aria-required autoComplete="off" maxLength={MAX_NOTE_LENGTH} placeholder="build server" className="max-md:h-10" onChange={(event) => onType(event.target.value)} />
      <div className="min-h-5 max-md:min-h-10">
        {refusal === undefined ? (
          <FieldDescription className="text-[13px]">What the machine or agent is, as the list shows it.</FieldDescription>
        ) : (
          <FieldError className="text-[13px]">{refusal}</FieldError>
        )}
      </div>
    </Field>
  );
}

/**
 * The inside of the dialog for one opening. It starts blank, at the role Publisher, and at the expiry of that role; once the token is made, it shows the token.
 *
 * While the answer to Add is on its way nothing in the form takes a change, and the dialog does not close: a token made meanwhile would be live and shown to nobody, or made with a role the form no longer shows.
 */
function AddTokenForm({ actions, onClose, pending }: AddTokenFormProps): ReactNode {
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Token["scope"]>("publisher");
  // When the token expires: what the person picked, and until they pick, what a token of the chosen role lasts, counted from the moment the dialog opened.
  const [opened] = useState(() => Date.now());
  const [picked, setPicked] = useState<Expiry>();
  const expires = picked ?? defaultExpiry(scope, opened);
  const [refusal, setRefusal] = useState<Refusal>();
  const [made, setMade] = useState<Made>();
  const { press: add, busy } = useOnePress(async (): Promise<void> => {
    const added = await actions.addToken({ note: name.trim(), scope, expires: sentFor(expires) });
    if (added.kind === "done") return setMade(added);

    setRefusal(added);
  });
  pending.current = busy;
  // A move inside the console, Back among them, is held the same way: not taken, with no question, so the answer finds the form and shows the token. The tab's own close is not held.
  useBlocker({ shouldBlockFn: leaves, disabled: !busy, enableBeforeUnload: false });
  // A refused name takes the focus once the field takes typing again: it is off until the answer is in, and `busy` clears after the answer was taken in.
  useEffect(() => {
    if (!busy && refusal?.about === "note") field.current?.focus();
  }, [busy, refusal]);
  const type = (typed: string): void => {
    setName(typed);
    setRefusal(undefined);
  };
  const choose = (next: Expiry): void => {
    setPicked(next);
    setRefusal(undefined);
  };
  // A refusal is about what was sent: a role chosen since moves the expiry, so it leaves as well.
  const pick = (next: Token["scope"]): void => {
    setScope(next);
    setRefusal(undefined);
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    add();
  };

  if (made !== undefined) return <MadeToken made={made} onCopy={actions.copyToken} onClose={onClose} />;

  // A refusal about the name is said at the name; any other, about the expiry or the whole, under the facts.
  const atName = refusal?.about === "note" ? refusal.sentence : undefined;
  const elsewhere = refusal !== undefined && atName === undefined ? refusal.sentence : undefined;

  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <DialogTitle className="pr-8">Add a token</DialogTitle>
        <DialogDescription>For a build server, a script, or an agent on another machine.</DialogDescription>
      </DialogHeader>
      <NameField name={name} refusal={atName} disabled={busy} field={field} onType={type} />
      <PanelFacts>
        <dt className="flex min-h-7 items-center text-muted-foreground max-md:col-span-2 max-md:min-h-0">Can change</dt>
        <dd className="flex min-h-7 items-center max-md:col-span-2">
          <RoleChoice scope={scope} disabled={busy} onChoose={pick} />
        </dd>
        <PanelFact name="Expires">
          <ExpiresChoice expires={expires} scope={scope} disabled={busy} onChoose={choose} />
        </PanelFact>
      </PanelFacts>
      <p className="text-[13px] text-muted-foreground">{ROLES_GIVE}</p>
      {elsewhere === undefined ? null : (
        <Field invalid>
          <FieldError>{elsewhere}</FieldError>
        </Field>
      )}
      <div className="flex flex-col gap-2 border-t pt-4">
        <p className="text-[13px] text-muted-foreground">{SITTING_AT}</p>
        <LoginCommand onCopy={actions.copyCommand} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || name.trim() === ""}>
          Add
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Draw the dialog that makes a token over the list. */
export function AddTokenDialog({ opening, actions, onClose }: AddTokenDialogProps): ReactNode {
  // The opening stays while the dialog closes, so it does not empty as it fades.
  const last = useRef(opening);
  if (opening !== undefined) last.current = opening;

  // Whether the answer to Add is on its way, as the form tells it: a close asked for meanwhile, by Cancel, Close, Escape, or a press outside, is refused.
  const pending = useRef(false);
  const shown = last.current;
  const closing = (open: boolean, details: { readonly cancel: () => void }): void => {
    if (open) return;

    if (pending.current) details.cancel();
    else onClose();
  };

  return (
    <Dialog open={opening !== undefined} onOpenChange={closing}>
      <DialogContent className="gap-4 sm:max-w-md" finalFocus={thenHome()}>
        {shown === undefined ? null : <AddTokenForm key={shown} actions={actions} onClose={onClose} pending={pending} />}
      </DialogContent>
    </Dialog>
  );
}
