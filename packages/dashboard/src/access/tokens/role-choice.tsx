// The role a token has, where a person chooses it: Publisher or Admin, the least first, and what each may change.

import type { ReactNode } from "react";

import type { Token } from "@/access/access-queries";
import { ROLE_WORDS } from "@/access/access-values";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** The roles a token can have, the least first. */
const CHOICES = ["publisher", "admin"] as const;

/** What each role may change, said where it is chosen. */
export const ROLES_GIVE = "A publisher changes its own sites only. An admin changes every site, the settings, and who has access.";

/** What the choice is drawn from. */
interface RoleChoiceProps {
  /** The role as it is chosen now. */
  readonly scope: Token["scope"];

  /** `true` while no choice is taken, such as while what was chosen is on its way. */
  readonly disabled?: boolean;

  /** Called with another choice. */
  readonly onChoose: (scope: Token["scope"]) => void;
}

/** Draw the choice of a role. A choice saves nothing by itself: the form around it does. */
export function RoleChoice({ scope, disabled = false, onChoose }: RoleChoiceProps): ReactNode {
  return (
    <ToggleGroup
      aria-label="Can change"
      value={[scope]}
      onValueChange={(value) => (value[0] === undefined ? undefined : onChoose(value[0] as Token["scope"]))}
      variant="outline"
      size="sm"
      spacing={0}
      className="max-md:w-full"
    >
      {CHOICES.map((choice) => (
        <ToggleGroupItem key={choice} value={choice} disabled={disabled} className="w-31 aria-pressed:bg-chosen aria-pressed:font-bold max-md:min-h-10 max-md:w-auto max-md:flex-1">
          {ROLE_WORDS[choice]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
