// The rows of Storage on the Settings screen that are no setting: where every site's files are kept, and where the install's records, each in the one line the install states of it, with nothing to save.
// The bucket or the database bound to the install is named as that alone. A bucket of the person's own is named with its endpoint, the folder the files sit under, and whether a publish's files go straight to it
// or through the install; a database of their own by the host of its address.

import type { ReactNode } from "react";

import { SettingFrame } from "@/settings/row/setting-frame";
import { controlId } from "@/settings/row/setting-row";
import { BUCKET, DATABASE, settingAnchor } from "@/settings/setting-address";

/** The name of each row, and the one short sentence under it, by what an address names the row. */
const WORDS = {
  [BUCKET]: { name: "Bucket", about: "Where every site's files are kept." },
  [DATABASE]: { name: "Database", about: "Where the install's records are kept." },
} as const;

/**
 * Draw one row.
 *
 * @param fact - which row: the bucket's, or the database's
 * @param text - the line the install states of it, as the server answered it
 * @param marked - `true` while an address points the row out
 */
export function FactRow({ fact, text, marked }: { readonly fact: keyof typeof WORDS; readonly text: string; readonly marked: boolean }): ReactNode {
  const { name, about } = WORDS[fact];

  return (
    <SettingFrame name={name} controlId={controlId(fact)} anchor={settingAnchor(fact)} marked={marked} says={[about]} top>
      {/* The line is as high as a control's line, so it reads level with the row's name; a long endpoint breaks where the column ends. */}
      {/* An address that names the row gives it the focus, as a control would take it, so it can take one a script gives and none from the keyboard. */}
      <p id={controlId(fact)} tabIndex={-1} data-slot="fact-line" className="py-1.5 wrap-anywhere outline-none">
        {text}
      </p>
    </SettingFrame>
  );
}
