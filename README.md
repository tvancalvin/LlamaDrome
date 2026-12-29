# LlamaDrome

LlamaDrome is a classic WinAmp-style desktop music player for [Navidrome](https://www.navidrome.org/). It is a native Electron app with a Player window that holds a hideable Equalizer panel, plus separate Library, Playlist, and Visualizer windows.

## Screenshots

| Player | Playlist |
| --- | --- |
| ![Player window](docs/screenshots/player.png) | ![Playlist window](docs/screenshots/playlist.png) |
| **Visualizer** | **Library** |
| ![Visualizer window with Plasma Flow](docs/screenshots/visualizer.png) | ![Library window](docs/screenshots/library.png) |
| **Internet Radio** | |
| ![Internet Radio in the Library window](docs/screenshots/radio.png) | |

These screenshots use a demo library and a local demo server. They show the Player with the Equalizer hidden.

## Features

- Streams music and cover art from your Navidrome server through a local-only bridge.
- Library window with albums, artists, tracks, genres, search, favorites, Navidrome playlists, Internet Radio, and detail views. Create, rename, and delete playlists, and add or remove tracks.
- Full playlist editor for Navidrome playlists: drag to reorder, Alt+Up/Down to move a focused row, sort controls, multi-select for bulk remove, and multi-select add.
- Smart Views in the Library: built-in automatic views such as Never played, Recently played, Top rated, Most played, Long songs, and Added this month. Save any view as a named smart playlist that follows its rule as your library changes.
- System tray icon and MPRIS media controls. Closing the Player exits LlamaDrome by default. Turn off **Exit on Player Close** in the tray menu to hide the windows to the tray and keep playback running. Control playback, view track info and cover art, and show the windows from the tray menu, GNOME/KDE media widgets, the lock screen, or KDE Connect.
- Gapless playback between tracks. Use the **XFADE** button on the Player to add a 2, 4, 6, or 8 second crossfade.
- **AUTO DJ** on the Player adds similar tracks from Navidrome when the queue ends. It does not run for radio or repeat one.
- Internet Radio in the Library lists the radio stations from Navidrome and plays them through the local bridge.
- The queue and current playback position are saved on this computer and restored paused after a restart.
- 10-band graphic equalizer with a gain slider, 16 presets, and an enable toggle. Use the **EQ** button on the Player to show the Equalizer below the Player or hide it and shrink the window.
- Playlist window with queue controls and track playback. Repeat modes, shuffle, Auto DJ, and crossfade are on the Player.
- Visualizer window with a spectrum analyzer, oscilloscope, analog VU meter, and classic-style WebGL modes: Plasma Flow, Hypnotic Tunnel, and Milk Warp. It has its own resizable window.
- Four windows that remember their position. The Library, Playlist, and Visualizer remember their size. The Player has a fixed width and grows to show the Equalizer panel.
- The Player and Equalizer are one window. The **EQ** button shows or hides the Equalizer with a short slide, and the app saves whether the Equalizer was open.
- Saved login using a salted Subsonic token. The password is never stored, and the token uses the operating system's secure storage when available.
- Classic WinAmp keyboard shortcuts that work from every window.

## Requirements

- Linux (x64), the packaged target of this project.
- [Bun](https://bun.sh/) for installing packages and running the scripts.
- A reachable Navidrome server with the Subsonic API enabled.

## Development

```bash
bun install
bun run dev
```

`bun run dev:web` starts only the Vite renderer. The desktop app needs Electron for login, playback, and the separate windows.

Other scripts:

| Command | What it does |
| --- | --- |
| `bun run typecheck` | Runs the TypeScript checks. |
| `bun run build` | Typechecks and builds the renderer into `dist/`. |
| `bun run start` | Starts Electron with the built renderer. |
| `bun run pack` | Builds an unpacked Linux app in `release/`. |
| `bun run dist` | Builds the Linux AppImage in `release/`. |

## Build the AppImage

```bash
bun run dist
chmod +x release/LlamaDrome-*-x86_64.AppImage
./release/LlamaDrome-*-x86_64.AppImage
```

The AppImage needs FUSE. If FUSE is not available, run it with `--appimage-extract-and-run`.

## Use

1. Start LlamaDrome and enter your Navidrome server address, username, and password.
   - Example address: `https://music.example.com`
   - If you leave out `/navidrome` or port `4533`, the app tries the common Navidrome addresses for you.
2. Turn on **Keep me signed in on this computer** to save a salted login token.
3. Use the **EQ** button on the Player to show or hide the Equalizer below it. The window grows and shrinks to fit. Closing the Player exits LlamaDrome by default. To keep the app in the tray when the Player closes, open the tray menu and turn off **Exit on Player Close**. Use **PL**, **LIB**, and **VIZ** to open the Playlist, Library, and Visualizer windows. Their positions are saved when you move them. Use **Playlists** in the Library to manage Navidrome playlists, **Smart Views** for automatic views and saved rule-based smart playlists, or **Radio** to play Internet Radio stations from Navidrome.
4. Use **AUTO DJ** and **XFADE** on the Player for hands-free playback. Radio streams show LIVE and cannot be seeked.
5. In the Visualizer, pick a mode from the bottom bar or press `1`–`6`.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` or `X` | Play or pause |
| `C` | Pause |
| `V` | Stop |
| `B` | Next track |
| `Z` | Previous track |
| `Left` / `Right` | Seek back or forward 5 seconds |
| `Up` / `Down` | Change volume by 5% |
| `1`–`6` (Visualizer) | Pick a visualizer mode |

## How it works

- `electron/main.cjs` handles app lifecycle, the four windows, Subsonic API requests, the local media bridge, and saved login/window state.
- `electron/preload.cjs` exposes a small, context-isolated bridge to the renderer.
- `src/` contains the React and TypeScript interface.
- `electron/linux-launch.cjs` handles Linux Wayland startup. When a local X11 display is available, it restarts the app once with `--ozone-platform=x11` on the command line before Electron starts, so Chromium uses one display backend and the windows keep their saved positions. Without a usable X11 display it stays on Wayland.
- `electron/server-url.cjs` normalizes server addresses and builds candidate URLs.
- `electron/user-data.cjs` copies saved data from the earlier app name on first start.

## Privacy

- LlamaDrome connects only to the Navidrome server you enter. It has no telemetry.
- Your password is used only to make a salted Subsonic token. The password itself is not saved.
- The media bridge listens only on `127.0.0.1` and checks the request origin.
- The renderer has context isolation, sandboxing, navigation limits, and a Content Security Policy.

## Donate

If LlamaDrome is useful to you, you can support development with Cash App:

**[Donate with Cash App: $tvancalvin](https://cash.app/$tvancalvin)**
