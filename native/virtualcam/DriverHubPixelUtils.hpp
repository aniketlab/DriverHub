#pragma once
#include <windows.h>
#include <objidl.h>
#include <gdiplus.h>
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
    float m_pillDotX = 0.0f;
    float m_pillDotY = 0.0f;
    float m_pillDotR = 0.0f;
    std::vector<uint8_t> m_srcScratch;
    std::vector<uint8_t> m_lastLiveBgra;
    int m_lastLiveW = 0;
    int m_lastLiveH = 0;
    bool m_hasLastLive = false;

    enum class LiveReadResult {
        Ready,
        Contended,
        Standby
    };

    static void AddRoundRectPath(Gdiplus::GraphicsPath& path, float x, float y, float w, float h, float r) {
        float d = r * 2.0f;
        if (d > w) d = w;
        if (d > h) d = h;
        path.AddArc(x, y, d, d, 180.0f, 90.0f);
        path.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
        path.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
        path.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
        path.CloseFigure();
    }

    void BuildStandby(int w, int h) {
        if (m_standbyW == w && m_standbyH == h && m_standbyBgra.size() == (size_t)w * h * 4) return;
        m_standbyW = w;
        m_standbyH = h;
        m_standbyBgra.assign((size_t)w * h * 4, 0);

        Gdiplus::GdiplusStartupInput gdipInput;
        ULONG_PTR gdipToken = 0;
        if (Gdiplus::GdiplusStartup(&gdipToken, &gdipInput, nullptr) != Gdiplus::Ok) {
            return;
        }

        {
            Gdiplus::Bitmap canvas(w, h, w * 4, PixelFormat32bppARGB, m_standbyBgra.data());
            Gdiplus::Graphics g(&canvas);
            g.SetSmoothingMode(Gdiplus::SmoothingModeHighQuality);
            g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);
            g.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);

            float fw = (float)w;
            float fh = (float)h;
            float s = (std::min)(fw / 1280.0f, fh / 720.0f);
            if (s < 0.45f) s = 0.45f;
            float cx = fw * 0.5f;
            float cy = fh * 0.5f;

            // Studio emerald-obsidian background
            Gdiplus::LinearGradientBrush bgBrush(
                Gdiplus::PointF(0.0f, 0.0f),
                Gdiplus::PointF(0.0f, fh),
                Gdiplus::Color(255, 6, 11, 9),
                Gdiplus::Color(255, 5, 9, 8)
            );
            Gdiplus::Color bgColors[3] = {
                Gdiplus::Color(255, 6, 11, 9),
                Gdiplus::Color(255, 12, 24, 19),
                Gdiplus::Color(255, 6, 10, 9)
            };
            float bgPos[3] = { 0.0f, 0.48f, 1.0f };
            bgBrush.SetInterpolationColors(bgColors, bgPos, 3);
            g.FillRectangle(&bgBrush, 0.0f, 0.0f, fw, fh);

            // Soft centered radial aura
            {
                Gdiplus::GraphicsPath auraPath;
                float arw = 920.0f * s, arh = 540.0f * s;
                auraPath.AddEllipse(cx - arw * 0.5f, cy - arh * 0.5f, arw, arh);
                Gdiplus::PathGradientBrush auraBrush(&auraPath);
                auraBrush.SetCenterColor(Gdiplus::Color(46, 16, 185, 129));
                Gdiplus::Color surr(0, 8, 16, 13);
                int cnt = 1;
                auraBrush.SetSurroundColors(&surr, &cnt);
                g.FillPath(&auraBrush, &auraPath);
            }

            // Frosted glass center card
            float cardW = (std::min)(fw - 48.0f * s, 680.0f * s);
            float cardH = (std::min)(fh - 48.0f * s, 360.0f * s);
            float cardX = cx - cardW * 0.5f;
            float cardY = cy - cardH * 0.5f;
            float cardR = 26.0f * s;

            Gdiplus::GraphicsPath shadowPath;
            AddRoundRectPath(shadowPath, cardX + 2.0f * s, cardY + 14.0f * s, cardW, cardH, cardR);
            Gdiplus::SolidBrush shadowBrush(Gdiplus::Color(95, 0, 0, 0));
            g.FillPath(&shadowBrush, &shadowPath);

            Gdiplus::GraphicsPath cardPath;
            AddRoundRectPath(cardPath, cardX, cardY, cardW, cardH, cardR);
            Gdiplus::LinearGradientBrush cardFill(
                Gdiplus::PointF(cardX, cardY),
                Gdiplus::PointF(cardX, cardY + cardH),
                Gdiplus::Color(246, 14, 27, 22),
                Gdiplus::Color(250, 9, 17, 14)
            );
            g.FillPath(&cardFill, &cardPath);

            Gdiplus::LinearGradientBrush borderGrad(
                Gdiplus::PointF(cardX, cardY),
                Gdiplus::PointF(cardX + cardW, cardY + cardH),
                Gdiplus::Color(115, 110, 231, 183),
                Gdiplus::Color(48, 16, 185, 129)
            );
            Gdiplus::Pen borderPen(&borderGrad, 1.5f * s);
            g.DrawPath(&borderPen, &cardPath);

            // DriverHub Squircle App Icon (matches driverhub_app_icon_squircle.svg)
            float iconSize = 84.0f * s;
            float iconX = cx - iconSize * 0.5f;
            float iconY = cardY + 38.0f * s;
            float iconR = 22.0f * s;

            Gdiplus::GraphicsPath iconGlow;
            AddRoundRectPath(iconGlow, iconX - 4.0f * s, iconY + 4.0f * s, iconSize + 8.0f * s, iconSize + 8.0f * s, iconR + 4.0f * s);
            Gdiplus::SolidBrush iconGlowBrush(Gdiplus::Color(50, 16, 185, 129));
            g.FillPath(&iconGlowBrush, &iconGlow);

            Gdiplus::GraphicsPath sqPath;
            AddRoundRectPath(sqPath, iconX, iconY, iconSize, iconSize, iconR);
            Gdiplus::LinearGradientBrush sqFill(
                Gdiplus::PointF(iconX, iconY),
                Gdiplus::PointF(iconX + iconSize, iconY + iconSize),
                Gdiplus::Color(255, 74, 222, 128),
                Gdiplus::Color(255, 5, 150, 105)
            );
            g.FillPath(&sqFill, &sqPath);

            Gdiplus::LinearGradientBrush sqSheen(
                Gdiplus::PointF(iconX, iconY),
                Gdiplus::PointF(iconX + iconSize, iconY + iconSize),
                Gdiplus::Color(68, 255, 255, 255),
                Gdiplus::Color(0, 255, 255, 255)
            );
            g.FillPath(&sqSheen, &sqPath);

            Gdiplus::Pen sqRim(Gdiplus::Color(175, 236, 252, 203), 1.4f * s);
            g.DrawPath(&sqRim, &sqPath);

            // Monitor + Smartphone glyph inside Squircle (exact SVG coordinates mapped to gs)
            float gCx = cx;
            float gCy = iconY + iconSize * 0.5f;
            float gs = iconSize / 310.0f;

            Gdiplus::Pen monPen(Gdiplus::Color(250, 255, 255, 255), 20.0f * gs);
            monPen.SetStartCap(Gdiplus::LineCapRound);
            monPen.SetEndCap(Gdiplus::LineCapRound);
            monPen.SetLineJoin(Gdiplus::LineJoinRound);
            Gdiplus::GraphicsPath monPath;
            // Exact tangent L-frame: x=[-92..+32], y=[-80..+16], corner radius r=18 -> d=36
            float mr = 18.0f * gs, md = 36.0f * gs;
            monPath.AddLine(gCx + 32.0f * gs, gCy - 46.0f * gs, gCx + 32.0f * gs, gCy - (80.0f * gs - mr));
            monPath.AddArc(gCx + 32.0f * gs - md, gCy - 80.0f * gs, md, md, 0.0f, -90.0f);
            monPath.AddLine(gCx + 32.0f * gs - mr, gCy - 80.0f * gs, gCx - 92.0f * gs + mr, gCy - 80.0f * gs);
            monPath.AddArc(gCx - 92.0f * gs, gCy - 80.0f * gs, md, md, 270.0f, -90.0f);
            monPath.AddLine(gCx - 92.0f * gs, gCy - 80.0f * gs + mr, gCx - 92.0f * gs, gCy + 16.0f * gs - mr);
            monPath.AddArc(gCx - 92.0f * gs, gCy + 16.0f * gs - md, md, md, 180.0f, -90.0f);
            monPath.AddLine(gCx - 92.0f * gs + mr, gCy + 16.0f * gs, gCx - 12.0f * gs, gCy + 16.0f * gs);
            g.DrawPath(&monPen, &monPath);
            g.DrawLine(&monPen, gCx - 28.0f * gs, gCy + 16.0f * gs, gCx - 28.0f * gs, gCy + 54.0f * gs);
            g.DrawLine(&monPen, gCx - 60.0f * gs, gCy + 56.0f * gs, gCx + 4.0f * gs, gCy + 56.0f * gs);

            // Overlapping Smartphone on right
            Gdiplus::GraphicsPath phoneBody;
            AddRoundRectPath(phoneBody, gCx + 24.0f * gs, gCy - 26.0f * gs, 82.0f * gs, 118.0f * gs, 20.0f * gs);
            Gdiplus::SolidBrush phoneWhite(Gdiplus::Color(252, 248, 250, 252));
            g.FillPath(&phoneWhite, &phoneBody);

            Gdiplus::GraphicsPath phoneScr;
            AddRoundRectPath(phoneScr, gCx + 39.0f * gs, gCy - 8.0f * gs, 52.0f * gs, 80.0f * gs, 10.0f * gs);
            Gdiplus::SolidBrush phoneScrBrush(Gdiplus::Color(255, 6, 78, 59));
            g.FillPath(&phoneScrBrush, &phoneScr);

            Gdiplus::GraphicsPath phoneSpk;
            AddRoundRectPath(phoneSpk, gCx + 54.0f * gs, gCy + 1.0f * gs, 22.0f * gs, 5.0f * gs, 2.5f * gs);
            Gdiplus::SolidBrush spkBrush(Gdiplus::Color(240, 167, 243, 208));
            g.FillPath(&spkBrush, &phoneSpk);

            // Status Pill ("Camera Service Off")
            float pillW = 192.0f * s;
            float pillH = 30.0f * s;
            float pillX = cx - pillW * 0.5f;
            float pillY = iconY + iconSize + 22.0f * s;
            Gdiplus::GraphicsPath pillPath;
            AddRoundRectPath(pillPath, pillX, pillY, pillW, pillH, pillH * 0.5f);
            Gdiplus::SolidBrush pillFill(Gdiplus::Color(255, 20, 39, 31));
            g.FillPath(&pillFill, &pillPath);
            Gdiplus::Pen pillPen(Gdiplus::Color(90, 52, 211, 153), 1.0f * s);
            g.DrawPath(&pillPen, &pillPath);

            m_pillDotR = 4.0f * s;
            m_pillDotX = pillX + 20.0f * s;
            m_pillDotY = pillY + pillH * 0.5f;
            Gdiplus::SolidBrush dotBrush(Gdiplus::Color(255, 251, 191, 36));
            g.FillEllipse(&dotBrush, m_pillDotX - m_pillDotR, m_pillDotY - m_pillDotR, m_pillDotR * 2.0f, m_pillDotR * 2.0f);

            Gdiplus::FontFamily ff(L"Segoe UI");
            Gdiplus::StringFormat sf;
            sf.SetAlignment(Gdiplus::StringAlignmentCenter);
            sf.SetLineAlignment(Gdiplus::StringAlignmentCenter);

            Gdiplus::Font pillFont(&ff, 12.5f * s, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
            Gdiplus::SolidBrush pillTxtBrush(Gdiplus::Color(255, 167, 243, 208));
            Gdiplus::RectF pillTxtRc(pillX + 14.0f * s, pillY, pillW - 14.0f * s, pillH);
            g.DrawString(L"Camera Service Off", -1, &pillFont, pillTxtRc, &sf, &pillTxtBrush);

            // Brand Headline
            Gdiplus::Font titleFont(&ff, 31.0f * s, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
            Gdiplus::SolidBrush titleBrush(Gdiplus::Color(255, 248, 250, 252));
            Gdiplus::RectF titleRc(cardX + 24.0f * s, pillY + pillH + 14.0f * s, cardW - 48.0f * s, 44.0f * s);
            g.DrawString(L"Driver Hub PhoneWebcam", -1, &titleFont, titleRc, &sf, &titleBrush);

            // Friendly status subtitle
            Gdiplus::Font subFont(&ff, 15.5f * s, Gdiplus::FontStyleRegular, Gdiplus::UnitPixel);
            Gdiplus::SolidBrush subBrush(Gdiplus::Color(235, 148, 163, 184));
            Gdiplus::RectF subRc(cardX + 28.0f * s, pillY + pillH + 62.0f * s, cardW - 56.0f * s, 30.0f * s);
            g.DrawString(L"Start Phone Webcam in Driver Hub to resume live video", -1, &subFont, subRc, &sf, &subBrush);
        }

        Gdiplus::GdiplusShutdown(gdipToken);
    }

