#pragma once
#include <windows.h>
#include <stdint.h>
#include <string.h>
#include <vector>
#include <algorithm>
#include "DriverHubShm.h"

static inline uint8_t DhClampU8(int v) {
    return (uint8_t)(v < 0 ? 0 : (v > 255 ? 255 : v));
}

// BT.601 studio swing (Y: 16..235, UV: 16..240)
static inline void DhBgrToYuv(uint8_t b, uint8_t g, uint8_t r, int& y, int& u, int& v) {
    y = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
    u = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
    v = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
}

class DhSharedFrameReader {
    HANDLE m_shmHandle = nullptr;
    const BYTE* m_shmView = nullptr;
    DWORD m_lastProbeMs = 0;
    std::vector<uint8_t> m_standbyBgra;
    int m_standbyW = 0;
    int m_standbyH = 0;
    std::vector<uint8_t> m_srcScratch;

    void BuildStandby(int w, int h) {
        if (m_standbyW == w && m_standbyH == h && m_standbyBgra.size() == (size_t)w * h * 4) return;
        m_standbyW = w;
        m_standbyH = h;
        m_standbyBgra.assign((size_t)w * h * 4, 0);

        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = w;
        bmi.bmiHeader.biHeight = -h;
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

public:
    ~DhSharedFrameReader() {
        Close();
    }

    void Close() {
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
        if (!m_shmView && (nowTick - m_lastProbeMs) >= 300) {
            m_lastProbeMs = nowTick;
            m_shmHandle = OpenFileMappingW(FILE_MAP_READ, FALSE, DRIVERHUB_SHM_NAME_GLOBAL);
            if (!m_shmHandle) {
                m_shmHandle = OpenFileMappingW(FILE_MAP_READ, FALSE, DRIVERHUB_SHM_NAME_LOCAL);
            }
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
            if (m_srcScratch.size() < needBytes) {
                m_srcScratch.resize(needBytes);
            }
            memcpy(m_srcScratch.data(), m_shmView + sizeof(DriverHubWebcamShmHeader), needBytes);
            MemoryBarrier();
            LONG seq2 = hdr->writeSeq;
            if (seq1 == seq2) {
                readOk = true;
                break;
            }
        }
        if (!readOk) return false;

        outBgra.resize((size_t)outW * outH * 4);
        const uint8_t* src = m_srcScratch.data();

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

    void FillFrameBgra(int w, int h, uint64_t frameIdx, std::vector<uint8_t>& outBgra) {
        if (TryReadLiveFrame(w, h, outBgra)) {
            return;
        }
        BuildStandby(w, h);
        outBgra = m_standbyBgra;
        int bx = 22, by = 22;
        uint8_t pulse = (uint8_t)(120 + (((frameIdx / 2) % 16) * 8));
        for (int dy = -5; dy <= 5; ++dy) {
            for (int dx = -5; dx <= 5; ++dx) {
                if (dx * dx + dy * dy <= 25 && (by + dy) < h && (bx + dx) < w) {
                    uint8_t* p = outBgra.data() + ((size_t)(by + dy) * w + (bx + dx)) * 4;
                    p[0] = 110;
                    p[1] = pulse;
                    p[2] = 16;
                    p[3] = 255;
                }
            }
        }
    }
};

// Convert Top-Down BGRA into pixelKind (0=NV12, 1=YUY2, 2=RGB32)
static inline void DhConvertBgraToTarget(
    const uint8_t* bgra,
    int w,
    int h,
    int pixelKind,
    bool bottomUpRgb,
    uint8_t* dst,
    DWORD dstCap
) {
    if (pixelKind == 2) {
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

    if (pixelKind == 1) {
        if (dstCap < (DWORD)(w * h * 2)) return;
        for (int y = 0; y < h; ++y) {
            const uint8_t* sRow = bgra + (size_t)y * w * 4;
            uint8_t* dRow = dst + (size_t)y * w * 2;
            for (int x = 0; x < w; x += 2) {
                int y0, u0, v0, y1, u1, v1;
                DhBgrToYuv(sRow[0], sRow[1], sRow[2], y0, u0, v0);
                DhBgrToYuv(sRow[4], sRow[5], sRow[6], y1, u1, v1);
                dRow[0] = DhClampU8(y0);
                dRow[1] = DhClampU8((u0 + u1) >> 1);
                dRow[2] = DhClampU8(y1);
                dRow[3] = DhClampU8((v0 + v1) >> 1);
                sRow += 8;
                dRow += 4;
            }
        }
        return;
    }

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
            DhBgrToYuv(r0[0], r0[1], r0[2], py0, u00, v00);
            DhBgrToYuv(r0[4], r0[5], r0[6], py1, u01, v01);
            DhBgrToYuv(r1[0], r1[1], r1[2], py2, u10, v10);
            DhBgrToYuv(r1[4], r1[5], r1[6], py3, u11, v11);

            yOut0[0] = DhClampU8(py0);
            yOut0[1] = DhClampU8(py1);
            yOut1[0] = DhClampU8(py2);
            yOut1[1] = DhClampU8(py3);

            uvOut[0] = DhClampU8((u00 + u01 + u10 + u11 + 2) >> 2);
            uvOut[1] = DhClampU8((v00 + v01 + v10 + v11 + 2) >> 2);

            r0 += 8;
            r1 += 8;
            yOut0 += 2;
            yOut1 += 2;
            uvOut += 2;
        }
    }
}
