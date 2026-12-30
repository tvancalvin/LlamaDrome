# LlamaDrome

LlamaDrome is a classic WinAmp-style desktop music player for [Navidrome](https://www.navidrome.org/). It is a native Electron app with a Player window that holds a hideable Equalizer panel, plus separate Library, Playlist, and Visualizer windows.

## Screenshots

| Player | Playlist |
| --- | --- |
| ![Player window](docs/screenshots/player.png) | ![Playlist window](docs/screenshots/playlist.png) |
| **Visualizer** | **Library** |
| ![Visualizer window with Plasma Flow](docs/screenshots/visualizer.png) | ![Library window](docs/screenshots/library.png) |
| **Trancer** | **Internet Radio** |
| ![Visualizer window in Trancer mode](docs/screenshots/trancer.png) | ![Internet Radio in the Library window](docs/screenshots/radio.png) |

These screenshots use a demo library and a local demo server. They show the Player with the Equalizer hidden.

## Features

- Streams music and cover art from your Navidrome server through a local-only bridge.
- Library window with albums, artists, tracks, genres, search, favorites, Navidrome playlists, Internet Radio, and detail views. Create, rename, and delete playlists, and add or remove tracks.
- Full playlist editor for Navidrome playlists: drag to reorder, Alt+Up/Down to move a focused row, sort controls, multi-select for bulk remove, and multi-select add.
- Smart Views in the Library: built-in automatic views such as Never played, Recently played, Top rated, Most played, Long songs, and Added this month. Save any view as a named smart playlist that follows its rule as your library changes.
- System tray icon and MPRIS media controls. Closing the Player exits LlamaDrome by default. Turn off **Exit on Player Close** in the tray menu to hide the windows to the tray and keep playback running. Control playback, view track info and cover art, and show the windows from the tray menu, GNOME/KDE media widgets, the lock screen, or KDE Connect.
- Gapless playback between tracks. Use the **XFADE** button on the Player to add a 2, 4, 6, or 8 second crossfade.
- **AUTO DJ** on the Player adds similar tracks from Navidrome when the queue ends. It uses the last 5 played tracks as seeds, skips the last 100 played tracks, prefers songs that share an album, genre, or artist and that are starred or never played, and keeps the same artist apart for 3 tracks and the same album out of back-to-back slots. It does not run for radio or repeat one. The **Eject** button on the Player replaces the queue with a fresh 10-track mix chosen with the same rules.
- Internet Radio in the Library lists the radio stations from Navidrome and plays them through the local bridge.
- The queue and current playback position are saved on this computer and restored paused after a restart.
- 10-band graphic equalizer with a gain slider, 16 presets, and an enable toggle. Use the **EQ** button on the Player to show the Equalizer below the Player or hide it and shrink the window.
- ReplayGain volume leveling with Off, Track, and Album modes. Select **LEVEL** on the Equalizer panel. Track mode uses the song's track gain, and Album mode uses the album gain. The app caps a boost with the peak value so loud parts do not clip. Radio streams stay unchanged.
- Playlist window with queue controls, track playback, and an **AUTOSCROLL** toggle that keeps the playing track in view. Repeat modes, shuffle, Auto DJ, and crossfade are on the Player.
- Visualizer window with a spectrum analyzer, oscilloscope, analog VU meter, Trancer mode, and classic-style WebGL modes: Plasma Flow, Hypnotic Tunnel, and Milk Warp. Trancer mode plays the bundled clips with colored trails. With no music, Trancer loops only the `idle` clip forward and back, and never uses it during music. With music, Trancer cycles through the other clips. Each clip's play speed is slightly slowed or sped up so its loop fits a whole number of beats. Clip changes land on beats when a beat is detected, and otherwise change at the loop end. The glow and trail colors follow the low, middle, and high bands. It zooms strongly on beats and low bass, even when the dancer leaves the frame. The backdrop zooms with the dancer at lower strength, so the floor grid and glow shift with a sense of parallax. Music clip changes use fast alternating zoom-in and zoom-out jump cuts: the zoom pushes before a clip change, drifts slowly if the beat is late, then settles on the new clip. It has its own resizable window and stays windowed.
- Four windows that remember their position. The Library, Playlist, and Visualizer remember their size. The Player has a fixed width and grows to show the Equalizer panel.
- The Player and Equalizer are one window. The **EQ** button shows or hides the Equalizer with a short slide, and the app saves whether the Equalizer was open.
- Saved login using a salted Subsonic token. The password is never stored, and the token uses the operating system's secure storage when available.
- Classic WinAmp keyboard shortcuts that work from every window.

## Requirements

- Linux (x64) and Windows (x64).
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
| `bun run pack:win` | Builds an unpacked Windows app in `release/win-unpacked/`. |
| `bun run dist:win` | Builds the Windows installer and portable app in `release/`. |
| `bun run release` | Builds the AppImage, checks its hash, updates the local install, and deploys to the Ubuntu machine. |
| `bun run clips:list` | Lists the dancer video clips and their metadata. |
| `bun run clips:preprocess` | Turns dancer clips into compact vector JSON and review sheets. |

## Trancer clip preprocessing

The Trancer visualizer mode uses original clips of black dancer silhouettes on a white background. The preprocessing tool prepares those clips. It reads clips from `~/clips` by default. The source clips are never changed. It writes compact vector JSON to `src/generated/dancer/` and review sheets to `dancer-review/`. The app bundles every JSON file in `src/generated/dancer/` and cycles through the clips when music plays. When no music is playing, Trancer shows only `idle` and loops it forward and back. During music, `idle` is never shown. Each active clip's speed adjusts slightly so its loop matches the detected beat tempo. A clip changes on the next beat near the end of its loop. If no recent beat was detected, it changes at the loop end. After a recent beat, it waits at most 0.9 seconds for the next beat. Rebuild the app or restart the dev server after you add or replace clips.

You need `ffmpeg`, `ffprobe`, `potrace`, ImageMagick (`magick` or `convert`), and Python 3 with Pillow and NumPy. On Fedora, install them with:

```bash
sudo dnf install ffmpeg potrace ImageMagick python3-pillow python3-numpy
```

If `ffmpeg` is not in your Fedora repos, install it from RPM Fusion. `ffmpeg-free` works only for video formats it can decode.

List the clips and check their metadata:

```bash
bun run clips:list
```

Process one clip, or all clips:

```bash
bun run clips:preprocess -- --clip Woman_dancing_silhouette_05f5a12b
bun run clips:preprocess
```

The tool samples frames at 25 fps. It thresholds each frame, removes small dark specks, traces each frame with `potrace`, and writes the JSON. For an excluded frame, it holds the nearest good frame (the previous one, or the next one if frame 0 is excluded). All clips use the full source frame as a fixed view box, so position and scale stay the same between frames and clips.

Each JSON clip file has `frames` (SVG path strings), `viewBox`, `pathTransform`, `pingPong`, `baseBpm`, and `excludedFrames`. `pathTransform` maps the path coordinates into the view box.

Edit `dancer.config.json` to change `threshold`, `minComponentArea`, or per-clip options. Clip keys are file names without their extension:

- `excludeFrames`: zero-based frame numbers from the clip's 25 fps contact sheet. Excluded frames always appear on the sheets with a red border. The tool holds the nearest good frame in each excluded slot.
- `pingPong`: play the clip forward and then backward.
- `baseBpm`: optional clip dance tempo, stored as clip metadata.

Set `sourceDir` in `dancer.config.json` to use a different clip folder. By default the contact sheet is a 10x10 grid. A 100-frame clip shows every frame. If a clip has more frames than grid cells, the sheet shows an even spread and always adds every excluded frame. Each tile shows its frame number, time, and a red border when excluded. The matching `_silhouette-preview.jpg` renders the actual traced JSON paths with ImageMagick, so you can check the final vector output.

## Build the AppImage

```bash
bun run dist
chmod +x release/LlamaDrome-*-x86_64.AppImage
./release/LlamaDrome-*-x86_64.AppImage
```

The AppImage needs FUSE. If FUSE is not available, run it with `--appimage-extract-and-run`.

## Build for Windows

```bash
bun run pack:win
bun run dist:win
```

`bun run dist:win` writes these files to `release/`:

- `LlamaDrome-Setup-<version>-x64.exe`: the installer. It installs for the current user and lets you choose the folder.
- `LlamaDrome-<version>-win-portable-x64.exe`: the portable app. It runs without an install.

On Windows, LlamaDrome has a system tray icon with the same menu as on Linux. MPRIS media controls are Linux-only. Copy, paste, and select all (Ctrl+C, Ctrl+V, Ctrl+A) work in the text fields.

### Build and run on Linux with Wine

A Linux machine can build and run the Windows app when Wine is installed (`sudo dnf install wine` on Fedora). `electron-builder` uses Wine to set the app icon and to build the installer.

```bash
scripts/wine-win10.sh --setup
bun run dist:win
scripts/wine-win10.sh release/win-unpacked/LlamaDrome.exe --no-sandbox --disable-gpu
```

The Wine prefix is `~/.local/share/wineprefixes/llamadrome-win10`. It reports Windows 10 (version 19045) and uses 64-bit Windows. Set `WINEPREFIX` to use another prefix.

## Release and install

`bun run release` builds the AppImage for the version in `package.json` and installs it on both machines. Bump the version in `package.json` before a new release. The build step stops if the git tag `v<version>` already exists. It runs these steps:

1. Checks that the Ubuntu machine is reachable and that LlamaDrome is not running there.
2. Builds `release/LlamaDrome-<version>-x86_64.AppImage` with `bun run dist`.
3. Checks the AppImage size and SHA-512 against `release/latest-linux.yml`, and prints its SHA-256 hash. Use `--expected-sha256 <hash>` to check it against a known SHA-256 hash too.
4. Updates `~/AppImages/llamadrome.appimage`, its icon, and the desktop entry. If a later step fails, it restores the previous local files.
5. Extracts the AppImage and checks that its `app.asar` and icon match the build.
6. Uploads the unpacked app, checks every file against the local manifest, and swaps `~/.local/opt/llamadrome` on the Ubuntu machine. It keeps backups of the app and desktop files during the swap and restores them if a check fails.

Use `--skip-build` to deploy the existing `release/LlamaDrome-<version>-x86_64.AppImage` without rebuilding it. It also uses the existing `release/latest-linux.yml` and `release/linux-unpacked/` files. Run the script from the repository with the git remote present so `bun run dist` writes `release/latest-linux.yml`. Run `bun run release -- --help` for all options.

The script connects to `kristin@192.168.4.22` by default. Set `UBUNTU_TARGET` to use another SSH user or host. It uses an SSH key when one works. Otherwise it uses `sshpass -e` with the `SSHPASS` environment variable, or asks for the password at the terminal. Close LlamaDrome on the Ubuntu machine before you deploy. The script stops if LlamaDrome is running there.

## Use

1. Start LlamaDrome and enter your Navidrome server address, username, and password.
   - Example address: `https://music.example.com`
   - If you leave out `/navidrome` or port `4533`, the app tries the common Navidrome addresses for you.
2. Turn on **Keep me signed in on this computer** to save a salted login token.
3. Use the **EQ** button on the Player to show or hide the Equalizer below it. The window grows and shrinks to fit. Closing the Player exits LlamaDrome by default. To keep the app in the tray when the Player closes, open the tray menu and turn off **Exit on Player Close**. Use **PL**, **LIB**, and **VIZ** to open the Playlist, Library, and Visualizer windows. Their positions are saved when you move them. Use **Playlists** in the Library to manage Navidrome playlists, **Smart Views** for automatic views and saved rule-based smart playlists, or **Radio** to play Internet Radio stations from Navidrome.
4. Use **AUTO DJ** and **XFADE** on the Player for hands-free playback. Radio streams show LIVE and cannot be seeked.
5. In the Visualizer, pick a mode from the bottom bar or press `1`–`7`. Trancer mode is `7`. With music, clip changes land on beats, and the colors react to the music. With no music, Trancer loops one clip forward and back.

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
| `1`–`7` (Player or Visualizer) | Pick a visualizer mode |

## ReplayGain volume leveling

LlamaDrome can level the volume between songs and between albums. It reads the ReplayGain values from the song data that Navidrome sends: track gain, album gain, and their peak values. The files in your music library must have these tags for this to work. A song without the selected gain value plays at its normal volume.

Select **LEVEL** on the Equalizer panel:

- **Off**: no change (default).
- **Track**: use the gain for each song. Good for shuffled playlists and mixed queues.
- **Album**: use the gain for the whole album, so the quiet and loud parts of an album stay as the artist made them.

A positive gain (a boost) is capped with the peak value. This keeps the loudest part of the song below full scale, so it does not clip. Negative gain (attenuation) is used as written. The choice is saved with your player settings.

### Add ReplayGain tags with rsgain

[rsgain](https://github.com/complexlogic/rsgain) scans your music files and writes the ReplayGain tags (track gain, album gain, track peak, and album peak). Install it with your package manager, or build it from its GitHub page.

Easy mode scans a folder recursively and writes the tags for each album folder:

```bash
rsgain easy /path/to/music
```

Easy mode expects each album in its own folder. Useful options:

- `rsgain easy -S /path/to/music` skips files that already have ReplayGain tags.
- `rsgain easy -m 4 /path/to/music` scans with 4 threads.
- `rsgain easy -q /path/to/music` hides the progress messages.

You can scan one album folder, an artist folder, or your whole library. After rsgain writes the tags, scan your library in Navidrome again so it reads the new values. Then reload or restart LlamaDrome and select **Track** or **Album** on the Equalizer panel.

## How it works

- `electron/main.cjs` handles app lifecycle, the four windows, Subsonic API requests, the local media bridge, and saved login/window state. On Windows it also sets the app user model ID and handles the Edit shortcut keys.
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

Or get T'Van a gift and make a girl happy from this **[Amazon Wishlist](https://www.amazon.com/hz/wishlist/ls/1COJYG3AO1SXD?ref_=wl_share)**.
