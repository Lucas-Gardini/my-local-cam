# Third-party binary

The `go2rtc` executables are vendored from [AlexxIT/go2rtc](https://github.com/AlexxIT/go2rtc), licensed under the MIT License (see `LICENSE` in this directory). They are bundled unmodified as the media bridge for RTSP/ONVIF/DVR-IP/WebRTC handling, per `CLAUDE.md`'s architecture section.

## Verified Windows build

The bundled executable is go2rtc 1.11.0 for Windows amd64, revision `085d6ab`. The SHA-256 digest of the [official Windows archive](https://github.com/AlexxIT/go2rtc/releases/download/v1.11.0/go2rtc_win64.zip) matched the [release asset digest](https://github.com/AlexxIT/go2rtc/releases/expanded_assets/v1.11.0). The executable in that archive matched the bundled file byte for byte by SHA-256.

| File | SHA-256 |
| --- | --- |
| go2rtc_win64.zip | `581e7d4974df534c6412bde40b60feca5ac26f38a0491b5be879e8b680626668` |
| go2rtc_windows_amd64.exe, bundled as go2rtc.exe | `f2a9ab0f10f6e2fc998e320fda15d01edf5b3c66a5f834371e683c1d9bc899ba` |

## Verified Linux builds

Same version, taken unmodified from the official release assets, whose digests matched:

| File | Release asset | SHA-256 |
| --- | --- | --- |
| linux-x64/go2rtc | go2rtc_linux_amd64 | `1929e3f41bbb9dae76e0180a25271f019c66e291aef316e225fd044fbb51686c` |
| linux-arm64/go2rtc | go2rtc_linux_arm64 | `876cb62cd9140e8bb21db02b4539d44aed5b565bc24996cb94f8b9e87ea035f0` |

The offline check in `tests/bridgeIntegration.test.ts` verifies the executable digests. When updating, verify the downloaded archive against the release asset digest, then recompute the executable digest and update this file and the test.
