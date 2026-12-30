<p align="center"><img src="build/icon.png" width="112" alt=""></p>
<h1 align="center">Spawnroom</h1>
<p align="center">Design your gaming room, or any room, with exact measurements in 2D and 3D.</p>
<p align="center"><a href="https://github.com/iscooliscool/spawnroom/releases/latest"><b>Download for Windows</b></a></p>

![The 2D plan and the 3D view side by side](docs/main.png)

2D and 3D are two full editors for the same room. Add, move, resize and paint things in either one, and the other keeps up. Nothing needs converting.

## What you can do

**Get the room exactly right.** Type a size, pick a shape, or draw your walls corner by corner. Click any measurement to type the real number: `12' 6 1/2"`, `3.82 m` and `150"` all work. Add doors (solid, clear, frosted or tinted glass), nine kinds of windows, closets and open doorways, with frames as thick as you like. Show sizes in feet and inches, inches only, or meters.

![The floor plan with distances to every wall](docs/plan.png)

**Fill it.** There are over 120 items at real sizes: desks, chairs, monitors, PCs, consoles, racing rigs, arcade cabinets, sofas, beds, shelves, decor and more than a dozen kinds of lights. Things snap to walls, small things sit on desks, and they ride along when you move the desk.

**Make it yours.** Any color, more than 40 textures, your own pictures on posters, screens and walls, neon signs that say what you want, and RGB that actually animates.

![Editing a desk right in the 3D view](docs/edit-3d.png)

**Build your own objects.** Snap shapes together, draw an outline and pull it up, use wire mesh and curves, or import a GLB, OBJ or STL model. Give things doors, lids and drawers that open; their swing shows on the plan like any other door. You can also take any built-in item apart.

![The object maker](docs/maker.png)

**See if it works in real life.** Walk around inside in first person at your own eye height, slide the time of day, and let the fit checks find overlaps, blocked doors and tight walkways.

**Take it with you.** Keep a budget and shopping list, print a sheet with the plan and measurements, save 4K pictures, or share the room as a file.

## Claude (optional)

Spawnroom works completely without AI. If you want help, add your own [Claude API key](https://platform.claude.com/settings/keys) and Claude Sonnet 5.6 can see your room, measure it, answer questions, change anything in it, build custom objects with doors and drawers that really open, find where things fit, open product links, and rebuild a room from photos. Every change it makes can be undone with one click.

- You use your own key, and Anthropic bills your API account for what you use. The chat shows a running estimate.
- The key is saved in one file on your computer (`%APPDATA%\Spawnroom\claude-key.json`), locked to your Windows account. It never goes into room files, and it is only sent to Anthropic.
- Chats are saved with each room on your computer, so Claude remembers them next time. They are never in the room files you share.
- When you send Claude a message, your message, photos, the room's details and pictures of the room go to Anthropic. Without a key, the app sends nothing anywhere.

## Install

1. Download `Spawnroom-Setup` from the [latest release](https://github.com/iscooliscool/spawnroom/releases/latest) and open it.
2. The app isn't code-signed, so Windows may say it "protected your PC". Click **More info**, then **Run anyway**.

Needs 64-bit Windows 10 or 11. On a weak laptop, set the 3D quality to Low.

## Handy keys

| Key | Does |
| --- | --- |
| `1` `2` `3` | 2D, both, 3D |
| `W` `A` `S` `D` | Move around, in 3D and in the plan |
| `Q` `E` | Down and up in 3D |
| Hold right mouse | Look around. `W` then goes where you look |
| Scroll | Go towards the cursor |
| `F` | Zoom to the picked item |
| `P` | Draw a room (type a length and press Enter to be exact) |
| `O` `N` | Door, window |
| `M` `B` | Measure, paint |
| `R` | Turn 90° |
| `G` | Walk inside (`E` opens doors) |
| Hold `Ctrl` | Move, resize or turn without snapping. Things on a wall stay on it |
| `Ctrl+D` `Ctrl+Z` | Duplicate, undo |

The full list is in Settings.

## Build it yourself

```
npm install
npm start          # run the app
npm test           # quick checks
npm run test:app   # drives the real app in a hidden window
npm run dist       # make the Windows installer
```

| Folder | What's in it |
| --- | --- |
| `src/main` | The window, files, key storage and the Claude connection |
| `src/renderer/core` | Room maths, items, textures, fit checks. No interface code |
| `src/renderer/plan` | The 2D editor |
| `src/renderer/scene` | The 3D editor |
| `src/renderer/maker` | The object maker |
| `src/renderer/ai` | The tools Claude can use |

Every object, built in or homemade, is a list of simple parts, so a new catalog item is a few lines in `src/renderer/core/catalog.js`.

## License

[MIT](LICENSE). Uses [three.js](https://threejs.org), [Electron](https://www.electronjs.org), [Lucide](https://lucide.dev) icons and the Archivo fonts. Prices in the app are rough guesses. Spawnroom is a fan project and isn't made or endorsed by Anthropic.
