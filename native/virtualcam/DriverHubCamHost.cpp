#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <sddl.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mftransform.h>
#include <mfvirtualcamera.h>
#include <codecapi.h>
#include <wmcodecdsp.h>
#include <io.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <vector>
#include <algorithm>

#include "DriverHubShm.h"

static volatile LONG g_running = 1;
static volatile LONG g_mirrorFlip = 0;

static bool ReadExact(void* dst, size_t bytes) {
    uint8_t* p = (uint8_t*)dst;
    size_t got = 0;
    while (got < bytes) {
        size_t n = fread(p + got, 1, bytes - got, stdin);
        if (n == 0) return false;
        got += n;
    }
    return true;
}

static inline uint8_t ClampU8(int v) {
    return (uint8_t)(v < 0 ? 0 : (v > 255 ? 255 : v));
}

// Convert NV12 (BT.601 studio swing) -> Top-Down BGRA inside Shared Memory
static void ConvertNv12ToBgra(
    const uint8_t* yPlane,
    const uint8_t* uvPlane,
    int yStride,
    int uvStride,
    int width,
    int height,
    uint8_t* dstBgra
) {
    for (int y = 0; y < height; ++y) {
        const uint8_t* yRow = yPlane + (size_t)y * yStride;
        const uint8_t* uvRow = uvPlane + (size_t)(y >> 1) * uvStride;
        uint8_t* out = dstBgra + (size_t)y * width * 4;

        for (int x = 0; x < width; ++x) {
            int C = (int)yRow[x] - 16;
            if (C < 0) C = 0;
            int uvIdx = (x & ~1);
            int D = (int)uvRow[uvIdx] - 128;
            int E = (int)uvRow[uvIdx + 1] - 128;

            int yScaled = 298 * C;
            int r = (yScaled + 409 * E + 128) >> 8;
            int g = (yScaled - 100 * D - 208 * E + 128) >> 8;
            int b = (yScaled + 516 * D + 128) >> 8;

            out[0] = ClampU8(b);
            out[1] = ClampU8(g);
            out[2] = ClampU8(r);
            out[3] = 255;
            out += 4;
        }
    }
}

struct ShmWriter {
    HANDLE handle = nullptr;
    BYTE* view = nullptr;
    bool openedGlobal = false;

    bool Open(bool preserveExisting = false) {
        openedGlobal = false;
        size_t totalSize = sizeof(DriverHubWebcamShmHeader) + DRIVERHUB_SHM_MAX_FRAME_BYTES;
        DWORD sizeHigh = (DWORD)((uint64_t)totalSize >> 32);
        DWORD sizeLow = (DWORD)(totalSize & 0xFFFFFFFFu);
        bool existed = false;

        PSECURITY_DESCRIPTOR sd = nullptr;
        SECURITY_ATTRIBUTES sa{};
        sa.nLength = sizeof(sa);
        sa.bInheritHandle = FALSE;
        // Allow Authenticated Users/Admin/System full access (prevents Admin<->User SHM lock); Everyone, AppPackages & LocalService read-only + Low Integrity
        if (ConvertStringSecurityDescriptorToSecurityDescriptorW(
            L"D:(A;;GA;;;AU)(A;;GA;;;BA)(A;;GA;;;SY)(A;;GR;;;WD)(A;;GR;;;AC)(A;;GR;;;LS)S:(ML;;NW;;;LW)",
            SDDL_REVISION_1, &sd, nullptr)) {
            sa.lpSecurityDescriptor = sd;
            handle = CreateFileMappingW(INVALID_HANDLE_VALUE, &sa, PAGE_READWRITE, sizeHigh, sizeLow, DRIVERHUB_SHM_NAME_GLOBAL);
            if (handle) {
                openedGlobal = true;
                existed = (GetLastError() == ERROR_ALREADY_EXISTS);
            } else {
                handle = CreateFileMappingW(INVALID_HANDLE_VALUE, &sa, PAGE_READWRITE, sizeHigh, sizeLow, DRIVERHUB_SHM_NAME_LOCAL);
                existed = (handle != nullptr && GetLastError() == ERROR_ALREADY_EXISTS);
            }
            LocalFree(sd);
        }
        // Fallback cleanly if custom SDDL / Global namespace failed under restricted account
        if (!handle) {
            fprintf(stderr, "SHM global/sd failed err=%lu\n", GetLastError());
            handle = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, sizeHigh, sizeLow, DRIVERHUB_SHM_NAME_LOCAL);
            existed = (handle != nullptr && GetLastError() == ERROR_ALREADY_EXISTS);
            if (!handle) fprintf(stderr, "SHM local null failed err=%lu\n", GetLastError());
        }
        if (!handle) return false;

