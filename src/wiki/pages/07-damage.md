# Hits and damage

## The dice of a regular hit

Every regular hit rolls these dice, in this order. Specials roll none of them.

| Step | Whose roll | Chance | Effect |
|---|---|---|---|
| 1. Miss | the attacker | {{m:9%}} + 2.5% per Accuracy down level | No damage, and none of the dice below count |
| 2. Guard | the target | {{g:5.5%}} + 5% per Guard level | The target's DEF **counts double** for this hit |
| 3. Critical hit (also on a guarded hit) | the attacker | {{g:5%}} + 5% per Critical Hit level | Damage x1.5 |
| 4. Blow Away (after the damage) | the attacker | {{g:5%}} + 5% per Blow Away level | Knock-back (see [Knock-back](#knockback)) |

Over 431 measured hits the game came out at {{m:4.2%}} crits, about {{m:6%}} guards, {{m:10.4%}} misses and
{{m:5.6%}} knock-backs.

## The damage of a regular hit

Work through these steps in order. Each step rounds down.

| Step | What happens | Calculation |
|---|---|---|
| 1. Raw damage | Start from the attacker's ATK. | ATK x attack type (Normal 0.6, Power 0.9, Full 1.5), then x1.5 if it is a critical hit (rounded down after each) |
| 2. DEF cut | The target's DEF cuts the damage (see the curve below). A guard counts DEF double. | raw / (1 + DEF² / 50,000) |
| 3. Battle rules | The season's rules: damage dealt (by the attacker's tag), damage taken (by the target's tag). | x each percentage |
| 4. Resistance | The target's resistance to the attacker's color or class, and its Rumble key's cut. | x (1 - cut) |
| 5. Damage boost | The attacker's boost against the target's color or class. | x (1 + boost) |
| 6. Rumble key | The attacker's Rumble key bonus. | x (1 + bonus) |

This formula reproduces the game's damage numbers {{m:to the point}} in recordings of gameplay. ATK and DEF include their buff levels (ATK +75 and DEF +25 per level).
DEF never goes below 0.

## The DEF curve

DEF cuts damage by a share that grows fast at first and then levels off:

| DEF | Damage taken |
|---|---|
| 0 | 100% |
| 100 | 83% |
| 200 | 56% |
| 300 | 36% |
| 500 | 17% |
| 700 | 9% |

::diagram defcurve

A guard doubles the target's DEF for that hit: a unit with 300 DEF takes 36% normally but only 12% (as if it had
600 DEF) when it guards.

## Special damage

- **ATK-based:** ATK x the special's multiplier, rounded down, then the same DEF curve and percentages as a regular
  hit. No attack type multiplier, no dice.
- **Ignoring DEF:** skips the DEF step.
- **Fixed damage:** the amount itself, ignoring DEF.
- **Percentage damage:** a share of the target's current HP.
- **Spread:** the amount is split evenly over everyone hit.
- The rule, resistance and key percentages apply to every kind of special damage.
- Damage that ignores DEF (fixed damage, DEF-ignoring specials, Damage over Time) also ignores Shields and Damage
  Reflect. Percentage damage is worked out on the unit's HP as usual, and a Shield then soaks it.
- A special's effects happen in the order they are listed, so a special's own DEF down lands before its damage.
- There is no color advantage in Rumble other than resistances, damage boosts and Rumble keys.

## Shields, Reflect and Counter

- **Shield:** soaks {{g:600}} HP of damage per level. A hit larger than what is left breaks the Shield and still does
  no damage to the unit. Shields from several sources add up.
- **Damage Reflect:** while it lasts the unit takes a stated share less damage and sends a stated multiple back, for
  regular hits and special damage alike.
- **Counter:** when hit by a **regular attack**, the unit sends damage back: 1x the incoming damage unless stated.
- What Reflect and Counter send back is the incoming damage **before the defender's DEF**, times the multiple, then
  reduced by the original attacker's own DEF.

## Damage over Time

5% of max HP per level, taken each time the unit starts a regular action (attack, heal or a Confused attack), **not**
when it fires its special. Its damage lands as it arrives at its spot, and it then stands stunned for {{m:33 ticks}}
before acting. Levels from several sources add up to at most {{m:Lv 10}}. It ignores DEF.
