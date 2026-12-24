# Third-party binary

`go2rtc.exe` is vendored from [AlexxIT/go2rtc](https://github.com/AlexxIT/go2rtc), licensed under the MIT License (see `LICENSE` in this directory). It is bundled unmodified as the media bridge for RTSP/ONVIF/DVR-IP/WebRTC handling, per `CLAUDE.md`'s architecture section.

## Verified Windows build

The bundled executable is go2rtc 1.9.14 for Windows amd64, revision `b5948cf`. The SHA-256 digest of the [official Windows archive](https://github.com/AlexxIT/go2rtc/releases/download/v1.9.14/go2rtc_win64.zip) matched the [release asset digest](https://github.com/AlexxIT/go2rtc/releases/expanded_assets/v1.9.14). The executable in that archive matched the bundled file byte for byte by SHA-256.

| File | SHA-256 |
| --- | --- |
| go2rtc_win64.zip | `dd4167d75cb04abe618855b7c71f8658bd009f60c1a71835d134d2c11c939907` |
| go2rtc.exe | `923d57252e8139a69c52e4acc1e399a640244a8ef457fd9b7267a25847d68f8c` |

The offline check in `tests/bridgeIntegration.test.ts` verifies the executable digest. When updating, verify the downloaded archive against the release asset digest, then recompute the executable digest and update this file and the test.