        view = (BYTE*)MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, totalSize);
        if (!view) {
            fprintf(stderr, "SHM MapView1 failed err=%lu\n", GetLastError());
            CloseHandle(handle);
            handle = nullptr;
            openedGlobal = false;
            // Final fallback: recreate Local\ with default security if MapViewOfFile was rejected
            handle = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, sizeHigh, sizeLow, DRIVERHUB_SHM_NAME_LOCAL);
            existed = (handle != nullptr && GetLastError() == ERROR_ALREADY_EXISTS);
            if (!handle) return false;
            view = (BYTE*)MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, totalSize);
            if (!view) {
                fprintf(stderr, "SHM MapView2 failed err=%lu\n", GetLastError());
                CloseHandle(handle);
                handle = nullptr;
                return false;
            }
        }

        DriverHubWebcamShmHeader* hdr = Header();
        if (preserveExisting && existed &&
            hdr->magic == DRIVERHUB_SHM_MAGIC &&
            hdr->version == DRIVERHUB_SHM_VERSION &&
            hdr->active == 1) {
            // Preserve live frame during seamless camera lens/resolution/transport switch
            hdr->lastHeartbeatMs = GetTickCount64();
            return true;
        }
        ZeroMemory(hdr, sizeof(*hdr));
        hdr->magic = DRIVERHUB_SHM_MAGIC;
        hdr->version = DRIVERHUB_SHM_VERSION;
        hdr->lastHeartbeatMs = GetTickCount64();
        return true;
    }

    DriverHubWebcamShmHeader* Header() const {
        return (DriverHubWebcamShmHeader*)view;
    }

    void MarkStandby() {
        if (!view) return;
        DriverHubWebcamShmHeader* hdr = Header();
        InterlockedIncrement(&hdr->writeSeq);
        MemoryBarrier();
        hdr->active = 0;
        hdr->lastHeartbeatMs = GetTickCount64();
        MemoryBarrier();
        InterlockedIncrement(&hdr->writeSeq);
    }

    void TouchHeartbeat() {
        if (!view) return;
        Header()->lastHeartbeatMs = GetTickCount64();
    }

    void Close(bool markStandby = true) {
        if (view) {
            if (markStandby) MarkStandby();
            UnmapViewOfFile(view);
            view = nullptr;
        }
        if (handle) {
            CloseHandle(handle);
            handle = nullptr;
        }
        openedGlobal = false;
    }
};

struct DecoderPipeline {
    IMFTransform* mft = nullptr;
    IMFSample* outSample = nullptr;
    IMFMediaBuffer* outBuf = nullptr;
    int codedW = 1280;
    int codedH = 720;
    int visW = 1280;
    int visH = 720;
    int offX = 0;
    int offY = 0;
    LONG stride = 1280;
    std::vector<uint8_t> bgraStage;

