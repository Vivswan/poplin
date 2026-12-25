// The first row of Storage on the Settings screen, which is no setting: where every site's files are kept, in the one line the install states of it, with nothing to save.
// The bucket bound to the install is named as that alone. One of the person's own is named with its endpoint, the folder the files sit under, and whether a publish's files go straight to it or through the install.

import type { ReactNode } from "react";

import { SettingFrame } from "@/settings/row/setting-frame";
import { controlId } from "@/settings/row/setting-row";
import { BUCKET, settingAnchor } from "@/settings/setting-address";
import type { Settings } from "@/settings/settings-queries";

/** The one short sentence under the row's name. */
const ABOUT = "Where every site's files are kept.";

/** What the install states of its bucket: the line the row shows, and the facts it is made of. A host that says nothing of it answers `null`, and the row is not drawn. */
export type Storage = NonNullable<Settings["storage"]>;

/**
 * Draw the row.
 *
 * @param storage - what the install states of its bucket, as the server answered it
 * @param marked - `true` while an address points the row out
 */
export function BucketRow({ storage, marked }: { readonly storage: Storage; readonly marked: boolean }): ReactNode {
  return (
    <SettingFrame name="Bucket" controlId={controlId(BUCKET)} anchor={settingAnchor(BUCKET)} marked={marked} says={[ABOUT]} top>
      {/* The line is as high as a control's line, so it reads level with the row's name; a long endpoint breaks where the column ends. */}
      {/* An address that names the row gives it the focus, as a control would take it, so it can take one a script gives and none from the keyboard. */}
      <p id={controlId(BUCKET)} tabIndex={-1} data-slot="bucket-line" className="py-1.5 wrap-anywhere outline-none">
        {storage.text}
      </p>
    </SettingFrame>
  );
}
