// The Settings screen: one page that reads from top to bottom, every setting a row under the heading of its group, and one Save for everything that was changed, in a bar under the page while a change waits.
// Storage starts with the rows of the bucket and of the database, and Updates with the row of the version: each is no setting, and takes no Save.

import { Link, useLocation } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useOnePress } from "@/dialog/one-press";
import { useFocusHome } from "@/lib/focus";
import { GET_KEY, useFrame } from "@/lib/frame";
import { useChosenTimeZone } from "@/lib/timezone";
import { HomeProblems } from "@/problems/home-problems";
import { FactRow } from "@/settings/row/fact-row";
import { controlId, SettingRow } from "@/settings/row/setting-row";
import { VersionRow } from "@/settings/row/version-row";
import { BUCKET, DATABASE, settingAnchor, settingOfAnchor, VERSION } from "@/settings/setting-address";
import { boundedBy, isOn } from "@/settings/setting-values";
import { useDraft } from "@/settings/settings-draft";
import { type Row, type Settings, useSettings } from "@/settings/settings-queries";
import { ALERTS, type Block, blocksOf, STORAGE, UPDATES, wordsOf } from "@/settings/settings-words";
import { LeaveGuard } from "@/shared/leave-guard";
import { MiddleColumn } from "@/shared/middle-column";
import { SaveBar } from "@/shared/save-bar";
import { AppShell } from "@/shell/app-shell";

/** A group: its heading over its rows, and a line between it and the group before. */
const GROUP = "mt-5 border-t pt-5 first-of-type:mt-0 first-of-type:border-t-0 first-of-type:pt-0";

/** The look of a group's heading: as large as the screen's title and no larger, and larger than a setting's name. */
const HEADING = "mb-1 text-base leading-6 font-bold";

/** The setting that starts updates by itself, and what its row says while the install holds no key: the switch then starts nothing. */
const [AUTO_UPDATE, NEEDS_KEY] = ["auto_update", `Needs the install's key to work.${GET_KEY}`] as const;

/** The setting the provider's logs follow, and what its row says while the install holds no key: a change then waits for the next upload of the install's code. */
const [PROVIDER_LOGS, AT_NEXT_UPDATE] = ["provider_logs", "Takes effect at the next update or Repair."] as const;

/** How long Save takes no press after a save the install carries to the provider, in milliseconds: each such save is written there by itself, and two sent close together may land in the other order. */
const CARRIED_HOLD = 5000;

/** How long a block an address names stays shaded, in milliseconds. */
const MARKED_FOR = 2000;

/** The waiting changes of the settings, as the blocks need them. */
type Draft = ReturnType<typeof useDraft>;

/** What the line says changes after a repair: the alerts in their block; the rules, where every setting of the block waits for one; and else the waiting settings by their names. The others reach the domain by themselves. */
function waitingWords(block: Block): string {
  if (block.id === ALERTS) return "The alerts change";

  const waiting = block.rows.filter((row) => row.repair).map((row) => wordsOf(row.key).label);
  if (waiting.length === block.rows.length) return "The rules on your domain change";

  return `${new Intl.ListFormat("en").format(waiting)} ${waiting.length === 1 ? "changes" : "change"} on your domain`;
}

/** The line under the heading of a block with settings whose half at the provider waits for the next repair. */
function RepairNote({ block }: { readonly block: Block }): ReactNode {
  return (
    <p className="mb-1 text-muted-foreground">
      {waitingWords(block)} after Repair in{" "}
      <Link to="/domain" className="rounded-sm text-link underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
        Domain
      </Link>
      .
    </p>
  );
}

/** What a row says under its control on an install that holds no key; nothing for any other row, and on an install that holds one. */
function noteOf(key: string, keyed: boolean): string | undefined {
  if (keyed) return undefined;

  if (key === AUTO_UPDATE) return NEEDS_KEY;

  return key === PROVIDER_LOGS ? AT_NEXT_UPDATE : undefined;
}

/** The blocks of the page: every group of settings under its heading, in Storage the bucket and the database over its settings, and in Updates the problems of an update and the version over its settings. */
function Groups({
  settings,
  draft,
  keyed,
  marked,
}: {
  readonly settings: Settings;
  readonly draft: Draft;
  readonly keyed: boolean;
  readonly marked: string | undefined;
}): ReactNode {
  return (
    <>
      {blocksOf(settings.rows).map((block) => (
        <section key={block.id} aria-label={block.heading} className={GROUP}>
          <h2 className={HEADING}>{block.heading}</h2>
          {block.rows.some((row) => row.repair) ? <RepairNote block={block} /> : null}
          {block.id === STORAGE && settings.storage !== null ? <FactRow fact={BUCKET} text={settings.storage.text} marked={marked === BUCKET} /> : null}
          {block.id === STORAGE && settings.database !== null ? <FactRow fact={DATABASE} text={settings.database.text} marked={marked === DATABASE} /> : null}
          {block.id === UPDATES ? <HomeProblems home="settings" className="flex flex-col gap-2 pb-2" /> : null}
          {block.id === UPDATES ? <VersionRow marked={marked === VERSION} /> : null}
          {block.rows.map((row) => (
            <SettingRow
              key={row.key}
              row={waitingOn(boundedBy(row, settings.rows, draft.shown), settings.rows, draft)}
              text={draft.shown(row)}
              refusal={draft.refusals[row.key]}
              onChange={(text) => draft.change(row, text)}
              marked={marked === row.key}
              note={noteOf(row.key, keyed)}
            />
          ))}
        </section>
      ))}
    </>
  );
}

