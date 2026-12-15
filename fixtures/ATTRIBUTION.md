# Item text fixtures

These files are Path of Exile 2 clipboard dumps (what the game copies), kept
here so the parser tests run against real item text.

- Basic `Ctrl+C` text is copied from
  [marconett/poe2-item-canvas-renderer](https://github.com/marconett/poe2-item-canvas-renderer)
  `items/` (MIT). Only the clipboard text is included, not that project's code.
- Advanced `Ctrl+Alt+C` text (mod headers and roll ranges) is copied from the
  template strings in
  [Kvan7/Exiled-Exchange-2](https://github.com/Kvan7/Exiled-Exchange-2)
  `renderer/specs/Parser/items.ts` (MIT). Only the item text is included.

Both upstream projects are MIT. This repository is also MIT. The words on the
items are game text, not either project's code.

`gloves-gloom-fist.txt` is the owner's rare Engraved Bracers, written in that
same advanced-copy layout. The rolls and tiers are the ones Exiled Exchange 2
showed for the item (attack speed T1, fire damage to attacks T2, physical
damage to attacks T3, mana T3, fire res T3, cold res T4, 197 evasion, ilvl 77).
