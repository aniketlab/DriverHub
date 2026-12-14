#pragma once
#include <windows.h>
#include <stdint.h>

#define DRIVERHUB_SHM_NAME_GLOBAL L"Global\\DriverHubPhoneWebcam_SHM_v2"
#define DRIVERHUB_SHM_NAME_LOCAL  L"Local\\DriverHubPhoneWebcam_SHM_v2"
#define DRIVERHUB_SHM_NAME DRIVERHUB_SHM_NAME_LOCAL
#define DRIVERHUB_SHM_MAGIC 0x44485743u // 'DHWC'
#define DRIVERHUB_SHM_VERSION 1u
#define DRIVERHUB_SHM_MAX_W 3840u
#define DRIVERHUB_SHM_MAX_H 2160u
#define DRIVERHUB_SHM_MAX_FRAME_BYTES (DRIVERHUB_SHM_MAX_W * DRIVERHUB_SHM_MAX_H * 4u)

// Pipe packet framing between Electron main (screenMirrorService.js) -> DriverHubCamHost.exe stdin
#define DRIVERHUB_PIPE_MAGIC 0x44484631u // 'DHF1'
#define DRIVERHUB_FLAG_CONFIG (1u << 0)
#define DRIVERHUB_FLAG_KEY    (1u << 1)
#define DRIVERHUB_FLAG_FLIP   (1u << 2)
#define DRIVERHUB_FLAG_STOP   (1u << 3)
#define DRIVERHUB_FLAG_HB     (1u << 4)
#define DRIVERHUB_FLAG_DETACH (1u << 5)

#pragma pack(push, 8)
struct DriverHubWebcamShmHeader {
    uint32_t magic;
    uint32_t version;
    volatile LONG writeSeq; // even = readable, odd = writer updating pixels
    uint32_t active;        // 1 = live webcam feed, 0 = standby
    uint32_t width;
    uint32_t height;
    uint32_t fps;
    uint32_t mirrorFlip;    // 0 = normal, 1 = horizontally mirrored
    uint64_t timestamp100ns;
    uint64_t lastHeartbeatMs;
    uint32_t reserved[4];
};

struct DriverHubPipeHeader {
    uint32_t magic;
    uint32_t payloadBytes;
    uint32_t flags;
    uint32_t reserved;
    uint64_t ptsUs;
};
#pragma pack(pop)

#ifdef __cplusplus
static_assert(sizeof(DriverHubWebcamShmHeader) == 64, "DriverHubWebcamShmHeader must be 64 bytes");
static_assert(sizeof(DriverHubPipeHeader) == 24, "DriverHubPipeHeader must be 24 bytes");
#endif
