import { LogInIcon } from "lucide-react";
import type { DemoLink } from "../lib/demo.ts";
import { Menu, MenuContent, MenuLinkItem, MenuTrigger } from "../ui/menu.tsx";

/** What the icon link says of itself: its hover title, its name to a screen reader, and the words typing walks to. */
const LOGIN = "Log in to the dashboard";

interface Props {
  /** The demo on each kind of install, in the order the menu lists them, with the install's dashboard where the build gave one. */
  links: readonly DemoLink[];
}

/** The header's Demo entry when the demo runs on both kinds of install: a button whose menu links to each, and at a row's end to that install's dashboard. */
export function DemoMenu({ links }: Props): React.ReactElement {
  return (
    <Menu>
      <MenuTrigger>Demo</MenuTrigger>
      <MenuContent>
        {links.map((link) => (
          <div key={link.label} className="flex items-center">
            <MenuLinkItem href={link.href} className="flex-1">
              {link.label}
            </MenuLinkItem>
            {link.dashboard !== undefined && (
              <MenuLinkItem href={link.dashboard} className="px-[8px]" label={LOGIN} aria-label={LOGIN} title={LOGIN}>
                <LogInIcon className="text-muted-foreground" />
              </MenuLinkItem>
            )}
          </div>
        ))}
      </MenuContent>
    </Menu>
  );
}
