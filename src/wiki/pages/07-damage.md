# Hits and damage

## The dice of a regular hit

Every regular hit rolls these dice, in this order. Specials roll none of them.

| Step | Whose roll | Chance | Effect |
|---|---|---|---|
| 1. Miss | the attacker | {{g:5%}} + 2.5% per Accuracy down level | No damage, and none of the dice below count |
| 2. Guard | the target | {{g:10%}} + 5% per Guard level | The target's DEF **counts double** for this hit |
| 3. Critical hit (also on a guarded hit) | the attacker | {{g:10%}} + 5% per Critical Hit level | Damage x1.5 |
| 4. Blow Away (after the damage) | the attacker | {{g:10%}} + 5% per Blow Away level | Knock-back (see [Knock-back](#knockback)) |

These chances fit the recorded dice of {{g:429 attacks}} in 15 real battles exactly.

## The damage of a regular hit

Work through these steps in order. Steps 3 to 6 are multiplied together and rounded down once.

| Step | What happens | Calculation |
|---|---|---|
| 1. Raw damage | Start from the attacker's ATK. | ATK x attack type (Normal 0.6, Power 0.9, Full 1.5), then x1.5 if it is a critical hit (rounded down after each) |
| 2. DEF cut | The target's DEF cuts the damage (see the curve below). A guard counts DEF double. | raw / (1 + DEF² / 50,000), rounded down |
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
- **Random damage** ("100 to 2,100"): a whole number in between, reduced by DEF.
- **Percentage damage:** a share of the target's current HP.
- **Spread:** the amount is split evenly over everyone hit.
- The rule, resistance and key percentages apply to every kind of special damage.
- **Only DEF-ignoring specials go past a Shield.** Fixed, random and percentage damage, Damage over Time and an HP cost
  are soaked by it.
- **At the edge of the range** damage and healing get weaker (see [Specials](#specials)).
- Special damage is at least 1.
- A special's effects happen in the order they are listed, so a special's own DEF down lands before its damage.
- There is no color advantage in Rumble other than resistances, damage boosts and Rumble keys.

## Shields, Reflect and Counter

- **Shield:** soaks {{g:600}} HP of damage per level. A hit larger than what is left breaks the Shield and still does
  no damage to the unit. A special's Shield replaces the one an earlier special gave; it adds to an ability's Shield and is used
  up first. Of several units' ability Shields only the first counts.
- **Damage Reflect:** while it lasts the unit takes a stated share less damage and sends a stated multiple back, for
  regular hits and special damage alike.
  What it sends back is a share of the damage it took; the attacker's DEF and Shield don't reduce it.
- **Counter:** after a **regular attack** on it, hit or miss, the unit strikes back with its **own ATK** x the stated amount
  (1 unless stated), reduced by the attacker's DEF. The attacker is held for {{g:30 ticks}} before it walks home.

## Damage over Time

5% of max HP per level, taken each time the unit makes a regular or Confused attack, **not** when it heals or fires
its special. It lands as the unit arrives at its target, and the unit then stands there for {{g:30 ticks}} before
attacking. Levels from several sources add up to at most {{m:Lv 10}}; at Lv 10 no more can land. It ignores DEF, not
Shields.