    bool Init() {
        HRESULT hr = CoCreateInstance(CLSID_CMSH264DecoderMFT, nullptr, CLSCTX_INPROC_SERVER, IID_IMFTransform, (void**)&mft);
        if (FAILED(hr) || !mft) return false;

        // Enable low-latency decoding when supported
        IMFAttributes* mftAttrs = nullptr;
        if (SUCCEEDED(mft->GetAttributes(&mftAttrs)) && mftAttrs) {
            mftAttrs->SetUINT32(MF_LOW_LATENCY, TRUE);
            mftAttrs->Release();
        }
        ICodecAPI* codecApi = nullptr;
        if (SUCCEEDED(mft->QueryInterface(IID_ICodecAPI, (void**)&codecApi)) && codecApi) {
            VARIANT var{};
            var.vt = VT_UI4;
            var.ulVal = 1;
            if (FAILED(codecApi->SetValue(&CODECAPI_AVLowLatencyMode, &var))) {
                VariantInit(&var);
                var.vt = VT_BOOL;
                var.boolVal = VARIANT_TRUE;
                codecApi->SetValue(&CODECAPI_AVLowLatencyMode, &var);
            }
            codecApi->Release();
        }

        IMFMediaType* inType = nullptr;
        if (FAILED(MFCreateMediaType(&inType))) return false;
        inType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
        inType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
        inType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
        MFSetAttributeSize(inType, MF_MT_FRAME_SIZE, 1280, 720);
        hr = mft->SetInputType(0, inType, 0);
        inType->Release();
        if (FAILED(hr)) return false;

        if (!ConfigureOutputNv12()) return false;

        mft->ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0);
        mft->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0);
        mft->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);
        return true;
    }

    bool ConfigureOutputNv12() {
        for (DWORD idx = 0; ; ++idx) {
            IMFMediaType* cand = nullptr;
            HRESULT hr = mft->GetOutputAvailableType(0, idx, &cand);
            if (FAILED(hr)) break;

            GUID sub{};
            if (SUCCEEDED(cand->GetGUID(MF_MT_SUBTYPE, &sub)) && sub == MFVideoFormat_NV12) {
                hr = mft->SetOutputType(0, cand, 0);
                if (SUCCEEDED(hr)) {
                    RefreshOutputGeometry(cand);
                    cand->Release();
                    EnsureOutputSample();
                    return true;
                }
            }
            cand->Release();
        }
        return false;
    }

    void RefreshOutputGeometry(IMFMediaType* mt) {
        UINT32 w = 1280, h = 720;
        if (SUCCEEDED(MFGetAttributeSize(mt, MF_MT_FRAME_SIZE, &w, &h)) && w > 0 && h > 0) {
            codedW = (int)w;
            codedH = (int)h;
            visW = codedW;
            visH = codedH;
            offX = 0;
            offY = 0;
        }
        MFVideoArea area{};
        if (SUCCEEDED(mt->GetBlob(MF_MT_MINIMUM_DISPLAY_APERTURE, (UINT8*)&area, sizeof(area), nullptr))) {
            if (area.Area.cx > 0 && area.Area.cy > 0) {
                offX = area.OffsetX.value;
                offY = area.OffsetY.value;
                visW = (std::min)(codedW - offX, (int)area.Area.cx);
                visH = (std::min)(codedH - offY, (int)area.Area.cy);
            }
        } else {
            // H.264 macroblock alignment: crop 16px-padded 1080/2160 heights when no aperture attribute present
            if (visW == 1920 && visH == 1088) visH = 1080;
            else if (visW == 3840 && visH == 2176) visH = 2160;
            else if (visW == 1088 && visH == 1920) visW = 1080;
            else if (visW == 2176 && visH == 3840) visW = 2160;
        }

        UINT32 rawStride = 0;
        if (SUCCEEDED(mt->GetUINT32(MF_MT_DEFAULT_STRIDE, &rawStride)) && rawStride != 0) {
            stride = (LONG)(int32_t)rawStride;
            if (stride < 0) stride = -stride;
        } else {
            stride = (LONG)codedW;
        }
        if (visW > (int)DRIVERHUB_SHM_MAX_W) visW = (int)DRIVERHUB_SHM_MAX_W;
        if (visH > (int)DRIVERHUB_SHM_MAX_H) visH = (int)DRIVERHUB_SHM_MAX_H;
    }

    void EnsureOutputSample() {
        MFT_OUTPUT_STREAM_INFO info{};
        if (FAILED(mft->GetOutputStreamInfo(0, &info))) return;
        if (info.dwFlags & MFT_OUTPUT_STREAM_PROVIDES_SAMPLES) {
            if (outSample) { outSample->Release(); outSample = nullptr; }
            if (outBuf) { outBuf->Release(); outBuf = nullptr; }
            return;
        }
        DWORD need = (std::max<DWORD>)(info.cbSize, (DWORD)(abs(stride) * codedH * 3 / 2 + 4096));
        if (outBuf) {
            DWORD curMax = 0;
            if (SUCCEEDED(outBuf->GetMaxLength(&curMax)) && curMax >= need) {
                // Reset length and wrap in a fresh IMFSample so CMSH264DecoderMFT does not reject reused sample state (E_FAIL)
                outBuf->SetCurrentLength(0);
                if (outSample) { outSample->Release(); outSample = nullptr; }
                if (SUCCEEDED(MFCreateSample(&outSample))) {
                    outSample->AddBuffer(outBuf);
                }
                return;
            }
        }
        if (outSample) { outSample->Release(); outSample = nullptr; }
        if (outBuf) { outBuf->Release(); outBuf = nullptr; }
        if (SUCCEEDED(MFCreateAlignedMemoryBuffer(need, MF_64_BYTE_ALIGNMENT, &outBuf)) &&
            SUCCEEDED(MFCreateSample(&outSample))) {
            outSample->AddBuffer(outBuf);
        }
    }

    void DrainOutputs(uint64_t ptsUs, ShmWriter& shm) {
        for (;;) {
            EnsureOutputSample();
            MFT_OUTPUT_DATA_BUFFER outData{};
            outData.dwStreamID = 0;
            outData.pSample = outSample;
            DWORD status = 0;
            HRESULT hr = mft->ProcessOutput(0, 1, &outData, &status);

            if (outData.pEvents) outData.pEvents->Release();

            if (hr == MF_E_TRANSFORM_STREAM_CHANGE) {
                if (!ConfigureOutputNv12()) break;
                continue;
            }
            if (hr == MF_E_TRANSFORM_NEED_MORE_INPUT || FAILED(hr)) {
                break;
            }

            IMFSample* produced = outData.pSample ? outData.pSample : outSample;
            if (produced) {
                PublishSample(produced, ptsUs, shm);
                if (!outSample && outData.pSample) {
                    outData.pSample->Release();
                }
            }
        }
    }

    bool DecodeAndPublish(const uint8_t* h264Data, size_t len, uint64_t ptsUs, ShmWriter& shm) {
        if (!mft || !h264Data || len == 0) return false;

        IMFMediaBuffer* inBuf = nullptr;
        IMFSample* inSample = nullptr;
        if (FAILED(MFCreateMemoryBuffer((DWORD)len, &inBuf))) return false;
        BYTE* inPtr = nullptr;
        if (SUCCEEDED(inBuf->Lock(&inPtr, nullptr, nullptr))) {
            memcpy(inPtr, h264Data, len);
            inBuf->Unlock();
            inBuf->SetCurrentLength((DWORD)len);
        }
        if (SUCCEEDED(MFCreateSample(&inSample))) {
            inSample->AddBuffer(inBuf);
            inSample->SetSampleTime((LONGLONG)(ptsUs * 10ULL));
            inSample->SetSampleDuration(333333LL);
            HRESULT hrIn = mft->ProcessInput(0, inSample, 0);
            if (hrIn == MF_E_NOTACCEPTING) {
                DrainOutputs(ptsUs, shm);
                mft->ProcessInput(0, inSample, 0);
            }
            inSample->Release();
        }
        inBuf->Release();

        DrainOutputs(ptsUs, shm);
        return true;
    }

    void PublishSample(IMFSample* sample, uint64_t ptsUs, ShmWriter& shm) {
        if (!shm.view) return;

        IMFMediaType* curMt = nullptr;
        if (SUCCEEDED(mft->GetOutputCurrentType(0, &curMt)) && curMt) {
            RefreshOutputGeometry(curMt);
            curMt->Release();
        }

        IMFMediaBuffer* buf = nullptr;
        if (FAILED(sample->ConvertToContiguousBuffer(&buf)) || !buf) return;

        IMF2DBuffer* buf2d = nullptr;
        BYTE* ptr = nullptr;
        LONG pitch = stride;
        bool locked2d = false;
        bool locked1d = false;

        if (SUCCEEDED(buf->QueryInterface(IID_IMF2DBuffer, (void**)&buf2d)) && buf2d) {
            if (SUCCEEDED(buf2d->Lock2D(&ptr, &pitch))) {
                locked2d = true;
            }
        }
        if (!locked2d) {
            DWORD curLen = 0;
            if (SUCCEEDED(buf->Lock(&ptr, nullptr, &curLen))) {
                locked1d = true;
                pitch = stride;
            }
        }

        if (ptr && visW >= 2 && visH >= 2) {
            int pAbs = pitch < 0 ? -pitch : pitch;
            const uint8_t* yBase = ptr + (size_t)offY * pAbs + offX;
            const uint8_t* uvBase = ptr + (size_t)codedH * pAbs + (size_t)(offY >> 1) * pAbs + (offX & ~1);

            size_t copyBytes = (size_t)visW * (size_t)visH * 4;
            if (bgraStage.size() < copyBytes) bgraStage.resize(copyBytes);
            ConvertNv12ToBgra(yBase, uvBase, pAbs, pAbs, visW, visH, bgraStage.data());

            DriverHubWebcamShmHeader* hdr = shm.Header();
            uint8_t* dst = shm.view + sizeof(DriverHubWebcamShmHeader);

            bool doubleBuf = (copyBytes * 2 <= DRIVERHUB_SHM_MAX_FRAME_BYTES);
            uint32_t nextSlot = 0;
            if (doubleBuf && hdr->reserved[0] == 0x44485332u && hdr->reserved[2] == (uint32_t)copyBytes) {
                nextSlot = (hdr->reserved[1] & 1u) ? 0u : 1u;
            }
            if (doubleBuf) {
                memcpy(dst + (size_t)nextSlot * copyBytes, bgraStage.data(), copyBytes);
                MemoryBarrier();
            }
            InterlockedIncrement(&hdr->writeSeq);
            MemoryBarrier();
            if (!doubleBuf) {
                memcpy(dst, bgraStage.data(), copyBytes);
            }
            hdr->active = 1;
            hdr->width = (uint32_t)visW;
            hdr->height = (uint32_t)visH;
            hdr->fps = 30;
            hdr->mirrorFlip = (uint32_t)InterlockedCompareExchange(&g_mirrorFlip, 0, 0);
            hdr->timestamp100ns = ptsUs * 10ULL;
            hdr->lastHeartbeatMs = GetTickCount64();
            if (doubleBuf) {
                hdr->reserved[0] = 0x44485332u;
                hdr->reserved[1] = nextSlot;
                hdr->reserved[2] = (uint32_t)copyBytes;
            } else {
                hdr->reserved[0] = 0;
                hdr->reserved[1] = 0;
                hdr->reserved[2] = 0;
            }
            MemoryBarrier();
            InterlockedIncrement(&hdr->writeSeq);
        }

        if (locked2d && buf2d) buf2d->Unlock2D();
        if (locked1d) buf->Unlock();
        if (buf2d) buf2d->Release();
        buf->Release();
    }

    void Shutdown() {
        if (outSample) { outSample->Release(); outSample = nullptr; }
        if (outBuf) { outBuf->Release(); outBuf = nullptr; }
        if (mft) { mft->Release(); mft = nullptr; }
    }
};

