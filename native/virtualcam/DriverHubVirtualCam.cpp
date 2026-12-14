#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dshow.h>
#include <dvdmedia.h>
#include <initguid.h>
#include <olectl.h>
#include <mmsystem.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <algorithm>
#include <vector>

#include "DriverHubShm.h"

// {73D6535A-68DD-4E68-96DE-696ECFDFA8AE}
DEFINE_GUID(CLSID_DriverHubVirtualCam,
    0x73d6535a, 0x68dd, 0x4e68, 0x96, 0xde, 0x69, 0x6e, 0xcf, 0xdf, 0xa8, 0xae);

// Media subtype for NV12 if missing from older uuids headers
// {3231564E-0000-0010-8000-00AA00389B71}
DEFINE_GUID(DH_MEDIASUBTYPE_NV12,
    0x3231564e, 0x0000, 0x0010, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71);

static const wchar_t* kFilterName = L"DriverHub PhoneWebcam";
static const wchar_t* kPinName = L"Capture";
static const wchar_t* kClsidStr = L"{73D6535A-68DD-4E68-96DE-696ECFDFA8AE}";
static const wchar_t* kCategoryStr = L"{860BB310-5D01-11D0-BD3B-00A0C911CE86}";

// DirectShow FilterData binary (Version 2, MERIT_DO_NOT_USE, 1 Output Pin, MEDIATYPE_Video / NV12)
static const BYTE kFilterDataBlob[88] = {
    0x02,0x00,0x00,0x00, 0x00,0x00,0x20,0x00, 0x01,0x00,0x00,0x00, 0x00,0x00,0x00,0x00,
    0x30,0x70,0x69,0x33, 0x08,0x00,0x00,0x00, 0x00,0x00,0x00,0x00, 0x01,0x00,0x00,0x00,
    0x00,0x00,0x00,0x00, 0x00,0x00,0x00,0x00, 0x30,0x74,0x79,0x33, 0x00,0x00,0x00,0x00,
    0x38,0x00,0x00,0x00, 0x48,0x00,0x00,0x00,
    0x76,0x69,0x64,0x73, 0x00,0x00,0x10,0x00, 0x80,0x00,0x00,0xAA, 0x00,0x38,0x9B,0x71,
    0x4E,0x56,0x31,0x32, 0x00,0x00,0x10,0x00, 0x80,0x00,0x00,0xAA, 0x00,0x38,0x9B,0x71
};

static HMODULE g_hModule = nullptr;
static LONG g_dllLocks = 0;

static void DllAddRef() { InterlockedIncrement(&g_dllLocks); }
static void DllRelease() { InterlockedDecrement(&g_dllLocks); }

struct FormatPreset {
    int width;
    int height;
    int fps;
    int pixelKind; // 0 = NV12, 1 = YUY2, 2 = RGB32
};

static const FormatPreset kPresets[] = {
    { 1280,  720, 30, 0 }, // NV12 720p30
    { 1920, 1080, 30, 0 }, // NV12 1080p30
    { 1280,  720, 60, 0 }, // NV12 720p60
    { 1920, 1080, 60, 0 }, // NV12 1080p60
    {  640,  480, 30, 0 }, // NV12 480p30
    { 1280,  720, 30, 1 }, // YUY2 720p30
    { 1920, 1080, 30, 1 }, // YUY2 1080p30
    {  640,  480, 30, 1 }, // YUY2 480p30
    { 1280,  720, 30, 2 }, // RGB32 720p30
    { 1920, 1080, 30, 2 }, // RGB32 1080p30
    {  640,  480, 30, 2 }, // RGB32 480p30
};
static const int kPresetCount = (int)(sizeof(kPresets) / sizeof(kPresets[0]));

static GUID PixelKindToSubtype(int pixelKind) {
    if (pixelKind == 0) return DH_MEDIASUBTYPE_NV12;
    if (pixelKind == 1) return MEDIASUBTYPE_YUY2;
    return MEDIASUBTYPE_RGB32;
}

static DWORD PixelKindCompression(int pixelKind) {
    if (pixelKind == 0) return MAKEFOURCC('N', 'V', '1', '2');
    if (pixelKind == 1) return MAKEFOURCC('Y', 'U', 'Y', '2');
    return BI_RGB;
}

static WORD PixelKindBpp(int pixelKind) {
    if (pixelKind == 0) return 12;
    if (pixelKind == 1) return 16;
    return 32;
}

static DWORD CalcImageBytes(int w, int h, int pixelKind) {
    if (pixelKind == 0) return (DWORD)((w * h * 3) / 2);
    if (pixelKind == 1) return (DWORD)(w * h * 2);
    return (DWORD)(w * h * 4);
}

static void FreeMtMembers(AM_MEDIA_TYPE& mt) {
    if (mt.cbFormat != 0 && mt.pbFormat != nullptr) {
        CoTaskMemFree(mt.pbFormat);
        mt.pbFormat = nullptr;
        mt.cbFormat = 0;
    }
    if (mt.pUnk != nullptr) {
        mt.pUnk->Release();
        mt.pUnk = nullptr;
    }
}

static HRESULT CopyMt(AM_MEDIA_TYPE* dst, const AM_MEDIA_TYPE* src) {
    if (!dst || !src) return E_POINTER;
    *dst = *src;
    dst->pbFormat = nullptr;
    dst->pUnk = nullptr;
    if (src->cbFormat > 0 && src->pbFormat) {
        dst->pbFormat = (BYTE*)CoTaskMemAlloc(src->cbFormat);
        if (!dst->pbFormat) {
            dst->cbFormat = 0;
            return E_OUTOFMEMORY;
        }
        memcpy(dst->pbFormat, src->pbFormat, src->cbFormat);
    }
    if (src->pUnk) {
        src->pUnk->AddRef();
        dst->pUnk = src->pUnk;
    }
    return S_OK;
}

