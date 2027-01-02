# MyLocalCam

[Português](README.md) · **English**

**A local camera viewer for Windows 11 and Linux.** It never records on its own, with no cloud, no account and no telemetry.
It reaches ONVIF, RTSP, XMEye/DVR-IP, Tapo, MJPEG and USB cameras only through the local network. The internet is used only to look for and download new versions, and you can turn that off.

<img src="docs/images/ao-vivo.png" alt="Four demo cameras in a grid, each showing only its name" width="900">

The interface follows the language of the system: Portuguese, or English for every other language. Change it in **Settings → Appearance → Language**. The screenshots here are in Portuguese.

## Features

- Several cameras on the same screen, in layouts you build and save.
- Network search, and all the channels of a DVR added at once.
- A clean picture: details and controls only appear when you move the mouse.
- Panel mode for dedicated screens, and windows on other monitors, each with its own layout.
- Sound, two-way audio, photos and movement control (PTZ) on compatible models, by buttons, keyboard or gamepad.
- Short MP4 clips when you ask for them, and access to what an XMEye DVR has recorded.
- A system notification when a camera goes offline.
- A floating camera on top of the game or program in use, with keyboard shortcuts.
- Optional view-only access from the browser of a phone, TV or another computer.
- An option to keep the cameras out of calls and screenshots, on Windows.
- An optional server for Debian that records the cameras around the clock.
- A password to open the app, locking on demand, when idle or together with the system, and protected backups.

## Installation

### Windows

