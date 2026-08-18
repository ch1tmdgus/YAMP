<div align="center">

# 🎬 YAMP
### Yet Another Media Player

**A self-hostable, Docker-based web video player**

<br>

[한국어](README.md) | **English**

<br>

![Docker](https://img.shields.io/badge/Docker-required-2496ED?logo=docker&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-Express-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

<br>

[Features](#-features) · [Installation](#1-requirements) · [Configuration](#3-configuration-docker-composeyml) · [Troubleshooting](#9-troubleshooting)

</div>

<br>

---

## ✨ Features

<div align="center">

| Feature | Description |
|:---:|:---|
| 🏠 **Home screen** | Randomly suggested video thumbnails, filenames, and durations from your whole library<br>A "10+ minutes" filter and "show unwatched only" mode to keep discovering new content |
| 🆕 **Recently added** | Browse files in the order they were added |
| 🔍 **Search** | Search the whole library by filename or folder path |
| 📁 **Folder browsing** | Navigate the folder structure from the ☰ sidebar<br>Sort by name / date / duration within a folder |
| ⭐ **Folder favorites** | Stored server-side, synced across every device you log in from |
| ▶️ **Watch history + resume** | Reopening a video resumes from where you left off<br>Progress bar shown on thumbnails |
| ⚙️ **Background caching** | The server pre-computes thumbnails/durations for the whole library<br>Loading gets noticeably faster over time |
| 🔒 **Optional password protection** | Turn it on or off as needed |

</div>

---

## 1. Requirements

- A server with Docker and Docker Compose installed (Synology NAS: the **Container Manager** package)
- A folder containing your video files

## 2. Installation

```bash
git clone https://github.com/YOUR_USERNAME/yamp.git
cd yamp
```

> On Synology, you can also upload this entire folder via `File Station` to a shared folder of your choice (e.g. `docker/yamp`).

## 3. Configuration (`docker-compose.yml`)

```yaml
ports:
  - "6969:3000"        # Access at http://your-server:6969. Change only the left-hand number if needed.
environment:
  - PASSWORD=            # Set a value to require a password. Leave blank for no login.
volumes:
  - /volume1/video:/media:ro   # ⬅️ Replace with your actual video folder path
```

| Setting | Description |
|---|---|
| `PASSWORD` | If set, a login screen appears on access. Left blank (default), anyone can access without authentication — this may be fine if YAMP is only reachable on your home network, or if access is already restricted another way (VPN, reverse proxy auth, etc.). |
| `volumes` path | Replace `/volume1/video` with the actual path to your videos. |
| `ports` | Change only the left-hand number if you want a different port. |

## 4. Running YAMP

### Option A. Container Manager (Synology GUI)

1. Open Container Manager → **Project** tab → **Create**
2. Enter a project name, and select the `yamp` folder you uploaded
3. `docker-compose.yml` is detected automatically → **Next** → **Done**

### Option B. Terminal / SSH

```bash
docker compose up -d --build
```

## 5. Accessing YAMP

Open `http://your-server:6969` in your browser. If `PASSWORD` is set, you'll see a login screen.

> On first run, scanning the whole library can take a while depending on how many files and folders you have. Once scanning finishes, the server pre-computes thumbnails and durations for the entire library **in the background** and caches them (stored in the `data/` folder, persists across container restarts). While this is running, a status bar at the bottom of the home screen shows progress like `Background caching 120/500`, and loading gets noticeably faster as it completes.
>
> Caching speed is controlled by the `BACKGROUND_CONCURRENCY` value in `docker-compose.yml`. Lower it to 1–2 on less powerful hardware.

## 6. Accessing YAMP from outside your home network

By default, YAMP is only reachable on the same local network. To open it up externally:

- A DDNS setup combined with a reverse proxy for HTTPS is strongly recommended.
- Opening plain HTTP access via port forwarding alone is not recommended — even with `PASSWORD` set, traffic can be exposed without encryption.
- If exposing YAMP externally, always enable `PASSWORD` and use a strong value.

## 7. Supported file formats

<div align="center">

`.mp4` `.mkv` `.avi` `.mov` `.webm` `.m4v` `.ts` `.wmv` `.flv` `.mpg` `.mpeg`

</div>

Browser playback is most reliable with mp4 (H.264) / webm. mkv files or older codecs may not play depending on the browser (converting to h264 mp4 resolves most issues).

## 8. Project structure

```
yamp/
├── Dockerfile
├── docker-compose.yml
├── server.js              # Express server, API routes
├── lib/
│   ├── scanner.js         # Folder/video file discovery
│   ├── media.js            # Duration/thumbnail extraction via ffprobe/ffmpeg
│   ├── cache.js             # Metadata cache (JSON file)
│   └── store.js             # Favorites/watch history storage
├── public/                 # Frontend
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
└── data/                   # Cache/personal data generated at runtime (not committed to git)
```

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| No videos show up | Check that the volume path in `docker-compose.yml` matches the actual server path. Check `docker logs yamp` for `Media path: ...` to confirm it's actually mounted. |
| Some videos have no thumbnail | The file may be corrupted or use an unusual codec. Playback may still work. |
| Playback stutters or fails | Your browser likely doesn't support the codec (especially older mkv/HEVC files). Converting to h264 mp4 is recommended. |
| Forgot the password | Check/update the `PASSWORD` value in `docker-compose.yml` and restart with `docker compose up -d --build`. Leaving it blank disables login entirely. |

---

<div align="center">

## License

**MIT** — see the `LICENSE` file for details.

</div>