static AM_MEDIA_TYPE* CreateVideoMediaType(const FormatPreset& preset) {
    AM_MEDIA_TYPE* mt = (AM_MEDIA_TYPE*)CoTaskMemAlloc(sizeof(AM_MEDIA_TYPE));
    if (!mt) return nullptr;
    ZeroMemory(mt, sizeof(AM_MEDIA_TYPE));

    VIDEOINFOHEADER* vih = (VIDEOINFOHEADER*)CoTaskMemAlloc(sizeof(VIDEOINFOHEADER));
    if (!vih) {
        CoTaskMemFree(mt);
        return nullptr;
    }
    ZeroMemory(vih, sizeof(VIDEOINFOHEADER));

    DWORD imgSize = CalcImageBytes(preset.width, preset.height, preset.pixelKind);
    REFERENCE_TIME avgTime = 10000000LL / (preset.fps > 0 ? preset.fps : 30);

    vih->rcSource = { 0, 0, preset.width, preset.height };
    vih->rcTarget = { 0, 0, preset.width, preset.height };
    vih->AvgTimePerFrame = avgTime;
    vih->dwBitRate = imgSize * 8 * (preset.fps > 0 ? preset.fps : 30);
    vih->bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    vih->bmiHeader.biWidth = preset.width;
    vih->bmiHeader.biHeight = preset.height;
    vih->bmiHeader.biPlanes = 1;
    vih->bmiHeader.biBitCount = PixelKindBpp(preset.pixelKind);
    vih->bmiHeader.biCompression = PixelKindCompression(preset.pixelKind);
    vih->bmiHeader.biSizeImage = imgSize;

    mt->majortype = MEDIATYPE_Video;
    mt->subtype = PixelKindToSubtype(preset.pixelKind);
    mt->bFixedSizeSamples = TRUE;
    mt->bTemporalCompression = FALSE;
    mt->lSampleSize = imgSize;
    mt->formattype = FORMAT_VideoInfo;
    mt->cbFormat = sizeof(VIDEOINFOHEADER);
    mt->pbFormat = (BYTE*)vih;
    return mt;
}

static bool ExtractVideoFormat(const AM_MEDIA_TYPE* mt, int& outW, int& outH, int& outFps, int& outKind, bool& outBottomUpRgb) {
    if (!mt || mt->majortype != MEDIATYPE_Video) return false;
    int kind = -1;
    if (mt->subtype == DH_MEDIASUBTYPE_NV12) kind = 0;
    else if (mt->subtype == MEDIASUBTYPE_YUY2) kind = 1;
    else if (mt->subtype == MEDIASUBTYPE_RGB32) kind = 2;
    else return false;

    const BITMAPINFOHEADER* bmi = nullptr;
    REFERENCE_TIME avgTime = 333333LL;
    if (mt->formattype == FORMAT_VideoInfo && mt->cbFormat >= sizeof(VIDEOINFOHEADER) && mt->pbFormat) {
        const VIDEOINFOHEADER* vih = (const VIDEOINFOHEADER*)mt->pbFormat;
        bmi = &vih->bmiHeader;
        if (vih->AvgTimePerFrame > 0) avgTime = vih->AvgTimePerFrame;
    } else if (mt->formattype == FORMAT_VideoInfo2 && mt->cbFormat >= sizeof(VIDEOINFOHEADER2) && mt->pbFormat) {
        const VIDEOINFOHEADER2* vih2 = (const VIDEOINFOHEADER2*)mt->pbFormat;
        bmi = &vih2->bmiHeader;
        if (vih2->AvgTimePerFrame > 0) avgTime = vih2->AvgTimePerFrame;
    } else {
        return false;
    }

    int w = bmi->biWidth;
    int rawH = bmi->biHeight;
    int h = abs(rawH);
    if (w < 160 || w > 3840 || h < 120 || h > 2160) return false;
    if ((w % 2) != 0 || (h % 2) != 0) return false;

    int fps = (int)((10000000LL + avgTime / 2) / avgTime);
    if (fps < 5) fps = 5;
    if (fps > 60) fps = 60;

    outW = w;
    outH = h;
    outFps = fps;
    outKind = kind;
    outBottomUpRgb = (kind == 2 && rawH > 0);
    return true;
}

static inline uint8_t ClampU8(int v) {
    return (uint8_t)(v < 0 ? 0 : (v > 255 ? 255 : v));
}

// BT.601 studio swing (Y: 16..235, UV: 16..240) integer math
static inline void BgrToYuv(uint8_t b, uint8_t g, uint8_t r, int& y, int& u, int& v) {
    y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
    u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
    v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
}

class CVirtualCamFilter;

