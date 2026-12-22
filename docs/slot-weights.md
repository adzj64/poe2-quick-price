# How a rare is priced

The weights live in `src/mods.ts`. They are a short table, not a crawl of the trade site. A mod is kept when its score is at least 50. Score 80 or more is an anchor: the search lowers its minimum before it will drop it. A protected mod (attack speed, a real flat damage roll, a total elemental resistance of 55 or more, +skill levels, a granted skill such as `Grants Skill: Level 18 Blazing Vortex`, boot movement speed, a big life roll on armour, T1 rarity or a large flat defence on jewellery, and any desecrated or crafted mod) is not dropped. Item level and filler such as evasion are dropped first. Roll minimums stay at 85–90%. Granted skill levels and `+# to Level of all ... Skills` keep that exact integer as the search minimum. They are not scaled to 80–90% the way a damage or speed roll is. On a unique, a `(rune)` line from a socket is left out of the roll filters.

Tier multiplies the score: T1 ×1.2, T2 ×1.1, T3 ×1, T4 ×0.82, T5 and worse ×0.68. Two or more elemental resist sources become one `+#% total Elemental Resistance` pseudo. `+#% to all Elemental Resistances`, including a socketed rune, counts as three times its roll. Two leftover `to all Elemental Resistances` lines become `+#% total to all Elemental Resistances`. A rare is searched in its trade category, Gloves for gloves, rather than locked to one base. Added `X to Y` damage is filtered on the average roll.

## Where this came from

- Exiled Exchange 2's price-check notes (`docs/price-check.md` in Kvan7/Exiled-Exchange-2): do not tick every mod, prefer pseudo totals for resistances, and use the trade equipment filters for armour, evasion, and energy shield. Their parser (`advanced-mod-desc.ts`) is why a `(desecrated)` line and a Desecrated header use the desecrated stat group, and a crafted, Verisium, Forgemark, or alloy header uses the crafted group. If that group has no such stat, the desecrated twin is used, then the explicit one.
- Gloves roll local attack speed (`local_attack_speed_+%`, trade id `explicit.stat_210067635`). That is the same stat poe2db lists on gloves, quivers, and weapons (Otaku Dojo, "of Skill" / `LocalIncreasedAttackSpeed1`). If a search with the local id finds nothing, the next try uses the global id.
- r/PathOfExile2: price the mods a buyer pays for and leave the rest unticked ([how to spot good loot](https://www.reddit.com/r/PathOfExile2/comments/1hxzpmx/how_to_spot_good_loot_in_endgame/), [giga gloves](https://www.reddit.com/r/PathOfExile2/comments/1ql3y89/did_i_found_giga_gloves/), [pricing a stash](https://www.reddit.com/r/PathOfExile2/comments/1udei8x/overwhelmed_by_stashlootpricing/)). The repeated list is attack speed and flat damage on gloves, movement speed on boots, life and defences on body armour, and +skills, crit, and rarity on jewellery and quivers. Accuracy, light radius, and stun threshold are filler.

## Slot table

| Slot | Protected, in order | Then, if the roll is real | Left out |
| --- | --- | --- | --- |
| Gloves | Attack speed, flat damage to attacks | Total elemental resistance, life, evasion or energy shield | Mana, a much smaller second damage roll, accuracy |
| Boots | Movement speed | Life, resistances, defences | |
| Body, helmet | Life at 60 or more | Resistances, energy shield, armour, evasion | Stun threshold, light radius |
| Quiver, bow, crossbow, mace, other weapons | Flat damage, attack speed, +skill levels, crit at 15% or more | A second element if it is close to the first, poison magnitude | Accuracy, light radius |
| Wand, staff, sceptre, focus | Spell damage, cast speed, +skill levels | Life, energy shield | |
| Ring, amulet, belt | T1 rarity, flat evasion or armour or energy shield of 50 or more, +skills | Resistances, flat damage, attributes only when the roll is large | Light radius, mana regeneration |
| Jewel | The same attack, spell, and rarity mods as the gear they imitate | | |
| Shield | Spell damage or cast speed, life | Defences, resistances | |

poe.ninja's PoE 2 exchange categories, from their API docs on 15 Dec 2026, are Currency, Fragments, Abyss, UncutGems, LineageSupportGems, Essences, SoulCores, Idols, Runes, Ritual, Expedition, Delirium, Breach, Verisium, and Forgemarks. A stackable that is missing from all of them is priced from one bulk-exchange search (`POST /api/trade2/exchange/poe2/{league}`), paying exalted.