1. Open the [latest release](https://github.com/Lucas-Gardini/my-local-cam/releases/latest) and download `MyLocalCam-Setup-<version>.exe`.
2. Open the file and follow the installer.
3. The installer is not signed, so Windows may show **Windows protected your PC**. Check that the file came from the page above, click **More info** and then **Run anyway**.

To check the file, compare `Get-FileHash` with `SHA256SUMS.txt`, or run `gh attestation verify MyLocalCam-Setup-<version>.exe --repo Lucas-Gardini/my-local-cam` with the [GitHub CLI](https://cli.github.com).

### Linux

Download the package from the [latest release](https://github.com/Lucas-Gardini/my-local-cam/releases/latest), for x64 or arm64:

- **Ubuntu, Debian and Mint:** `sudo apt install ./MyLocalCam-<version>-amd64.deb`
- **Fedora and openSUSE:** install the `.rpm`.
- **Others:** make the `.AppImage` executable and open it. Some distributions need `libfuse2`.

Without an active password vault (GNOME Keyring or KWallet), the app warns you and keeps working, with weak protection for the camera passwords.

### Add your first camera

The computer must be on the same network as the cameras.

1. On the **Live** screen, click **Find cameras**.
2. Choose yours from the list. If it is not there, check that ONVIF is turned on in the camera, or type its address.
3. Give it a name, fill in the user and password and click **Test connection**.
4. If the picture is from the right camera, click **Add camera**.
5. To change its position or size, use **Edit layout**.

## Using it

- Double-click expands a camera and `Esc` goes back. `F11` is full screen. `?` lists every shortcut.
- The HD/SD button changes the quality of that camera in that layout. **Adaptive quality** uses SD in the grid, always or only while a game uses the graphics card heavily.
- The mouse wheel zooms up to 8×. `M` turns the sound on, `S` saves a picture and `G` records a clip of up to 5 minutes, with the camera expanded.
- With a camera expanded, hold the microphone button to talk through it. It only appears when the camera accepts audio, and on an XMEye DVR only on the first channel.
- With a fisheye camera expanded, **Correct fisheye picture** shows a flat view: drag to look around, use the wheel to zoom, and **Adjust the lens** if straight lines come out curved.
- **Floating camera:** turn it on in **Settings**. `Ctrl+Shift+F8` shows or hides it. It works with games in borderless window mode.
- **Access from other devices:** turn it on in **Settings**, choose the cameras and scan the QR code, or use **Copy link** to connect another computer. Each link works for one device. You can also change the name in the address. The page is view only. Away from home, use a personal VPN such as Tailscale, and do not open ports on the router.
- **Opening by command:** `--layout "Entrance"`, `--camera "Gate"` and `--tela-cheia` (full screen).

### Camera addresses

| Type | Address |
|---|---|
| ONVIF | `http://IP/onvif/device_service`, or found by the search |
| XMEye / DVR-IP | `xm://IP:34567/:0`, where the last number is the channel |
| RTSP or MJPEG | Leave the address blank and paste the `rtsp://` or `http://` URLs in the quality fields |
| Tapo | `tapo://IP`, with the password of the TP-Link account |
| USB webcam | `usb://0`. On Windows it needs [FFmpeg](https://ffmpeg.org) installed |

See the [list of tested cameras](docs/cameras-testadas.md) (in Portuguese).

## Recording server

A separate package for a computer with Debian 13 (x64) that stays on, without a monitor. It records every enabled camera in the best quality and deletes the oldest video to make room for the new one. The desktop app can work through it, with the same interface. The drives are chosen by commands, on the server itself or through SSH.

> **Starting with v0.47.0:** use only the `MyLocalCam-Server` package and the English commands below. Do not install the obsolete `MyLocalCam-Servidor` packages (v0.46.0 and earlier). Migration between package names is not supported; desktop apps are unaffected.

1. Download `MyLocalCam-Server-<version>-amd64.deb` from the [latest release](https://github.com/Lucas-Gardini/my-local-cam/releases/latest) and run `sudo apt install ./MyLocalCam-Server-<version>-amd64.deb`.
2. Mount each drive in any folder, such as `/mnt/hd1`, with `nofail` in `/etc/fstab`. It must use a Linux format, such as ext4. System folders (`/usr`, `/etc`) and temporary ones are not accepted.
3. Choose the drives: `sudo mylocalcam-server disk add /mnt/hd1`. For part of a drive, or the system one, choose an existing folder and add a limit, such as `--limit 40GB`.
4. Run `sudo mylocalcam-server pair`. In the app, open **Settings → Where the cameras are**, paste the code and choose the server. It offers to copy the cameras and layouts of the computer.
5. Check with `sudo mylocalcam-server status`. Run `mylocalcam-server --help` to list every command. The [Portuguese guide](README.md#instalar-do-zero) explains disk preparation and troubleshooting.

### Address away from home (experimental)

An address on the internet for the recording server, through a VPS of yours, without opening ports on the router. Each phone you grant sees **live** only the cameras chosen for it, and changes nothing. Recordings, PTZ and talkback are not available from outside yet. It is off by default.

1. In your DNS, create an `A` record for a subdomain, such as `cameras.example.com`, with the address of the VPS. In Cloudflare, use the grey cloud.
2. On the VPS (Debian 12 or 13, or Ubuntu 24.04), download `MyLocalCam-Bridge-<version>-all.deb` from the [latest release](https://github.com/Lucas-Gardini/my-local-cam/releases/latest) and run `sudo apt install ./MyLocalCam-Bridge-<version>-all.deb`, then `sudo mylocalcam-bridge setup cameras.example.com`.
3. In the app, with the server in use, open **Settings → Access away from home** and paste the code. It works once, for 10 minutes.
4. To grant a phone, at home: **Grant access to a phone**, choose the cameras and create the code, valid for one device and 10 minutes. Scan the QR code with the phone.
   - **iPhone and iPad:** follow the page to add it to the Home Screen, open the installed app and type the code. Access given in Safari does not reach the app, so the code is kept for it.
   - **Android:** the page opens the cameras at once and offers **Install**.

The app keeps its own page on the phone to open at once, and never a picture. When the server has a new version, it shows **Updating the app…** and opens again by itself.

On home Wi-Fi, the app tries to stream directly from the server, including H.265 video and AAC audio when supported by the browser. Authorization still needs internet access. The enlarged camera shows **Home network** or **Internet**. If the direct connection fails or you leave home, video switches back to the internet. If the server has a firewall, allow UDP ports 8392–8423 from the home network only. The previous transport uses TCP 8391. Do not forward these ports on your router.

Access expires after 14 days without use, and removing a phone ends its video at once. Up to 3 phones watch at the same time, each with one HD video. These phones are separate from the ones of the local network.

The setup only adds a site to nginx and a rule to SSH, and undoes them if anything fails. HTTPS ends at the VPS: whoever breaks into it may see what goes through it, but not the camera passwords nor the rest of your network. To update it, run `sudo mylocalcam-bridge upgrade`, which downloads the newest version, checks where it came from and installs it: the link and the phones stay. From v0.52 or earlier, the first time is with the new `.deb`. The app tells when the VPS is behind, but cannot update it. `sudo mylocalcam-bridge remove` undoes everything.

All administration commands (use `sudo` on the server):

| Command | Purpose |
|---|---|
| `status` | Show cameras, disks, free space and warnings |
| `pair` | Generate a single-use pairing code valid for 5 minutes |
| `computer list`, `computer remove <name>` | List computers or revoke access |
| `import <file> [--yes]` | Import an app backup; skip the replacement confirmation with `--yes` |
| `disk list`, `disk add <folder> [--limit 40GB]`, `disk remove <name>` | Manage recording disks without deleting recordings on removal |
| `disk reserve <name> [--undo]` | Use a disk only when another fails; undo to return to normal use |
| `camera <name> --disk <disk\|auto>` | Choose a specific disk or automatic placement |
| `camera <name> --audio <on\|off>` | Enable or disable audio recording |
| `outside`, `outside link`, `outside on\|off\|forget` | Access from the internet through your own VPS |
| `upgrade` | Downloads, checks and installs the newest version |
| `updates`, `updates on` or `off` | Lets the app update the server. Off by default |
| `outside pair <camera>...`, `outside devices`, `outside revoke <device>` | Phones that use that address |

Check the systemd unit with `sudo systemctl status mylocalcam-server`, or its logs with `sudo journalctl -u mylocalcam-server -n 50`.

### Updating the server

The app tells when the server is behind, with the command ready to copy. Cameras, disks, devices and recordings stay, and recording stops only for a few seconds.

- **On the server:** `sudo mylocalcam-server upgrade` downloads the newest version, checks where it came from and installs it.
- **From the app:** off by default. Run `sudo mylocalcam-server updates on` once on the server, and use **Update server** in **Settings → Where the cameras are**. The app can only ask for a newer version, and any connected computer may do it. `updates off` turns it off.
- **From v0.52 or earlier:** the first time is by hand, installing the new package.

If the new version does not start, the previous one comes back by itself, and the app says what happened. Update the app as well.

### Good to know

The videos are ordinary 5-minute MP4 files. When a drive fails or is removed, its cameras move to another one. After a power cut the service comes back by itself.

The top bar always says where the cameras are, and the app never switches by itself. Cameras, layouts, authorized phones, alerts and history are kept in the server and shared by every connected computer. The theme, quality, floating camera, app password and photo folder stay in each computer. Phones and TVs can be served by the server, with the computer off.

To watch what was recorded, hover over a camera, even one that is down, and use **Recordings**: a timeline that opens on the recorded hours (zoom with the buttons or the wheel, drag it sideways, or choose **Whole day**), **2 minutes ago** for what has just happened, and a period that can be protected from deletion or saved to the computer. **Settings → Continuous recording** shows the drives and chooses the drive and sound of each camera. The app warns when a camera stops recording or a drive fails. Phones and TVs have **Recordings** on their page too, unless you turn off **May watch recordings** for that device. Keep the app and the server in the same version.

The service opens port 8390 to the local network. It is encrypted, refuses the internet and answers only authorized computers. Do not open it in the router. Removing the package keeps the cameras and the recordings.

## Security

- The app uses the internet only to look for new versions and, when you click, download the installer. Nothing about you or the cameras is sent.
- Before installing an update, it checks a signed attestation that the file was built by this repository.
- Addresses, users and passwords are encrypted with the system's data protection. This does not protect against malware running in your own session.
- The server and the VPS make the same check, and only go to GitHub when you ask for the update. The recording service cannot install anything: a separate program does, and it accepts nothing but the number of a newer version.
- The media service listens only on `127.0.0.1`.
- Access from other devices is off by default, refuses connections from the internet and never sends camera addresses or passwords. On the home network it uses HTTP, without encryption.
- A backup without a password contains readable credentials. Prefer the protected format.

## Development

```bash
npm install
npm run dev
```

Before opening a PR, run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run smoke`. Every text of the interface is written in Portuguese inside `t("…")` and needs its English version in `src/shared/en.ts`: without it, the code does not compile. The full documentation is in the [Portuguese README](README.md), and the changes of each version are in the [CHANGELOG](CHANGELOG.md).

## License

[MIT](LICENSE)
