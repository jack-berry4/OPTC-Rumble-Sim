# OPTC Rumble Sim

A battle simulator for Pirate Rumble and Assault Rumble in One Piece Treasure Cruise. It runs in your browser at
**https://optc-rumble-sim.pages.dev**.

- **Build both teams** from every unit in the game, with their real Rumble kits, levels, Limit Break, cotton candy,
  potentials and Rumble keys.
- **Watch a battle play out** on the game's own map and HUD, step by step, with every buff, debuff and special.
- **Run a win rate** over thousands of battles to compare teams, builds and orders.
- **Grand Party:** GP leaders, the season's boosted leaders, and launching the GP special where you choose.
- **Import from the game**: Confirm Opponent and team screenshots, unit pages, or a screen recording of your whole box.
- **Generate teams** from the units you own, ranked against the current meta.

Everything runs on your own device. Your teams, boxes and settings stay in your browser, and screenshots and videos
are read locally. Nothing is uploaded.

Fan-made and not affiliated with or endorsed by Bandai Namco Entertainment. ONE PIECE © Eiichiro Oda / Shueisha,
Toei Animation. Game art from ONE PIECE Treasure Cruise © Bandai Namco Entertainment.

## How it works

The site's **Rumble Mechanic Wiki** explains every rule of the game modes the simulator follows, and marks the numbers
that come straight from the game. **What's new** (at the bottom of the page) lists the changes.

## Found a bug or a wrong mechanic?

Open an issue. A short screen recording of the game showing what really happens helps the most.

## Building it yourself

Requires Node 22.

```bash
npm install
npm run dev      # the app at http://localhost:5173
npm run build    # production build into dist/
```

`data/units.json` is the unit database (from OPTC-DB and the game's own data); `npm run dev` and `npm run build`
split it into the files the app loads. The code is in `src/`: `src/sim/` is the battle simulator, `src/engine/` team
building, stats, rules and the team generator, `src/import/` the screenshot and box-video import, `src/ui/` the app.

## Credits and license

- Unit data: [OPTC-DB](https://github.com/2Shankz/optc-db.github.io) (GPL-3.0), via 2Shankz's fork.
- Meta team comps: Nydato's Rumble Sheet.
- Game modes' rules and the Assault Rumble and Grand Party seasons: the game's own data.

This project is licensed under the GNU General Public License v3.0 ([LICENSE](LICENSE)). That covers the code and
the data derived from OPTC-DB. It doesn't cover the game's art, which belongs to Bandai Namco and is used here as a fan
tool.