public:
    ~DhSharedFrameReader() {
        Close();
    }

    void Close() {
        m_hasLastLive = false;
        m_lastLiveW = 0;
        m_lastLiveH = 0;
        if (m_shmView) {
            UnmapViewOfFile(m_shmView);
            m_shmView = nullptr;
        }
        if (m_shmHandle) {
            CloseHandle(m_shmHandle);
            m_shmHandle = nullptr;
        }
    }

    LiveReadResult TryReadLiveFrame(int outW, int outH, std::vector<uint8_t>& outBgra) {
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
        if (!m_shmView) return LiveReadResult::Standby;

        const DriverHubWebcamShmHeader* hdr = (const DriverHubWebcamShmHeader*)m_shmView;
        if (hdr->magic != DRIVERHUB_SHM_MAGIC || hdr->version != DRIVERHUB_SHM_VERSION) {
            Close();
            return LiveReadResult::Standby;
        }

        uint32_t srcW = 0, srcH = 0, active = 0, mirrorFlip = 0;
        uint64_t hb = 0;
        bool readOk = false;
        bool sawActiveAndFresh = false;

        for (int attempt = 0; attempt < 16; ++attempt) {
            LONG seq1 = hdr->writeSeq;
            MemoryBarrier();
            if ((seq1 & 1) != 0) {
                // Header metadata update in flight; spin/yield briefly
                if (hdr->active == 1) {
                    uint64_t nowMs = GetTickCount64();
                    uint64_t curHb = hdr->lastHeartbeatMs;
                    if (!(nowMs > curHb && (nowMs - curHb) > 3500ULL)) sawActiveAndFresh = true;
                }
                Sleep(attempt >= 3 ? 1 : 0);
                continue;
            }
            active = hdr->active;
            srcW = hdr->width;
            srcH = hdr->height;
            mirrorFlip = hdr->mirrorFlip;
            hb = hdr->lastHeartbeatMs;
            uint32_t slotTag = hdr->reserved[0];
            uint32_t slotIdx = hdr->reserved[1] & 1u;
            uint32_t slotStride = hdr->reserved[2];

            uint64_t nowMs = GetTickCount64();
            if (nowMs > hb && (nowMs - hb) > 3500ULL) {
                Close();
                return LiveReadResult::Standby;
            }
            if (active != 1 || srcW < 2 || srcH < 2 || srcW > DRIVERHUB_SHM_MAX_W || srcH > DRIVERHUB_SHM_MAX_H) {
                return LiveReadResult::Standby;
            }
            sawActiveAndFresh = true;

            size_t needBytes = (size_t)srcW * srcH * 4;
            size_t slotOff = 0;
            if (slotTag == 0x44485332u && slotStride == needBytes &&
                ((size_t)slotIdx * slotStride + needBytes) <= DRIVERHUB_SHM_MAX_FRAME_BYTES) {
                slotOff = (size_t)slotIdx * slotStride;
            }
            if (m_srcScratch.size() < needBytes) {
                m_srcScratch.resize(needBytes);
            }
            memcpy(m_srcScratch.data(), m_shmView + sizeof(DriverHubWebcamShmHeader) + slotOff, needBytes);
            MemoryBarrier();
            LONG seq2 = hdr->writeSeq;
            if (seq1 == seq2) {
                readOk = true;
                break;
            }
            Sleep(attempt >= 3 ? 1 : 0);
        }
        if (!readOk) {
            return sawActiveAndFresh ? LiveReadResult::Contended : LiveReadResult::Standby;
        }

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
            return LiveReadResult::Ready;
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
        return LiveReadResult::Ready;
    }

    void FillFrameBgra(int w, int h, uint64_t frameIdx, std::vector<uint8_t>& outBgra) {
        LiveReadResult res = TryReadLiveFrame(w, h, outBgra);
        if (res == LiveReadResult::Ready) {
            m_lastLiveBgra = outBgra;
            m_lastLiveW = w;
            m_lastLiveH = h;
            m_hasLastLive = true;
            return;
        }
        if (res == LiveReadResult::Contended && m_hasLastLive && m_lastLiveW == w && m_lastLiveH == h) {
            outBgra = m_lastLiveBgra;
            return;
        }
        m_hasLastLive = false;
        BuildStandby(w, h);
        outBgra = m_standbyBgra;
        int bx = (int)(m_pillDotX + 0.5f);
        int by = (int)(m_pillDotY + 0.5f);
        int br = (std::max)(2, (int)(m_pillDotR + 0.5f));
        int phase = (int)(frameIdx % 40);
        int dist = phase <= 20 ? phase : (40 - phase);
        uint8_t greenCh = (uint8_t)(165 + (dist * 45) / 20);
        uint8_t blueCh = (uint8_t)(28 + (dist * 30) / 20);
        for (int dy = -br; dy <= br; ++dy) {
            for (int dx = -br; dx <= br; ++dx) {
                if (dx * dx + dy * dy <= br * br && (by + dy) >= 0 && (by + dy) < h && (bx + dx) >= 0 && (bx + dx) < w) {
                    uint8_t* p = outBgra.data() + ((size_t)(by + dy) * w + (bx + dx)) * 4;
                    p[0] = blueCh;
                    p[1] = greenCh;
                    p[2] = 251;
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
