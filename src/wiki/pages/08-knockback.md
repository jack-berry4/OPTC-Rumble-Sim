# Knock-back (Blow Away)

After the damage of a regular hit, the attacker rolls Blow Away: {{g:5%}} + 5% per Blow Away level. A guarded hit can
still knock back. On a knock-back:

- The target slides either **one tile straight back** or to a tile **two rows back**, like the tile an attacker walks
  back to, at random, about {{m:5 : 8}} (one tile : two rows). That tile becomes its new resting place.
- It **can't act and its gauge doesn't fill for 0.5 s** while it flies back. It keeps the gauge it had.
- It is **no longer under attack**: it can be picked again right after, even while its attacker is still standing
  there.
- A unit waiting to use its death special can't be knocked back.

::diagram knockback

Each knock-back counts as a "Blow Away" for the attacker's abilities ("each time this unit blows an enemy away ...").

## Confused knock-back

A Confused unit that would fire its special, or has no teammate it could attack, knocks **itself** one tile back
toward its own side instead of acting, with the same 0.5 s stop, and loses its whole special charge. See
[Statuses](#statuses).
