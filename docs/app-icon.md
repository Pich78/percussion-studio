# Home-screen icon

The home-screen icon represents percussion broadly: a tall conga, a shorter round drum and wooden sticks, with five beat pads connecting the instruments to rhythm sequencing. Warm wood, ivory heads and cyan accents stand out on the app's dark background. The opaque square artwork leaves room for the operating system's corner mask.

- `docs/images/percussion-studio-icon.png`: original generated artwork, retained for future exports; outside the offline snapshot.
- `icons/percussion-studio-180.png`: opaque 180 × 180 RGB PNG used by the `apple-touch-icon` link in all three HTML entry points.
- `icons/icon-192.png`: matching 192 × 192 compatibility export at the previous icon path.

The generator discovers both files under `icons/` automatically. Run `python3 tools/generate_manifest.py` after changing an export or its HTML links so the offline snapshot includes the new hashes. The browser-tab favicon is a separate asset.

Apple documents the [180px touch-icon link](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html). For refreshing an existing shortcut after deployment, see Getting Started in the mobile user guides ([English](user-guide-mobile-en.md#getting-started), [Italian](user-guide-mobile-it.md#per-iniziare)).

## Exporting

The production PNGs were downsampled from the original with FFmpeg; no image-generation dependency is required by the app:

```sh
ffmpeg -hide_banner -loglevel error -y -i docs/images/percussion-studio-icon.png -vf scale=180:180:flags=lanczos -frames:v 1 -pix_fmt rgb24 icons/percussion-studio-180.png
ffmpeg -hide_banner -loglevel error -y -i docs/images/percussion-studio-icon.png -vf scale=192:192:flags=lanczos -frames:v 1 -pix_fmt rgb24 icons/icon-192.png
```

## Generation record

Created with the built-in image generation tool. Final prompt:

```text
Use case: logo-brand
Asset type: production iPhone home-screen icon for Percussion Studio, a versatile percussion rhythm sequencer.
Primary request: create one beautiful app icon representing PERCUSSION BROADLY across different traditions, with a compact ensemble of drums and sticks and a small rhythm-sequencer motif. It must not be dominated by a batá or tied to one musical tradition. This is finished icon artwork, not a mockup.
Scene/backdrop: full-bleed opaque deep ink navy background, near #0d1117, with very restrained soft teal light.
Subject: a tightly composed, iconic percussion ensemble: one tall warm amber wooden conga drum at the rear-left, one shorter and wider round drum at front-right with a light ivory head, and two simple wooden percussion sticks rising diagonally behind the drums. Cyan/teal rim and hardware accents connect the instruments visually. Make the drum silhouettes bold, clean and different in height. Beneath them, a short neat row of five rounded-square sequencer pads, three luminous cyan and two muted teal, supporting the percussion motif.
Style/medium: polished minimal dimensional icon illustration, soft sculpted shading and very simple surfaces, few bold shapes, crisp silhouette, warm wood and ivory balanced against turquoise. Less texture and detail, more clarity at 60px. No photorealism, no intricate cords or tiny hardware.
Composition/framing: square canvas 1024x1024, balanced compact central emblem with all instruments and pads comfortably inside the central 72 percent, generous breathing room. Drums dominate; the sticks and sequencer pads are simple secondary accents. Full square opaque dark background extends to the edges; iOS supplies its own corner mask.
Constraints: exactly ONE icon, no batá hourglass drum, no text, no lettering, no watermark, no musical note glyphs, no hands or people, no border, no rounded-square container, no phone mockup, no transparent outside margin. Avoid crowded arrangement, many separate objects, intricate ornament and busy textures.
```