/**
 * A switch as it is drawn while the switch it needs is off, saved or not: it says what to switch on first, and takes no change.
 *
 * @returns the row itself for every other setting, and while the switch it needs is on
 */
function waitingOn(row: Row, rows: readonly Row[], draft: Draft): Row {
  const { needs, needsLine } = wordsOf(row.key);
  const needed = rows.find((other) => other.key === needs);
  if (needed === undefined || needsLine === undefined || isOn(needed, draft.shown(needed))) return row;

  return { ...row, needs: row.needs ?? needsLine };
}

/** What stands in the blocks' place before they are read. */
function Waiting(): ReactNode {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      {[0, 1, 2].map((block) => (
        <div key={block} className="flex flex-col gap-2.5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-80 max-w-full" />
          <Skeleton className="h-8 w-48" />
        </div>
      ))}
    </div>
  );
}

/** Give a control the focus once the page has drawn what a save's answer changed; the page scrolls to it. */
function focus(id: string, options?: FocusOptions): void {
  window.requestAnimationFrame(() => document.getElementById(id)?.focus(options));
}

/**
 * Point out the row the address names, a setting's or a read-only row's, once its block is drawn: the row comes into view, its control takes the focus, and the row is shaded for a moment.
 *
 * @param drawn - whether the blocks are on the page
 * @returns the key of the setting that is pointed out now, or what an address names a read-only row by; none before and after
 */
function useNamedSetting(drawn: boolean): string | undefined {
  const named = useLocation({ select: (location) => settingOfAnchor(location.hash) });
  const [marked, setMarked] = useState<string>();

  useEffect(() => {
    const block = named === undefined || !drawn ? null : document.getElementById(settingAnchor(named));
    if (named === undefined || block === null) return undefined;

    block.scrollIntoView({ block: "center" });
    focus(controlId(named), { preventScroll: true });
    setMarked(named);
    const done = window.setTimeout(() => setMarked(undefined), MARKED_FOR);

    // An address that moves on within that time takes the shade with it: the clock that would is stopped here.
    return () => {
      window.clearTimeout(done);
      setMarked(undefined);
    };
  }, [named, drawn]);

  return marked;
}

/** Draw the Settings screen. */
export function SettingsScreen(): ReactNode {
  useChosenTimeZone();
  const { data: settings, error } = useSettings();
  // A refused setting may be out of sight: its field takes the focus.
  const draft = useDraft(settings?.rows ?? [], (key) => focus(controlId(key)));
  const keyed = useFrame().data.starts;
  const count = draft.pending.length;
  const { busy } = draft;
  const marked = useNamedSetting(settings !== undefined);
  // Save and Discard leave with their bar, and the focus with them: it goes back to the control of the page that had it last.
  const last = useRef<HTMLElement | null>(null);
  const kept = useFocusHome(() => last.current);

  // A second press comes before the page draws its Save as off: one save is sent at a time. A save the install carries to the provider holds the next one back for a moment.
  const { press: send, busy: pressed } = useOnePress(async () => {
    if ((await draft.save()) === "carried") await new Promise((resolve) => window.setTimeout(resolve, CARRIED_HOLD));
  });
  const save = (event: FormEvent): void => {
    event.preventDefault();
    if (!busy && count > 0) send();
  };

  return (
    <AppShell current="settings" heading="Settings">
      <form onSubmit={save} noValidate aria-label="Settings" className="flex min-h-0 flex-1 flex-col" {...kept}>
        <div
          onFocusCapture={(event) => {
            last.current = event.target;
          }}
          className="line-room relative min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-12 [scrollbar-gutter:stable] max-md:px-4"
        >
          <MiddleColumn>
            <p className="mb-5 text-muted-foreground">How this install treats new sites, visitors, limits, and updates.</p>
            {error === null ? null : <p className="py-8 text-muted-foreground">{error.message}</p>}
            {settings === undefined && error === null ? <Waiting /> : null}
            {settings === undefined ? null : <Groups settings={settings} draft={draft} keyed={keyed} marked={marked} />}
          </MiddleColumn>
        </div>
        <SaveBar count={count} busy={busy || pressed} onDiscard={draft.discard} />
      </form>
      <LeaveGuard unsaved={count > 0} />
    </AppShell>
  );
}
