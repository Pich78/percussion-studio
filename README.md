# Percussion Studio

**A web-based percussion pattern sequencer for Afro-Cuban rhythms and beyond.**

🎵 **Live Demo:** [https://pich78.github.io/percussion-studio/](https://pich78.github.io/percussion-studio/)

## Overview

Percussion Studio is a browser-based application for creating, editing, and playing percussion patterns. It features a grid-based sequencer with support for multiple instruments, sound packs, and complex multi-measure compositions. It is optimized for both desktop creation and mobile playback.

![Percussion Studio Interface](screenshot.png)

### Key Features

- 🥁 **Multi-track sequencer** with visual grid interface
- 📱 **Optimized Mobile View** for playback and practice
- 🎼 **Multiple instruments** (Batá drums, congas, and more)
- 🪘 **Batá Rhythm Support** with dedicated organization
- 24-cell Rumba Columbia studies with quinto opens, slaps and tempo maps for [Taíta Columbín](docs/taita-columbin.md), [Columbia a Shalogún](docs/columbia-a-shalogun.md) and [Soy Rumbatá](docs/soy-rumbata.md)
- [Columbia para bailar](docs/columbia-para-bailar.md) with eight repeating quinto phrases and [Columbia para bailar 2](docs/columbia-para-bailar-2.md) with the tutorial ensemble plus shekere and guataca, both at 78 BPM
- 🔊 **Sound pack system** for different audio samples
- 📊 **Multi-measure sections** with repeats and tempo control
- 🎵 **Count-in** with customizable settings (4/4, 6/8)
- 💾 **Import/Export rhythms** as YAML files
- 🎨 **Modern, responsive UI** with real-time playback

## Getting Started

### Running Locally

1. Clone the repository:
   ```bash
   git clone https://github.com/pich78/percussion-studio.git
   cd percussion-studio
   ```

2. Start the local web server (this will automatically regenerate the manifest, then serve the app on port 8000):
   ```bash
   python launch_local.py
   ```

   Add `-v` (or `--verbose`) to print every HTTP request (path and status) to the terminal — useful when debugging data loading:
   ```bash
   python launch_local.py --verbose
   ```

### Project Structure

```
percussion-studio/
├── index.html              # Main application entry point
├── desktop.html            # Desktop interface
├── mobile.html             # Mobile interface
├── manifest.json           # Auto-generated resource registry
├── precache.json           # Auto-generated offline snapshot (SW version + hashes)
├── sw.js                   # Service worker: atomic offline cache/updates
├── js/                     # Application source code
│   └── vendor/             # Vendored browser deps (js-yaml, Tailwind)
├── data/                   # All content data
│   ├── instruments/        # Instrument definitions
│   ├── sounds/             # Instrument sound folders (WAV files)
│   ├── rhythms/            # Rhythm compositions
│   └── assets/             # Shared assets (icons, etc.)
└── tools/                  # Utility scripts
    ├── generate_manifest.py
    └── migrate_sounds.py
```

## Creating Content

### 1. Creating a New Instrument

Instruments define the abstract capabilities of a percussion instrument type (e.g., what sounds it can make).

**Location:** `data/instruments/{SYMBOL}.yaml`

**Example:** `data/instruments/CON.yaml` (Conga)

```yaml
name: "Conga"
symbol: "CON"
description: "Middle drum of the Columbia ensemble."
sounds:
  - letter: "O"
    name: "open"
    description: "Open tone"
  - letter: "S"
    name: "slap"
    description: "Sharp slap"
  - letter: "M"
    name: "muff"
    description: "Stopped tone"
```

> Full step-by-step guide: [docs/adding-instruments.md](docs/adding-instruments.md)

### 2. Creating a Sound Pack

Sound packs are **convention-driven**: just drop WAV files in the instrument's sound folder following the naming pattern `{SYMBOL}.{SOUND}.{PACK}.wav`. No YAML needed.

**Location:** `data/sounds/{instrument-name}/`

**Example:** `data/sounds/conga/`

```
CON.open.columbin.wav
CON.slap.columbin.wav
CON.muff.columbin.wav
```

### 3. Creating a Rhythm

Rhythms define complete compositions with multiple instruments and patterns.

**Location:** `data/rhythms/{RHYTHM_NAME}.yaml`

**Example** using two instruments from [Taíta Columbín](data/rhythms/Rumba/Columbia/taita_columbin.yaml)

```yaml
name: "Basic Conga Pattern"
global_bpm: 120

sound_kit:
  conga_1:
    instrument: "CON"
    pack: "columbin"

  tumba:
    instrument: "TUM"
    pack: "columbin"

playback_flow:
  - name: "Main Pattern"
    repetitions: 4
    subdivision: 4      # 4 for binary (4/4), 3 for ternary (6/8)
    steps: 16
    measures:
      - pattern:
          conga_1: "||O---|S---|O---|S---||"
          tumba:   "||--B-|--B-|--B-|--B-||"
        dynamics:                              # Optional
          conga_1: "||a---|----|l---|----||"
```

### 4. Creating Batà Rhythms

Batà rhythms have a special structure and metadata system.

**Location:** `data/rhythms/Batà/{Folder}/`

**Structure:**
- Each rhythm family gets its own folder (e.g., `Yakota`, `Alumbanche`)
- **Metadata File:** A file named `{Folder}_metadata.yaml` defines properties for the whole group (Orishas, Classification)
- **Rhythm Files:** Individual `.yaml` files for each variation

### 5. Updating the Manifest

After creating or modifying any data files, regenerate the manifest:

```bash
cd tools
python generate_manifest.py
```

## Pattern Writing Tips

### Meter and Subdivision

- **Binary (4/4)**: Use 16 steps, subdivision of 4
- **Ternary (6/8)**: Use 12 steps, subdivision of 3
- **Compound (12/8)** with four pulses uses 24 steps and a subdivision of 6.

### Dynamics

Each measure can include an optional `dynamics` block that mirrors the `pattern` block. The dynamics string uses the same visual separator format and must have the same number of steps. Each character controls the volume and visual intensity of the corresponding step:

| Character | Level | Volume | Visual Effect |
|-----------|-------|--------|---------------|
| `g` | Ghost | 30% | Small (50%), faded |
| `s` | Soft | 60% | Reduced (75%), slightly faded |
| `-` | Normal | 100% | Default size and brightness |
| `l` | Loud | 130% | Larger (120%), orange glow |
| `a` | Accent | 160% | Largest (140%), red glow |

- Dynamics are **optional** — if omitted, all steps default to Normal (`-`).
- You only need to include dynamics for tracks that have non-normal dynamics.
- A `-` in the dynamics string means "normal" (not silence — silence is controlled by the pattern).

**Example:**
```yaml
measures:
  - pattern:
      conga_1: "||O---|S---|O---|S---||"
    dynamics:
      conga_1: "||a---|----|l---|----||"
      # Beat 1: Accent, Beat 3: Loud, rest: Normal
```

### Common Patterns

**Basic 4/4 Beat:**
```yaml
"||O---|O---|O---|O---|"  # Quarter notes
"||O-O-|O-O-|O-O-|O-O-|"  # Eighth notes
```

**6/8 Pattern:**
```yaml
"||O--|S--|O--|S--|"      # 12 steps, grouped by 3
```

## User Guides

Comprehensive guides for using Percussion Studio:

| Platform | English | Italiano |
|----------|---------|----------|
| **Desktop** | [User Guide (EN)](docs/user-guide-desktop-en.md) | [Guida Utente (IT)](docs/user-guide-desktop-it.md) |
| **Mobile** | [User Guide (EN)](docs/user-guide-mobile-en.md) | [Guida Utente (IT)](docs/user-guide-mobile-it.md) |

## Documentation

- **[data-specifications.md](docs/data-specifications.md)**: Detailed technical specifications
- **[adding-instruments.md](docs/adding-instruments.md)**: Step-by-step guide for adding new instruments
- **[symbol-design.md](docs/symbol-design.md)**: Shape-sound design principles (phono-symbolism)

## License

This project is open source. See the repository for license details.