class CEnumMediaTypes final : public IEnumMediaTypes {
    LONG m_ref = 1;
    int m_index = 0;
public:
    explicit CEnumMediaTypes(int startIdx = 0) : m_index(startIdx) { DllAddRef(); }
    ~CEnumMediaTypes() { DllRelease(); }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IEnumMediaTypes) {
            *ppv = static_cast<IEnumMediaTypes*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }
    HRESULT STDMETHODCALLTYPE Next(ULONG cMediaTypes, AM_MEDIA_TYPE** ppMediaTypes, ULONG* pcFetched) override {
        if (!ppMediaTypes) return E_POINTER;
        ULONG fetched = 0;
        while (fetched < cMediaTypes && m_index < kPresetCount) {
            AM_MEDIA_TYPE* mt = CreateVideoMediaType(kPresets[m_index]);
            if (!mt) return E_OUTOFMEMORY;
            ppMediaTypes[fetched++] = mt;
            m_index++;
        }
        if (pcFetched) *pcFetched = fetched;
        return (fetched == cMediaTypes) ? S_OK : S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE Skip(ULONG cMediaTypes) override {
        m_index = (std::min)(kPresetCount, m_index + (int)cMediaTypes);
        return (m_index < kPresetCount) ? S_OK : S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE Reset() override {
        m_index = 0;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Clone(IEnumMediaTypes** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new CEnumMediaTypes(m_index);
        return *ppEnum ? S_OK : E_OUTOFMEMORY;
    }
};

class CVirtualCamPin final : public IPin, public IAMStreamConfig, public IKsPropertySet {
    LONG m_ref = 1;
    CVirtualCamFilter* m_filter = nullptr;
    CRITICAL_SECTION m_lock{};

    IPin* m_connectedPin = nullptr;
    IMemInputPin* m_inputPin = nullptr;
    IMemAllocator* m_allocator = nullptr;
    AM_MEDIA_TYPE m_mt{};
    bool m_hasMt = false;

    int m_outW = 1280;
    int m_outH = 720;
    int m_outFps = 30;
    int m_outKind = 0; // NV12 default
    bool m_bottomUpRgb = false;

    HANDLE m_thread = nullptr;
    HANDLE m_stopEvent = nullptr;
    volatile LONG m_streaming = 0;

    // Standby & SHM state
    HANDLE m_shmHandle = nullptr;
    const BYTE* m_shmView = nullptr;
    DWORD m_lastShmProbeMs = 0;
    std::vector<uint8_t> m_standbyBgra;
    int m_standbyW = 0;
    int m_standbyH = 0;
    std::vector<uint8_t> m_workBgra;
    std::vector<uint8_t> m_srcBgraScratch;

    void BuildStandbyFrame(int w, int h) {
        if (m_standbyW == w && m_standbyH == h && m_standbyBgra.size() == (size_t)w * h * 4) return;
        m_standbyW = w;
        m_standbyH = h;
        m_standbyBgra.assign((size_t)w * h * 4, 0);

        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = w;
        bmi.bmiHeader.biHeight = -h; // top-down DIB
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;

        void* bits = nullptr;
        HDC screenDc = GetDC(nullptr);
        HDC memDc = CreateCompatibleDC(screenDc);
        HBITMAP bmp = CreateDIBSection(screenDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
        if (memDc && bmp && bits) {
            HGDIOBJ oldBmp = SelectObject(memDc, bmp);

            HBRUSH bgBrush = CreateSolidBrush(RGB(14, 24, 19));
            RECT fullRect = { 0, 0, w, h };
            FillRect(memDc, &fullRect, bgBrush);
            DeleteObject(bgBrush);

            // Subtle border card
            int boxW = (std::min)(w - 40, (int)(w * 0.62));
            int boxH = (std::min)(h - 40, (int)(h * 0.34));
            RECT cardRect = { (w - boxW) / 2, (h - boxH) / 2, (w + boxW) / 2, (h + boxH) / 2 };
            HBRUSH cardBrush = CreateSolidBrush(RGB(22, 36, 29));
            HPEN cardPen = CreatePen(PS_SOLID, 2, RGB(16, 185, 129));
            HGDIOBJ oldBr = SelectObject(memDc, cardBrush);
            HGDIOBJ oldPn = SelectObject(memDc, cardPen);
            RoundRect(memDc, cardRect.left, cardRect.top, cardRect.right, cardRect.bottom, 22, 22);
            SelectObject(memDc, oldBr);
            SelectObject(memDc, oldPn);
            DeleteObject(cardBrush);
            DeleteObject(cardPen);

            SetBkMode(memDc, TRANSPARENT);
            HFONT titleFont = CreateFontW(-(std::max)(22, h / 20), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
                DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
            HFONT subFont = CreateFontW(-(std::max)(14, h / 34), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
                DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");

            HGDIOBJ oldFont = SelectObject(memDc, titleFont);
            SetTextColor(memDc, RGB(236, 253, 245));
            RECT r1 = { cardRect.left + 16, cardRect.top + boxH / 5, cardRect.right - 16, cardRect.top + (boxH * 3) / 5 };
            DrawTextW(memDc, L"DriverHub PhoneWebcam", -1, &r1, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

            SelectObject(memDc, subFont);
            SetTextColor(memDc, RGB(167, 243, 208));
            RECT r2 = { cardRect.left + 16, cardRect.top + (boxH / 2), cardRect.right - 16, cardRect.bottom - 14 };
            DrawTextW(memDc, L"Start Phone Webcam in Driver Hub to stream live camera", -1, &r2, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

            SelectObject(memDc, oldFont);
            DeleteObject(titleFont);
            DeleteObject(subFont);

            memcpy(m_standbyBgra.data(), bits, (size_t)w * h * 4);
            SelectObject(memDc, oldBmp);
        }
        if (bmp) DeleteObject(bmp);
        if (memDc) DeleteDC(memDc);
        if (screenDc) ReleaseDC(nullptr, screenDc);
    }

    void CloseShm() {
        if (m_shmView) {
            UnmapViewOfFile(m_shmView);
            m_shmView = nullptr;
        }
        if (m_shmHandle) {
            CloseHandle(m_shmHandle);
            m_shmHandle = nullptr;
        }
    }

    bool TryReadLiveFrame(int outW, int outH, std::vector<uint8_t>& outBgra) {
        DWORD nowTick = GetTickCount();
        if (!m_shmView && (nowTick - m_lastShmProbeMs) >= 350) {
            m_lastShmProbeMs = nowTick;
            m_shmHandle = OpenFileMappingW(FILE_MAP_READ, FALSE, DRIVERHUB_SHM_NAME);
            if (m_shmHandle) {
                m_shmView = (const BYTE*)MapViewOfFile(m_shmHandle, FILE_MAP_READ, 0, 0, 0);
                if (!m_shmView) {
                    CloseHandle(m_shmHandle);
                    m_shmHandle = nullptr;
                }
            }
        }
        if (!m_shmView) return false;

        const DriverHubWebcamShmHeader* hdr = (const DriverHubWebcamShmHeader*)m_shmView;
        if (hdr->magic != DRIVERHUB_SHM_MAGIC || hdr->version != DRIVERHUB_SHM_VERSION) return false;

        uint32_t srcW = 0, srcH = 0, active = 0, mirrorFlip = 0;
        uint64_t hb = 0;
        bool readOk = false;

        for (int attempt = 0; attempt < 3; ++attempt) {
            LONG seq1 = hdr->writeSeq;
            MemoryBarrier();
            if ((seq1 & 1) != 0) {
                Sleep(0);
                continue;
            }
            active = hdr->active;
            srcW = hdr->width;
            srcH = hdr->height;
            mirrorFlip = hdr->mirrorFlip;
            hb = hdr->lastHeartbeatMs;

            if (active != 1 || srcW < 2 || srcH < 2 || srcW > DRIVERHUB_SHM_MAX_W || srcH > DRIVERHUB_SHM_MAX_H) {
                return false;
            }
            if ((GetTickCount64() - hb) > 3500ULL) {
                return false;
            }

            size_t needBytes = (size_t)srcW * srcH * 4;
            if (m_srcBgraScratch.size() < needBytes) {
                m_srcBgraScratch.resize(needBytes);
            }
            memcpy(m_srcBgraScratch.data(), m_shmView + sizeof(DriverHubWebcamShmHeader), needBytes);
            MemoryBarrier();
            LONG seq2 = hdr->writeSeq;
            if (seq1 == seq2) {
                readOk = true;
                break;
            }
        }
        if (!readOk) return false;

        outBgra.resize((size_t)outW * outH * 4);
        const uint8_t* src = m_srcBgraScratch.data();

        // Exact aspect-fit scaling + dark matte letterbox if phone orientation differs
        double scaleX = (double)outW / (double)srcW;
        double scaleY = (double)outH / (double)srcH;
        double scale = (std::min)(scaleX, scaleY);
        int drawW = (std::max)(1, (int)(srcW * scale + 0.5));
        int drawH = (std::max)(1, (int)(srcH * scale + 0.5));
        int offX = (outW - drawW) / 2;
        int offY = (outH - drawH) / 2;

        if (drawW != outW || drawH != outH) {
            memset(outBgra.data(), 0, (size_t)outW * outH * 4);
        }

        if (drawW == (int)srcW && drawH == (int)srcH && !mirrorFlip && offX == 0 && offY == 0) {
            memcpy(outBgra.data(), src, (size_t)outW * outH * 4);
            return true;
        }

        for (int dy = 0; dy < drawH; ++dy) {
            int sy = (int)(((int64_t)dy * srcH) / drawH);
            if (sy >= (int)srcH) sy = (int)srcH - 1;
            const uint32_t* srcRow = (const uint32_t*)(src + (size_t)sy * srcW * 4);
            uint32_t* dstRow = (uint32_t*)(outBgra.data() + ((size_t)(dy + offY) * outW + offX) * 4);
            for (int dx = 0; dx < drawW; ++dx) {
                int sx = (int)(((int64_t)dx * srcW) / drawW);
                if (sx >= (int)srcW) sx = (int)srcW - 1;
                if (mirrorFlip) sx = (int)srcW - 1 - sx;
                dstRow[dx] = srcRow[sx];
            }
        }
        return true;
    }

    void ConvertBgraToSample(const uint8_t* bgra, int w, int h, int pixelKind, bool bottomUpRgb, uint8_t* dst, DWORD dstCap) {
        if (pixelKind == 2) { // RGB32
            size_t rowBytes = (size_t)w * 4;
            if (dstCap < rowBytes * h) return;
            if (!bottomUpRgb) {
                memcpy(dst, bgra, rowBytes * h);
            } else {
                for (int y = 0; y < h; ++y) {
                    memcpy(dst + (size_t)(h - 1 - y) * rowBytes, bgra + (size_t)y * rowBytes, rowBytes);
                }
            }
            return;
        }

        if (pixelKind == 1) { // YUY2
            if (dstCap < (DWORD)(w * h * 2)) return;
            for (int y = 0; y < h; ++y) {
                const uint8_t* sRow = bgra + (size_t)y * w * 4;
                uint8_t* dRow = dst + (size_t)y * w * 2;
                for (int x = 0; x < w; x += 2) {
                    int y0, u0, v0, y1, u1, v1;
                    BgrToYuv(sRow[0], sRow[1], sRow[2], y0, u0, v0);
                    BgrToYuv(sRow[4], sRow[5], sRow[6], y1, u1, v1);
                    dRow[0] = ClampU8(y0);
                    dRow[1] = ClampU8((u0 + u1) >> 1);
                    dRow[2] = ClampU8(y1);
                    dRow[3] = ClampU8((v0 + v1) >> 1);
                    sRow += 8;
                    dRow += 4;
                }
            }
            return;
        }

        // NV12: full Y plane followed by interleaved UV half-res plane
        DWORD need = (DWORD)((w * h * 3) / 2);
        if (dstCap < need) return;
        uint8_t* yPlane = dst;
        uint8_t* uvPlane = dst + (size_t)w * h;

        for (int y = 0; y < h; y += 2) {
            const uint8_t* r0 = bgra + (size_t)y * w * 4;
            const uint8_t* r1 = bgra + (size_t)(y + 1) * w * 4;
            uint8_t* yOut0 = yPlane + (size_t)y * w;
            uint8_t* yOut1 = yPlane + (size_t)(y + 1) * w;
            uint8_t* uvOut = uvPlane + (size_t)(y >> 1) * w;

            for (int x = 0; x < w; x += 2) {
                int py0, u00, v00, py1, u01, v01, py2, u10, v10, py3, u11, v11;
                BgrToYuv(r0[0], r0[1], r0[2], py0, u00, v00);
                BgrToYuv(r0[4], r0[5], r0[6], py1, u01, v01);
                BgrToYuv(r1[0], r1[1], r1[2], py2, u10, v10);
                BgrToYuv(r1[4], r1[5], r1[6], py3, u11, v11);

                yOut0[0] = ClampU8(py0);
                yOut0[1] = ClampU8(py1);
                yOut1[0] = ClampU8(py2);
                yOut1[1] = ClampU8(py3);

                uvOut[0] = ClampU8((u00 + u01 + u10 + u11 + 2) >> 2);
                uvOut[1] = ClampU8((v00 + v01 + v10 + v11 + 2) >> 2);

                r0 += 8;
                r1 += 8;
                yOut0 += 2;
                yOut1 += 2;
                uvOut += 2;
            }
        }
    }

    static DWORD WINAPI PushThreadProc(LPVOID param) {
        ((CVirtualCamPin*)param)->PushLoop();
        return 0;
    }

    void PushLoop() {
        timeBeginPeriod(1);
        LARGE_INTEGER freq{};
        QueryPerformanceFrequency(&freq);
        LARGE_INTEGER startQpc{};
        QueryPerformanceCounter(&startQpc);

        uint64_t frameIdx = 0;
        while (InterlockedCompareExchange(&m_streaming, 1, 1) == 1) {
            int w, h, fps, kind;
            bool bottomUp;
            IMemInputPin* inputPin = nullptr;
            IMemAllocator* alloc = nullptr;

            EnterCriticalSection(&m_lock);
            w = m_outW;
            h = m_outH;
            fps = m_outFps;
            kind = m_outKind;
            bottomUp = m_bottomUpRgb;
            inputPin = m_inputPin;
            alloc = m_allocator;
            if (inputPin) inputPin->AddRef();
            if (alloc) alloc->AddRef();
            LeaveCriticalSection(&m_lock);

            if (!inputPin || !alloc) {
                if (inputPin) inputPin->Release();
                if (alloc) alloc->Release();
                break;
            }

            const REFERENCE_TIME frameDur = 10000000LL / (fps > 0 ? fps : 30);
            double targetMs = (double)frameIdx * (1000.0 / (fps > 0 ? fps : 30));
            LARGE_INTEGER nowQpc{};
            QueryPerformanceCounter(&nowQpc);
            double elapsedMs = (double)(nowQpc.QuadPart - startQpc.QuadPart) * 1000.0 / (double)freq.QuadPart;
            double waitMs = targetMs - elapsedMs;
            if (waitMs > 1.0) {
                if (WaitForSingleObject(m_stopEvent, (DWORD)waitMs) == WAIT_OBJECT_0) {
                    inputPin->Release();
                    alloc->Release();
                    break;
                }
            } else if (WaitForSingleObject(m_stopEvent, 0) == WAIT_OBJECT_0) {
                inputPin->Release();
                alloc->Release();
                break;
            }

            IMediaSample* sample = nullptr;
            HRESULT hr = alloc->GetBuffer(&sample, nullptr, nullptr, 0);
            if (SUCCEEDED(hr) && sample) {
                BYTE* dstPtr = nullptr;
                if (SUCCEEDED(sample->GetPointer(&dstPtr)) && dstPtr) {
                    DWORD cap = (DWORD)sample->GetSize();
                    const uint8_t* srcBgra = nullptr;
                    if (TryReadLiveFrame(w, h, m_workBgra)) {
                        srcBgra = m_workBgra.data();
                    } else {
                        BuildStandbyFrame(w, h);
                        m_workBgra = m_standbyBgra;
                        // Subtle pulsing emerald beacon dot top-left so video pipeline detects live refresh
                        int bx = 22, by = 22;
                        uint8_t pulse = (uint8_t)(120 + (((frameIdx / 2) % 16) * 8));
                        for (int dy = -5; dy <= 5; ++dy) {
                            for (int dx = -5; dx <= 5; ++dx) {
                                if (dx * dx + dy * dy <= 25 && (by + dy) < h && (bx + dx) < w) {
                                    uint8_t* p = m_workBgra.data() + ((size_t)(by + dy) * w + (bx + dx)) * 4;
                                    p[0] = 110;
                                    p[1] = pulse;
                                    p[2] = 16;
                                    p[3] = 255;
                                }
                            }
                        }
                        srcBgra = m_workBgra.data();
                    }

                    ConvertBgraToSample(srcBgra, w, h, kind, bottomUp, dstPtr, cap);
                    sample->SetActualDataLength((long)CalcImageBytes(w, h, kind));
                    REFERENCE_TIME rtStart = (REFERENCE_TIME)frameIdx * frameDur;
                    REFERENCE_TIME rtEnd = rtStart + frameDur;
                    sample->SetTime(&rtStart, &rtEnd);
                    sample->SetSyncPoint(TRUE);
                    sample->SetDiscontinuity(frameIdx == 0 ? TRUE : FALSE);
                    hr = inputPin->Receive(sample);
                    if (FAILED(hr)) {
                        sample->Release();
                        inputPin->Release();
                        alloc->Release();
                        break;
                    }
                }
                sample->Release();
            }

            inputPin->Release();
            alloc->Release();
            frameIdx++;
        }

        CloseShm();
        timeEndPeriod(1);
    }

public:
    explicit CVirtualCamPin(CVirtualCamFilter* filter) : m_filter(filter) {
        DllAddRef();
        InitializeCriticalSection(&m_lock);
        m_stopEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        AM_MEDIA_TYPE* def = CreateVideoMediaType(kPresets[0]);
        if (def) {
            CopyMt(&m_mt, def);
            FreeMtMembers(*def);
            CoTaskMemFree(def);
            m_hasMt = true;
            bool dummyBottomUp = false;
            ExtractVideoFormat(&m_mt, m_outW, m_outH, m_outFps, m_outKind, dummyBottomUp);
        }
    }

    ~CVirtualCamPin() {
        StopStreaming();
        CloseShm();
        if (m_stopEvent) CloseHandle(m_stopEvent);
        FreeMtMembers(m_mt);
        if (m_allocator) m_allocator->Release();
        if (m_inputPin) m_inputPin->Release();
        if (m_connectedPin) m_connectedPin->Release();
        DeleteCriticalSection(&m_lock);
        DllRelease();
    }

    HRESULT StartStreaming() {
        EnterCriticalSection(&m_lock);
        if (m_streaming || !m_connectedPin || !m_allocator) {
            LeaveCriticalSection(&m_lock);
            return S_OK;
        }
        ResetEvent(m_stopEvent);
        m_allocator->Commit();
        InterlockedExchange(&m_streaming, 1);
        m_thread = CreateThread(nullptr, 0, PushThreadProc, this, 0, nullptr);
        LeaveCriticalSection(&m_lock);
        return m_thread ? S_OK : E_FAIL;
    }

    HRESULT StopStreaming() {
        HANDLE hThread = nullptr;
        IMemAllocator* alloc = nullptr;
        EnterCriticalSection(&m_lock);
        if (m_streaming) {
            InterlockedExchange(&m_streaming, 0);
            SetEvent(m_stopEvent);
            if (m_allocator) {
                alloc = m_allocator;
                alloc->AddRef();
            }
            hThread = m_thread;
            m_thread = nullptr;
        }
        LeaveCriticalSection(&m_lock);

        if (alloc) {
            alloc->Decommit();
            alloc->Release();
        }
        if (hThread) {
            WaitForSingleObject(hThread, 4000);
            CloseHandle(hThread);
        }
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IPin) *ppv = static_cast<IPin*>(this);
        else if (riid == IID_IAMStreamConfig) *ppv = static_cast<IAMStreamConfig*>(this);
        else if (riid == IID_IKsPropertySet) *ppv = static_cast<IKsPropertySet*>(this);
        else { *ppv = nullptr; return E_NOINTERFACE; }
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }

    // IPin
    HRESULT STDMETHODCALLTYPE Connect(IPin* pReceivePin, const AM_MEDIA_TYPE* pmt) override {
        if (!pReceivePin) return E_POINTER;
        EnterCriticalSection(&m_lock);
        if (m_connectedPin) {
            LeaveCriticalSection(&m_lock);
            return VFW_E_ALREADY_CONNECTED;
        }

        AM_MEDIA_TYPE chosenMt{};
        bool matched = false;
        if (pmt) {
            int w, h, fps, kind;
            bool bu;
            if (ExtractVideoFormat(pmt, w, h, fps, kind, bu) && SUCCEEDED(CopyMt(&chosenMt, pmt))) {
                matched = true;
            }
        }
        if (!matched && m_hasMt) {
            if (SUCCEEDED(CopyMt(&chosenMt, &m_mt))) matched = true;
        }
        if (!matched) {
            LeaveCriticalSection(&m_lock);
            return VFW_E_TYPE_NOT_ACCEPTED;
        }

        HRESULT hr = pReceivePin->ReceiveConnection(this, &chosenMt);
        if (FAILED(hr) && !pmt) {
            for (int i = 0; i < kPresetCount; ++i) {
                FreeMtMembers(chosenMt);
                AM_MEDIA_TYPE* tryMt = CreateVideoMediaType(kPresets[i]);
                if (!tryMt) continue;
                hr = pReceivePin->ReceiveConnection(this, tryMt);
                if (SUCCEEDED(hr)) {
                    CopyMt(&chosenMt, tryMt);
                    FreeMtMembers(*tryMt);
                    CoTaskMemFree(tryMt);
                    break;
                }
                FreeMtMembers(*tryMt);
                CoTaskMemFree(tryMt);
            }
        }
        if (FAILED(hr)) {
            FreeMtMembers(chosenMt);
            LeaveCriticalSection(&m_lock);
            return hr;
        }

        IMemInputPin* inputPin = nullptr;
        hr = pReceivePin->QueryInterface(IID_IMemInputPin, (void**)&inputPin);
        if (FAILED(hr) || !inputPin) {
            pReceivePin->Disconnect();
            FreeMtMembers(chosenMt);
            LeaveCriticalSection(&m_lock);
            return E_NOINTERFACE;
        }

        IMemAllocator* alloc = nullptr;
        hr = inputPin->GetAllocator(&alloc);
        if (FAILED(hr) || !alloc) {
            hr = CoCreateInstance(CLSID_MemoryAllocator, nullptr, CLSCTX_INPROC_SERVER, IID_IMemAllocator, (void**)&alloc);
        }
        if (FAILED(hr) || !alloc) {
            inputPin->Release();
            pReceivePin->Disconnect();
            FreeMtMembers(chosenMt);
            LeaveCriticalSection(&m_lock);
            return E_OUTOFMEMORY;
        }

        int w, h, fps, kind;
        bool bu;
        ExtractVideoFormat(&chosenMt, w, h, fps, kind, bu);
        ALLOCATOR_PROPERTIES req{}, actual{};
        req.cBuffers = 3;
        req.cbBuffer = (long)CalcImageBytes(w, h, kind);
        req.cbAlign = 1;
        req.cbPrefix = 0;
        alloc->SetProperties(&req, &actual);
        inputPin->NotifyAllocator(alloc, FALSE);

        m_connectedPin = pReceivePin;
        m_connectedPin->AddRef();
        m_inputPin = inputPin;
        m_allocator = alloc;
        FreeMtMembers(m_mt);
        CopyMt(&m_mt, &chosenMt);
        m_hasMt = true;
        m_outW = w;
        m_outH = h;
        m_outFps = fps;
        m_outKind = kind;
        m_bottomUpRgb = bu;
        FreeMtMembers(chosenMt);

        LeaveCriticalSection(&m_lock);
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE ReceiveConnection(IPin*, const AM_MEDIA_TYPE*) override { return E_UNEXPECTED; }
    HRESULT STDMETHODCALLTYPE Disconnect() override {
        StopStreaming();
        EnterCriticalSection(&m_lock);
        if (m_allocator) { m_allocator->Release(); m_allocator = nullptr; }
        if (m_inputPin) { m_inputPin->Release(); m_inputPin = nullptr; }
        if (m_connectedPin) { m_connectedPin->Release(); m_connectedPin = nullptr; }
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE ConnectedTo(IPin** pPin) override {
        if (!pPin) return E_POINTER;
        EnterCriticalSection(&m_lock);
        *pPin = m_connectedPin;
        if (m_connectedPin) m_connectedPin->AddRef();
        LeaveCriticalSection(&m_lock);
        return m_connectedPin ? S_OK : VFW_E_NOT_CONNECTED;
    }
    HRESULT STDMETHODCALLTYPE ConnectionMediaType(AM_MEDIA_TYPE* pmt) override {
        if (!pmt) return E_POINTER;
        EnterCriticalSection(&m_lock);
        HRESULT hr = (m_connectedPin && m_hasMt) ? CopyMt(pmt, &m_mt) : VFW_E_NOT_CONNECTED;
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE QueryPinInfo(PIN_INFO* pInfo) override;
    HRESULT STDMETHODCALLTYPE QueryDirection(PIN_DIRECTION* pPinDir) override {
        if (!pPinDir) return E_POINTER;
        *pPinDir = PINDIR_OUTPUT;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE QueryId(LPWSTR* Id) override {
        if (!Id) return E_POINTER;
        *Id = (LPWSTR)CoTaskMemAlloc((wcslen(kPinName) + 1) * sizeof(wchar_t));
        if (!*Id) return E_OUTOFMEMORY;
        wcscpy_s(*Id, wcslen(kPinName) + 1, kPinName);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE QueryAccept(const AM_MEDIA_TYPE* pmt) override {
        int w, h, fps, kind;
        bool bu;
        return ExtractVideoFormat(pmt, w, h, fps, kind, bu) ? S_OK : S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE EnumMediaTypes(IEnumMediaTypes** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new CEnumMediaTypes(0);
        return *ppEnum ? S_OK : E_OUTOFMEMORY;
    }
    HRESULT STDMETHODCALLTYPE QueryInternalConnections(IPin**, ULONG*) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE EndOfStream() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE BeginFlush() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE EndFlush() override { return S_OK; }
    HRESULT STDMETHODCALLTYPE NewSegment(REFERENCE_TIME, REFERENCE_TIME, double) override { return S_OK; }

    // IAMStreamConfig
    HRESULT STDMETHODCALLTYPE SetFormat(AM_MEDIA_TYPE* pmt) override {
        if (!pmt) return E_POINTER;
        int w, h, fps, kind;
        bool bu;
        if (!ExtractVideoFormat(pmt, w, h, fps, kind, bu)) return VFW_E_INVALIDMEDIATYPE;
        EnterCriticalSection(&m_lock);
        if (m_connectedPin) {
            LeaveCriticalSection(&m_lock);
            return VFW_E_ALREADY_CONNECTED;
        }
        FreeMtMembers(m_mt);
        CopyMt(&m_mt, pmt);
        m_hasMt = true;
        m_outW = w;
        m_outH = h;
        m_outFps = fps;
        m_outKind = kind;
        m_bottomUpRgb = bu;
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetFormat(AM_MEDIA_TYPE** ppmt) override {
        if (!ppmt) return E_POINTER;
        EnterCriticalSection(&m_lock);
        AM_MEDIA_TYPE* out = (AM_MEDIA_TYPE*)CoTaskMemAlloc(sizeof(AM_MEDIA_TYPE));
        if (!out) {
            LeaveCriticalSection(&m_lock);
            return E_OUTOFMEMORY;
        }
        HRESULT hr = CopyMt(out, &m_mt);
        LeaveCriticalSection(&m_lock);
        if (FAILED(hr)) { CoTaskMemFree(out); return hr; }
        *ppmt = out;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetNumberOfCapabilities(int* piCount, int* piSize) override {
        if (!piCount || !piSize) return E_POINTER;
        *piCount = kPresetCount;
        *piSize = sizeof(VIDEO_STREAM_CONFIG_CAPS);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetStreamCaps(int iIndex, AM_MEDIA_TYPE** ppmt, BYTE* pSCC) override {
        if (!ppmt || !pSCC) return E_POINTER;
        if (iIndex < 0 || iIndex >= kPresetCount) return S_FALSE;
        const FormatPreset& pr = kPresets[iIndex];
        *ppmt = CreateVideoMediaType(pr);
        if (!*ppmt) return E_OUTOFMEMORY;
        VIDEO_STREAM_CONFIG_CAPS* scc = (VIDEO_STREAM_CONFIG_CAPS*)pSCC;
        ZeroMemory(scc, sizeof(VIDEO_STREAM_CONFIG_CAPS));
        scc->guid = FORMAT_VideoInfo;
        scc->VideoStandard = AnalogVideo_None;
        scc->InputSize = { pr.width, pr.height };
        scc->MinCroppingSize = { pr.width, pr.height };
        scc->MaxCroppingSize = { pr.width, pr.height };
        scc->CropGranularityX = 1;
        scc->CropGranularityY = 1;
        scc->CropAlignX = 1;
        scc->CropAlignY = 1;
        scc->MinOutputSize = { pr.width, pr.height };
        scc->MaxOutputSize = { pr.width, pr.height };
        scc->OutputGranularityX = 1;
        scc->OutputGranularityY = 1;
        scc->StretchTapsX = 0;
        scc->StretchTapsY = 0;
        scc->ShrinkTapsX = 0;
        scc->ShrinkTapsY = 0;
        scc->MinFrameInterval = 10000000LL / pr.fps;
        scc->MaxFrameInterval = 10000000LL / pr.fps;
        scc->MinBitsPerSecond = 0;
        scc->MaxBitsPerSecond = 0;
        return S_OK;
    }

    // IKsPropertySet
    HRESULT STDMETHODCALLTYPE Set(REFGUID, DWORD, LPVOID, DWORD, LPVOID, DWORD) override { return E_NOTIMPL; }
    HRESULT STDMETHODCALLTYPE Get(REFGUID guidPropSet, DWORD dwPropID, LPVOID, DWORD, LPVOID pPropData, DWORD cbPropData, DWORD* pcbReturned) override {
        if (guidPropSet != AMPROPSETID_Pin) return E_PROP_SET_UNSUPPORTED;
        if (dwPropID != AMPROPERTY_PIN_CATEGORY) return E_PROP_ID_UNSUPPORTED;
        if (pcbReturned) *pcbReturned = sizeof(GUID);
        if (!pPropData) return S_OK;
        if (cbPropData < sizeof(GUID)) return E_UNEXPECTED;
        *(GUID*)pPropData = PIN_CATEGORY_CAPTURE;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE QuerySupported(REFGUID guidPropSet, DWORD dwPropID, DWORD* pTypeSupport) override {
        if (guidPropSet != AMPROPSETID_Pin) return E_PROP_SET_UNSUPPORTED;
        if (dwPropID != AMPROPERTY_PIN_CATEGORY) return E_PROP_ID_UNSUPPORTED;
        if (pTypeSupport) *pTypeSupport = KSPROPERTY_SUPPORT_GET;
        return S_OK;
    }
};

class CEnumPins final : public IEnumPins {
    LONG m_ref = 1;
    IPin* m_pin = nullptr;
    int m_index = 0;
public:
    explicit CEnumPins(IPin* pin, int idx = 0) : m_pin(pin), m_index(idx) {
        DllAddRef();
        if (m_pin) m_pin->AddRef();
    }
    ~CEnumPins() {
        if (m_pin) m_pin->Release();
        DllRelease();
    }
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IEnumPins) { *ppv = static_cast<IEnumPins*>(this); AddRef(); return S_OK; }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }
    HRESULT STDMETHODCALLTYPE Next(ULONG cPins, IPin** ppPins, ULONG* pcFetched) override {
        if (!ppPins) return E_POINTER;
        ULONG fetched = 0;
        if (m_index == 0 && cPins >= 1 && m_pin) {
            m_pin->AddRef();
            ppPins[fetched++] = m_pin;
            m_index = 1;
        }
        if (pcFetched) *pcFetched = fetched;
        return (fetched == cPins) ? S_OK : S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE Skip(ULONG cPins) override {
        if (cPins > 0) m_index = 1;
        return (m_index == 0) ? S_OK : S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE Reset() override { m_index = 0; return S_OK; }
    HRESULT STDMETHODCALLTYPE Clone(IEnumPins** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new CEnumPins(m_pin, m_index);
        return *ppEnum ? S_OK : E_OUTOFMEMORY;
    }
};

class CVirtualCamFilter final : public IBaseFilter, public IAMFilterMiscFlags {
    LONG m_ref = 1;
    FILTER_STATE m_state = State_Stopped;
    IFilterGraph* m_graph = nullptr;
    IReferenceClock* m_clock = nullptr;
    CVirtualCamPin* m_pin = nullptr;
    wchar_t m_name[128]{};
public:
    CVirtualCamFilter() {
        DllAddRef();
        wcscpy_s(m_name, kFilterName);
        m_pin = new CVirtualCamPin(this);
    }
    ~CVirtualCamFilter() {
        if (m_pin) m_pin->Release();
        if (m_clock) m_clock->Release();
        DllRelease();
    }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IPersist || riid == IID_IMediaFilter || riid == IID_IBaseFilter) {
            *ppv = static_cast<IBaseFilter*>(this);
        } else if (riid == IID_IAMFilterMiscFlags) {
            *ppv = static_cast<IAMFilterMiscFlags*>(this);
        } else {
            *ppv = nullptr;
            return E_NOINTERFACE;
        }
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }

    HRESULT STDMETHODCALLTYPE GetClassID(CLSID* pClsID) override {
        if (!pClsID) return E_POINTER;
        *pClsID = CLSID_DriverHubVirtualCam;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Stop() override {
        m_state = State_Stopped;
        if (m_pin) m_pin->StopStreaming();
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Pause() override {
        m_state = State_Paused;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Run(REFERENCE_TIME) override {
        m_state = State_Running;
        return m_pin ? m_pin->StartStreaming() : S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetState(DWORD, FILTER_STATE* State) override {
        if (!State) return E_POINTER;
        *State = m_state;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE SetSyncSource(IReferenceClock* pClock) override {
        if (m_clock) m_clock->Release();
        m_clock = pClock;
        if (m_clock) m_clock->AddRef();
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetSyncSource(IReferenceClock** pClock) override {
        if (!pClock) return E_POINTER;
        *pClock = m_clock;
        if (m_clock) m_clock->AddRef();
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE EnumPins(IEnumPins** ppEnum) override {
        if (!ppEnum) return E_POINTER;
        *ppEnum = new CEnumPins(m_pin, 0);
        return *ppEnum ? S_OK : E_OUTOFMEMORY;
    }
    HRESULT STDMETHODCALLTYPE FindPin(LPCWSTR Id, IPin** ppPin) override {
        if (!ppPin || !Id) return E_POINTER;
        if (wcscmp(Id, kPinName) == 0 && m_pin) {
            m_pin->AddRef();
            *ppPin = m_pin;
            return S_OK;
        }
        *ppPin = nullptr;
        return VFW_E_NOT_FOUND;
    }
    HRESULT STDMETHODCALLTYPE QueryFilterInfo(FILTER_INFO* pInfo) override {
        if (!pInfo) return E_POINTER;
        wcscpy_s(pInfo->achName, m_name);
        pInfo->pGraph = m_graph;
        if (m_graph) m_graph->AddRef();
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE JoinFilterGraph(IFilterGraph* pGraph, LPCWSTR pName) override {
        m_graph = pGraph;
        if (pName) wcscpy_s(m_name, pName);
        else wcscpy_s(m_name, kFilterName);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE QueryVendorInfo(LPWSTR* pVendorInfo) override {
        if (!pVendorInfo) return E_POINTER;
        const wchar_t* v = L"Driver Hub";
        *pVendorInfo = (LPWSTR)CoTaskMemAlloc((wcslen(v) + 1) * sizeof(wchar_t));
        if (!*pVendorInfo) return E_OUTOFMEMORY;
        wcscpy_s(*pVendorInfo, wcslen(v) + 1, v);
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE GetMiscFlags() override { return AM_FILTER_MISC_FLAGS_IS_SOURCE; }
};

HRESULT STDMETHODCALLTYPE CVirtualCamPin::QueryPinInfo(PIN_INFO* pInfo) {
    if (!pInfo) return E_POINTER;
    pInfo->pFilter = static_cast<IBaseFilter*>(m_filter);
    if (m_filter) m_filter->AddRef();
    pInfo->dir = PINDIR_OUTPUT;
    wcscpy_s(pInfo->achName, kPinName);
    return S_OK;
}

class CClassFactory final : public IClassFactory {
    LONG m_ref = 1;
public:
    CClassFactory() { DllAddRef(); }
    ~CClassFactory() { DllRelease(); }
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IClassFactory) { *ppv = static_cast<IClassFactory*>(this); AddRef(); return S_OK; }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }
    HRESULT STDMETHODCALLTYPE CreateInstance(IUnknown* pUnkOuter, REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (pUnkOuter) return CLASS_E_NOAGGREGATION;
        CVirtualCamFilter* f = new CVirtualCamFilter();
        if (!f) return E_OUTOFMEMORY;
        HRESULT hr = f->QueryInterface(riid, ppv);
        f->Release();
        return hr;
    }
    HRESULT STDMETHODCALLTYPE LockServer(BOOL fLock) override {
        if (fLock) DllAddRef();
        else DllRelease();
        return S_OK;
    }
};

static HRESULT WriteRegStr(HKEY root, const wchar_t* subKey, const wchar_t* valName, const wchar_t* data) {
    HKEY hKey = nullptr;
    LONG r = RegCreateKeyExW(root, subKey, 0, nullptr, REG_OPTION_NON_VOLATILE, KEY_WRITE, nullptr, &hKey, nullptr);
    if (r != ERROR_SUCCESS) return HRESULT_FROM_WIN32(r);
    r = RegSetValueExW(hKey, valName, 0, REG_SZ, (const BYTE*)data, (DWORD)((wcslen(data) + 1) * sizeof(wchar_t)));
    RegCloseKey(hKey);
    return (r == ERROR_SUCCESS) ? S_OK : HRESULT_FROM_WIN32(r);
}

static HRESULT RegisterInHive(HKEY root) {
    wchar_t dllPath[MAX_PATH]{};
    if (!GetModuleFileNameW(g_hModule, dllPath, MAX_PATH)) return E_FAIL;

    wchar_t baseClsidKey[256]{};
    swprintf_s(baseClsidKey, L"Software\\Classes\\CLSID\\%s", kClsidStr);
    HRESULT hr = WriteRegStr(root, baseClsidKey, nullptr, kFilterName);
    if (FAILED(hr)) return hr;

    wchar_t inprocKey[256]{};
    swprintf_s(inprocKey, L"Software\\Classes\\CLSID\\%s\\InprocServer32", kClsidStr);
    hr = WriteRegStr(root, inprocKey, nullptr, dllPath);
    if (FAILED(hr)) return hr;
    hr = WriteRegStr(root, inprocKey, L"ThreadingModel", L"Both");
    if (FAILED(hr)) return hr;

    wchar_t instKey[256]{};
    swprintf_s(instKey, L"Software\\Classes\\CLSID\\%s\\Instance\\%s", kCategoryStr, kClsidStr);
    HKEY hInst = nullptr;
    LONG r = RegCreateKeyExW(root, instKey, 0, nullptr, REG_OPTION_NON_VOLATILE, KEY_WRITE, nullptr, &hInst, nullptr);
    if (r != ERROR_SUCCESS) return HRESULT_FROM_WIN32(r);
    RegSetValueExW(hInst, L"FriendlyName", 0, REG_SZ, (const BYTE*)kFilterName, (DWORD)((wcslen(kFilterName) + 1) * sizeof(wchar_t)));
    RegSetValueExW(hInst, L"CLSID", 0, REG_SZ, (const BYTE*)kClsidStr, (DWORD)((wcslen(kClsidStr) + 1) * sizeof(wchar_t)));
    RegSetValueExW(hInst, L"FilterData", 0, REG_BINARY, kFilterDataBlob, sizeof(kFilterDataBlob));
    RegCloseKey(hInst);
    return S_OK;
}

static HRESULT UnregisterInHive(HKEY root) {
    wchar_t clsidTree[256]{};
    swprintf_s(clsidTree, L"Software\\Classes\\CLSID\\%s", kClsidStr);
    RegDeleteTreeW(root, clsidTree);

    wchar_t instKey[256]{};
    swprintf_s(instKey, L"Software\\Classes\\CLSID\\%s\\Instance\\%s", kCategoryStr, kClsidStr);
    RegDeleteTreeW(root, instKey);
    return S_OK;
}

extern "C" {

BOOL WINAPI DllMain(HINSTANCE hinstDLL, DWORD fdwReason, LPVOID) {
    if (fdwReason == DLL_PROCESS_ATTACH) {
        g_hModule = hinstDLL;
        DisableThreadLibraryCalls(hinstDLL);
    }
    return TRUE;
}

HRESULT STDAPICALLTYPE DllCanUnloadNow() {
    return (g_dllLocks == 0) ? S_OK : S_FALSE;
}

HRESULT STDAPICALLTYPE DllGetClassObject(REFCLSID rclsid, REFIID riid, LPVOID* ppv) {
    if (!ppv) return E_POINTER;
    if (rclsid != CLSID_DriverHubVirtualCam) return CLASS_E_CLASSNOTAVAILABLE;
    CClassFactory* cf = new CClassFactory();
    if (!cf) return E_OUTOFMEMORY;
    HRESULT hr = cf->QueryInterface(riid, ppv);
    cf->Release();
    return hr;
}

HRESULT STDAPICALLTYPE DllRegisterServer() {
    // Prefer HKLM (required for sandboxed apps); remove any stale HKCU duplicate if HKLM succeeds
    HRESULT hr = RegisterInHive(HKEY_LOCAL_MACHINE);
    if (SUCCEEDED(hr)) {
        UnregisterInHive(HKEY_CURRENT_USER);
        return hr;
    }
    return RegisterInHive(HKEY_CURRENT_USER);
}

HRESULT STDAPICALLTYPE DllUnregisterServer() {
    UnregisterInHive(HKEY_LOCAL_MACHINE);
    UnregisterInHive(HKEY_CURRENT_USER);
    return S_OK;
}

HRESULT STDAPICALLTYPE DllInstall(BOOL bInstall, LPCWSTR pszCmdLine) {
    bool userOnly = (pszCmdLine && (_wcsicmp(pszCmdLine, L"user") == 0));
    if (bInstall) {
        return userOnly ? RegisterInHive(HKEY_CURRENT_USER) : DllRegisterServer();
    }
    return userOnly ? UnregisterInHive(HKEY_CURRENT_USER) : DllUnregisterServer();
}

} // extern "C"
