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

`gloves-gloom-fist.txt`, `quiver-agony-rod.txt`, and `ring-dragon-finger.txt`
are the owner's items, written in that same advanced-copy layout from the
tooltip and the Exiled Exchange 2 panel. They are not raw clipboard dumps.
`currency-collarbone.txt` is the stackable Abyss bone from the same session.
`unique-flame-of-hope.txt` is the owner's unique Tribal Bow from the 22 Dec 2026 home test, written in the same advanced-copy layout. It is not a raw clipboard dump.
`gloves-gloom-fist-runed.txt` is the owner's Engraved Bracers from the same day's price check, including the socketed `+6% to all Elemental Resistances` rune. It is written in the advanced-copy layout from the tooltip. It is not a raw clipboard dump.
