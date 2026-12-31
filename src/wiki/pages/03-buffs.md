# Buffs, debuffs and levels

Buffs and debuffs come in **levels**. Each level is worth a fixed amount:

| Stat | Per level |
|---|---|
| HP | {{g:+250}} max HP |
| ATK | {{g:+75}} |
| RCV | {{g:+50}} |
| DEF | {{g:+25}} |
| SPD | {{g:+5}} |
| Critical Hit | {{g:+5%}} chance to crit |
| Guard | {{g:+5%}} chance to guard |
| Blow Away | {{g:+5%}} chance to knock back |
| Accuracy down | {{g:+2.5%}} chance to miss |
| Special CT | {{g:+3%}} special charge speed |

## How levels add up

- **Levels from every source add up**, and buffs and debuffs on the same stat **net out**: ATK up Lv 7 and ATK down
  Lv 3 make ATK +4 levels.
- **There is no cap and no floor on the level.** DEF down Lv 8 on a unit with no DEF up is DEF -200. Only the stat
  itself stops: at 0 for DEF and RCV, at 1 for ATK and SPD.
- The **same effect landing again** while the first copy is still running adds its levels for as long as the two
  overlap; each copy ends on its own time.
- The unit cards in the replay show each unit's current levels, and the buff breakdown lists where every level comes
  from.

## How long they last

- **Ability buffs** hold while their owner is on the field, its ability isn't bound, and the ability's condition
  holds. The simulator checks conditions every {{t:20}} and on every KO, entry and HP change. The buffs of a unit that is
  KO'd or Forced Out end with its leaving animation, {{g:56 ticks}} later, or at once when a special did it; Ability Bind
  only pauses them.
- **"The teammate with the highest ATK"** and the like are picked once, before the first turn, among all 8 units
  (one on the bench too), and stay the same all battle. The pick doesn't see the levels its own team's abilities give.
- **Special buffs** last their duration in battle seconds ({{t:40}} a second, counted only while the clock runs); one
  with no duration lasts the rest of the battle.

## HP levels

HP up raises the max HP but not the current HP (heals can then fill it). HP down lowers the max HP and brings the
current HP down to it if it was above. HP levels reach the bench too: all 8 units start the battle at the max HP they
have at that moment. If a unit giving HP falls while they wait, their HP drops with it, and it isn't filled up again when they
come in.

## Half Stats

Half Stats halves ATK, DEF, SPD and RCV (not HP), **buffs included**, rounded down, for its duration. Halving the same stat again adds to its time. Half ATK, Half DEF, Half SPD and
Half RCV halve only that stat.

## Battle rules

A season's rules can give stat levels to a color, class or crew tag ("QCK units: ATK up Lv 4"), damage dealt or taken
percentages to a crew tag, and effects for the last seconds of the battle. They count in battle even where the game's
text says "Combat Power only". The game's own last-30-seconds rule ("Special CT Speed Up & Damage Up") gives
everyone, on both teams, {{g:+30%}} special charge speed (Special CT Lv 10) and {{g:DEF -150}} (DEF Lv -6) for the
last 30 s. Edit the rules for your battle in the rules table, or pick **None** at the top of the list for no season
rules (the game's last-30-seconds boost still counts).