struct HeartbeatCtx {
    ShmWriter* shm;
};

static DWORD WINAPI HeartbeatProc(LPVOID param) {
    ShmWriter* shm = ((HeartbeatCtx*)param)->shm;
    while (InterlockedCompareExchange(&g_running, 1, 1) == 1) {
        shm->TouchHeartbeat();
        Sleep(250);
    }
    return 0;
}

int main(int argc, char** argv) {
    _setmode(_fileno(stdin), _O_BINARY);
    bool preserveOnStart = false;
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--preserve") == 0) preserveOnStart = true;
    }

    if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED))) return 1;
    if (FAILED(MFStartup(MF_VERSION))) {
        CoUninitialize();
        return 1;
    }

    ShmWriter shm;
    if (!shm.Open(preserveOnStart)) {
        MFShutdown();
        CoUninitialize();
        return 2;
    }

    DecoderPipeline dec;
    if (!dec.Init()) {
        shm.Close();
        MFShutdown();
        CoUninitialize();
        return 3;
    }

    HeartbeatCtx hbCtx{ &shm };
    HANDLE hbThread = CreateThread(nullptr, 0, HeartbeatProc, &hbCtx, 0, nullptr);

    // On Windows 11 (22000+), also start MFCreateVirtualCamera when Global\ SHM is active so Session-0 FrameServer (WhatsApp Desktop / Store apps & Chrome) reads live frames instead of Standby.
    IMFVirtualCamera* mfVCam = nullptr;
    if (shm.openedGlobal) {
        typedef HRESULT(STDAPICALLTYPE* FnMFCreateVCam)(
            MFVirtualCameraType, MFVirtualCameraLifetime, MFVirtualCameraAccess,
            LPCWSTR, LPCWSTR, const GUID*, ULONG, IMFVirtualCamera**);
        HMODULE hMfSensor = LoadLibraryW(L"Mfsensorgroup.dll");
        if (hMfSensor) {
            auto pfnCreate = (FnMFCreateVCam)GetProcAddress(hMfSensor, "MFCreateVirtualCamera");
            auto pfnSupported = (HRESULT(STDAPICALLTYPE*)(MFVirtualCameraType, BOOL*))GetProcAddress(hMfSensor, "MFIsVirtualCameraTypeSupported");
            BOOL vcamSupported = -1;
            if (pfnSupported) pfnSupported(MFVirtualCameraType_SoftwareCameraSource, &vcamSupported);
            if (pfnCreate) {
                ULONGLONG t0 = GetTickCount64();
                HRESULT hrV = pfnCreate(
                    MFVirtualCameraType_SoftwareCameraSource,
                    MFVirtualCameraLifetime_Session,
                    MFVirtualCameraAccess_CurrentUser,
                    L"DriverHub PhoneWebcam (Win11)",
                    L"{E4E1900A-C568-4A99-B251-FC62A7EB6462}",
                    nullptr,
                    0,
                    &mfVCam
                );
                ULONGLONG t1 = GetTickCount64();
                if (SUCCEEDED(hrV) && mfVCam) {
                    HRESULT hrStart = mfVCam->Start(nullptr);
                    ULONGLONG t2 = GetTickCount64();
                    if (FAILED(hrStart)) {
                        fprintf(stderr, "MFVirtualCamera::Start (pid=%lu sup=%d dtCreate=%llu dtStart=%llu) failed: 0x%08X\n",
                            GetCurrentProcessId(), (int)vcamSupported, (unsigned long long)(t1 - t0), (unsigned long long)(t2 - t1), (unsigned)hrStart);
                        mfVCam->Release();
                        mfVCam = nullptr;
                    }
                } else {
                    fprintf(stderr, "MFCreateVirtualCamera failed: 0x%08X\n", (unsigned)hrV);
                }
            }
        }
    }

    std::vector<uint8_t> configCache;
    std::vector<uint8_t> payloadBuf;
    std::vector<uint8_t> combinedBuf;

    bool skipStandbyOnExit = false;
    DriverHubPipeHeader hdr{};
    while (ReadExact(&hdr, sizeof(hdr))) {
        if (hdr.magic != DRIVERHUB_PIPE_MAGIC) break;
        if (hdr.payloadBytes > 16 * 1024 * 1024u) break;

        if (hdr.payloadBytes > 0) {
            payloadBuf.resize(hdr.payloadBytes);
            if (!ReadExact(payloadBuf.data(), hdr.payloadBytes)) break;
        } else {
            payloadBuf.clear();
        }

        InterlockedExchange(&g_mirrorFlip, (hdr.flags & DRIVERHUB_FLAG_FLIP) ? 1 : 0);
        if (shm.view) {
            shm.Header()->mirrorFlip = (uint32_t)InterlockedCompareExchange(&g_mirrorFlip, 0, 0);
        }

        if (hdr.flags & DRIVERHUB_FLAG_DETACH) {
            skipStandbyOnExit = true;
            break;
        }
        if (hdr.flags & DRIVERHUB_FLAG_STOP) {
            shm.MarkStandby();
            continue;
        }
        if (hdr.flags & DRIVERHUB_FLAG_HB) {
            shm.TouchHeartbeat();
            continue;
        }
        if (hdr.flags & DRIVERHUB_FLAG_CONFIG) {
            configCache = payloadBuf;
            continue;
        }

        if (payloadBuf.empty()) continue;

        if ((hdr.flags & DRIVERHUB_FLAG_KEY) && !configCache.empty()) {
            combinedBuf.resize(configCache.size() + payloadBuf.size());
            memcpy(combinedBuf.data(), configCache.data(), configCache.size());
            memcpy(combinedBuf.data() + configCache.size(), payloadBuf.data(), payloadBuf.size());
            dec.DecodeAndPublish(combinedBuf.data(), combinedBuf.size(), hdr.ptsUs, shm);
        } else {
            dec.DecodeAndPublish(payloadBuf.data(), payloadBuf.size(), hdr.ptsUs, shm);
        }
    }

    InterlockedExchange(&g_running, 0);
    if (mfVCam) {
        mfVCam->Stop();
        mfVCam->Shutdown();
        mfVCam->Release();
        mfVCam = nullptr;
    }
    if (hbThread) {
        WaitForSingleObject(hbThread, 2000);
        CloseHandle(hbThread);
    }

    dec.Shutdown();
    shm.Close(!skipStandbyOnExit);
    MFShutdown();
    CoUninitialize();
    return 0;
}
