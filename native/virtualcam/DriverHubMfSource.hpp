#pragma once
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mftransform.h>
#include <mfvirtualcamera.h>
#include <mferror.h>
#include <ks.h>
#include <ksmedia.h>
#include <devicetopology.h>
#include <vector>
#include <deque>
#include <algorithm>

static inline void DhPopulateSensorProfiles(IMFAttributes* dst) {
    if (!dst) return;
    typedef HRESULT(STDAPICALLTYPE* FnCreateCol)(IMFSensorProfileCollection**);
    typedef HRESULT(STDAPICALLTYPE* FnCreateProf)(REFGUID, UINT32, LPCWSTR, IMFSensorProfile**);
    HMODULE hMod = LoadLibraryW(L"Mfsensorgroup.dll");
    if (!hMod) return;
    auto pCreateCol = (FnCreateCol)GetProcAddress(hMod, "MFCreateSensorProfileCollection");
    auto pCreateProf = (FnCreateProf)GetProcAddress(hMod, "MFCreateSensorProfile");
    if (!pCreateCol || !pCreateProf) return;

    IMFSensorProfileCollection* col = nullptr;
    if (SUCCEEDED(pCreateCol(&col)) && col) {
        IMFSensorProfile* p1 = nullptr;
        if (SUCCEEDED(pCreateProf(KSCAMERAPROFILE_Legacy, 0, nullptr, &p1)) && p1) {
            p1->AddProfileFilter(0, L"((RES==;FRT<=30,1;SUT==))");
            col->AddProfile(p1);
            p1->Release();
        }
        IMFSensorProfile* p2 = nullptr;
        if (SUCCEEDED(pCreateProf(KSCAMERAPROFILE_HighFrameRate, 0, nullptr, &p2)) && p2) {
            p2->AddProfileFilter(0, L"((RES==;FRT>=60,1;SUT==))");
            col->AddProfile(p2);
            p2->Release();
        }
        dst->SetUnknown(MF_DEVICEMFT_SENSORPROFILE_COLLECTION, col);
        col->Release();
    }
}

#define DH_DELEGATE_MF_ATTRIBUTES(TAG) \
    HRESULT STDMETHODCALLTYPE GetItem(REFGUID k, PROPVARIANT* v) override { return m_attrs->GetItem(k, v); } \
    HRESULT STDMETHODCALLTYPE GetItemType(REFGUID k, MF_ATTRIBUTE_TYPE* t) override { return m_attrs->GetItemType(k, t); } \
    HRESULT STDMETHODCALLTYPE CompareItem(REFGUID k, REFPROPVARIANT v, BOOL* b) override { return m_attrs->CompareItem(k, v, b); } \
    HRESULT STDMETHODCALLTYPE Compare(IMFAttributes* p, MF_ATTRIBUTES_MATCH_TYPE m, BOOL* b) override { return m_attrs->Compare(p, m, b); } \
    HRESULT STDMETHODCALLTYPE GetUINT32(REFGUID k, UINT32* v) override { return m_attrs->GetUINT32(k, v); } \
    HRESULT STDMETHODCALLTYPE GetUINT64(REFGUID k, UINT64* v) override { return m_attrs->GetUINT64(k, v); } \
    HRESULT STDMETHODCALLTYPE GetDouble(REFGUID k, double* v) override { return m_attrs->GetDouble(k, v); } \
    HRESULT STDMETHODCALLTYPE GetGUID(REFGUID k, GUID* v) override { return m_attrs->GetGUID(k, v); } \
    HRESULT STDMETHODCALLTYPE GetStringLength(REFGUID k, UINT32* l) override { return m_attrs->GetStringLength(k, l); } \
    HRESULT STDMETHODCALLTYPE GetString(REFGUID k, LPWSTR s, UINT32 b, UINT32* l) override { return m_attrs->GetString(k, s, b, l); } \
    HRESULT STDMETHODCALLTYPE GetAllocatedString(REFGUID k, LPWSTR* s, UINT32* l) override { return m_attrs->GetAllocatedString(k, s, l); } \
    HRESULT STDMETHODCALLTYPE GetBlobSize(REFGUID k, UINT32* s) override { return m_attrs->GetBlobSize(k, s); } \
    HRESULT STDMETHODCALLTYPE GetBlob(REFGUID k, UINT8* p, UINT32 s, UINT32* out) override { return m_attrs->GetBlob(k, p, s, out); } \
    HRESULT STDMETHODCALLTYPE GetAllocatedBlob(REFGUID k, UINT8** p, UINT32* s) override { return m_attrs->GetAllocatedBlob(k, p, s); } \
    HRESULT STDMETHODCALLTYPE GetUnknown(REFGUID k, REFIID riid, LPVOID* ppv) override { return m_attrs->GetUnknown(k, riid, ppv); } \
    HRESULT STDMETHODCALLTYPE SetItem(REFGUID k, REFPROPVARIANT v) override { return m_attrs->SetItem(k, v); } \
    HRESULT STDMETHODCALLTYPE DeleteItem(REFGUID k) override { return m_attrs->DeleteItem(k); } \
    HRESULT STDMETHODCALLTYPE DeleteAllItems() override { return m_attrs->DeleteAllItems(); } \
    HRESULT STDMETHODCALLTYPE SetUINT32(REFGUID k, UINT32 v) override { return m_attrs->SetUINT32(k, v); } \
    HRESULT STDMETHODCALLTYPE SetUINT64(REFGUID k, UINT64 v) override { return m_attrs->SetUINT64(k, v); } \
    HRESULT STDMETHODCALLTYPE SetDouble(REFGUID k, double v) override { return m_attrs->SetDouble(k, v); } \
    HRESULT STDMETHODCALLTYPE SetGUID(REFGUID k, REFGUID v) override { return m_attrs->SetGUID(k, v); } \
    HRESULT STDMETHODCALLTYPE SetString(REFGUID k, LPCWSTR v) override { return m_attrs->SetString(k, v); } \
    HRESULT STDMETHODCALLTYPE SetBlob(REFGUID k, const UINT8* p, UINT32 s) override { return m_attrs->SetBlob(k, p, s); } \
    HRESULT STDMETHODCALLTYPE SetUnknown(REFGUID k, IUnknown* p) override { return m_attrs->SetUnknown(k, p); } \
    HRESULT STDMETHODCALLTYPE LockStore() override { return m_attrs->LockStore(); } \
    HRESULT STDMETHODCALLTYPE UnlockStore() override { return m_attrs->UnlockStore(); } \
    HRESULT STDMETHODCALLTYPE GetCount(UINT32* c) override { return m_attrs->GetCount(c); } \
    HRESULT STDMETHODCALLTYPE GetItemByIndex(UINT32 i, GUID* k, PROPVARIANT* v) override { return m_attrs->GetItemByIndex(i, k, v); } \
    HRESULT STDMETHODCALLTYPE CopyAllItems(IMFAttributes* d) override { return m_attrs->CopyAllItems(d); }

#include "DriverHubPixelUtils.hpp"

// {E4E1900A-C568-4A99-B251-FC62A7EB6462}
DEFINE_GUID(CLSID_DriverHubMfVirtualSource,
    0xe4e1900a, 0xc568, 0x4a99, 0xb2, 0x51, 0xfc, 0x62, 0xa7, 0xeb, 0x64, 0x62);

static const wchar_t* kMfClsidStr = L"{E4E1900A-C568-4A99-B251-FC62A7EB6462}";

extern void DhDllAddRef();
extern void DhDllRelease();

class CMfVirtualStream;

struct MfFormatDef {
    int w;
    int h;
    int fps;
    int pixelKind; // 0 = NV12, 2 = RGB32
};

static const MfFormatDef kMfFormats[] = {
    { 1280,  720, 30, 0 },
    { 1920, 1080, 30, 0 },
    {  640,  480, 30, 0 },
    { 1280,  720, 30, 2 },
    { 1920, 1080, 30, 2 },
    {  640,  480, 30, 2 },
};
static const DWORD kMfFormatCount = (DWORD)(sizeof(kMfFormats) / sizeof(kMfFormats[0]));

static HRESULT CreateMfVideoType(const MfFormatDef& f, IMFMediaType** outMt) {
    if (!outMt) return E_POINTER;
    IMFMediaType* mt = nullptr;
    HRESULT hr = MFCreateMediaType(&mt);
    if (FAILED(hr)) return hr;

    bool isNv12 = (f.pixelKind == 0);
    DWORD imgSize = isNv12 ? (DWORD)((f.w * f.h * 3) / 2) : (DWORD)(f.w * f.h * 4);
    UINT32 stride = isNv12 ? (UINT32)f.w : (UINT32)(f.w * 4);

    mt->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    mt->SetGUID(MF_MT_SUBTYPE, isNv12 ? MFVideoFormat_NV12 : MFVideoFormat_RGB32);
    mt->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    mt->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE);
    MFSetAttributeSize(mt, MF_MT_FRAME_SIZE, (UINT32)f.w, (UINT32)f.h);
    MFSetAttributeRatio(mt, MF_MT_FRAME_RATE, (UINT32)f.fps, 1);
    MFSetAttributeRatio(mt, MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    mt->SetUINT32(MF_MT_DEFAULT_STRIDE, stride);
    mt->SetUINT32(MF_MT_SAMPLE_SIZE, imgSize);
    mt->SetUINT32(MF_MT_AVG_BITRATE, imgSize * 8 * (DWORD)f.fps);
    mt->SetUINT32(MF_MT_FIXED_SIZE_SAMPLES, TRUE);
    *outMt = mt;
    return S_OK;
}

class CMfVirtualStream final : public IMFMediaStream2, public IMFAttributes, public IKsControl {
    LONG m_ref = 1;
    IMFMediaSource* m_source = nullptr; // weak ref broken by Shutdown
    IMFMediaEventQueue* m_queue = nullptr;
    IMFAttributes* m_attrs = nullptr;
    IMFStreamDescriptor* m_sd = nullptr;
    CRITICAL_SECTION m_lock{};

    int m_outW = 1280;
    int m_outH = 720;
    int m_outFps = 30;
    int m_outKind = 0;
    MF_STREAM_STATE m_state = MF_STREAM_STATE_STOPPED;
    bool m_shutdown = false;

    std::deque<IUnknown*> m_tokens;
    HANDLE m_workerThread = nullptr;
    HANDLE m_wakeEvent = nullptr;
    volatile LONG m_workerStop = 0;

    DhSharedFrameReader m_reader;
    std::vector<uint8_t> m_bgraWork;

    void ClearTokens() {
        while (!m_tokens.empty()) {
            IUnknown* t = m_tokens.front();
            m_tokens.pop_front();
            if (t) t->Release();
        }
    }

    static DWORD WINAPI WorkerProc(LPVOID param) {
        ((CMfVirtualStream*)param)->WorkerLoop();
        return 0;
    }

    void WorkerLoop() {
        LONGLONG lastFrameTime = 0;
        uint64_t frameIdx = 0;

        while (InterlockedCompareExchange(&m_workerStop, 0, 0) == 0) {
            bool hasReq = false;
            IUnknown* token = nullptr;
            int w, h, fps, kind;
            bool active = false;

            EnterCriticalSection(&m_lock);
            active = (!m_shutdown && m_state == MF_STREAM_STATE_RUNNING);
            if (active && !m_tokens.empty()) {
                hasReq = true;
                token = m_tokens.front();
                m_tokens.pop_front();
            }
            w = m_outW;
            h = m_outH;
            fps = m_outFps > 0 ? m_outFps : 30;
            kind = m_outKind;
            LeaveCriticalSection(&m_lock);

            if (!active || !hasReq) {
                WaitForSingleObject(m_wakeEvent, 200);
                continue;
            }

            const LONGLONG dur100ns = 10000000LL / fps;
            LONGLONG now100ns = MFGetSystemTime();
            if (lastFrameTime != 0) {
                LONGLONG nextDue = lastFrameTime + dur100ns;
                if (now100ns < nextDue) {
                    DWORD sleepMs = (DWORD)((nextDue - now100ns) / 10000LL);
                    if (sleepMs > 0) Sleep(sleepMs);
                    now100ns = MFGetSystemTime();
                }
            }
            lastFrameTime = now100ns;

            if (InterlockedCompareExchange(&m_workerStop, 0, 0) != 0) {
                if (token) token->Release();
                break;
            }

            DWORD needBytes = (kind == 0) ? (DWORD)((w * h * 3) / 2) : (DWORD)(w * h * 4);
            IMFSample* sample = nullptr;
            IMFMediaBuffer* buf = nullptr;
            if (SUCCEEDED(MFCreateSample(&sample)) && SUCCEEDED(MFCreateMemoryBuffer(needBytes, &buf))) {
                BYTE* dst = nullptr;
                DWORD maxLen = 0;
                if (SUCCEEDED(buf->Lock(&dst, &maxLen, nullptr)) && dst) {
                    m_reader.FillFrameBgra(w, h, frameIdx++, m_bgraWork);
                    DhConvertBgraToTarget(m_bgraWork.data(), w, h, kind, false, dst, maxLen);
                    buf->Unlock();
                    buf->SetCurrentLength(needBytes);
                    sample->AddBuffer(buf);
                    sample->SetSampleTime(now100ns);
                    sample->SetSampleDuration(dur100ns);
                    sample->SetUINT32(MFSampleExtension_CleanPoint, TRUE);
                    if (token) {
                        sample->SetUnknown(MFSampleExtension_Token, token);
                    }

                    IMFMediaEventQueue* q = nullptr;
                    EnterCriticalSection(&m_lock);
                    if (!m_shutdown && m_queue) { q = m_queue; q->AddRef(); }
                    LeaveCriticalSection(&m_lock);
                    if (q) {
                        q->QueueEventParamUnk(MEMediaSample, GUID_NULL, S_OK, sample);
                        q->Release();
                    }
                }
            }
            if (buf) buf->Release();
            if (sample) sample->Release();
            if (token) token->Release();
        }
    }

public:
    CMfVirtualStream(IMFMediaSource* src, IMFStreamDescriptor* sd) : m_source(src), m_sd(sd) {
        DhDllAddRef();
        InitializeCriticalSection(&m_lock);
        if (m_sd) m_sd->AddRef();
        MFCreateEventQueue(&m_queue);
        MFCreateAttributes(&m_attrs, 8);
        if (m_attrs) {
            m_attrs->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE);
            m_attrs->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0);
            m_attrs->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, 1);
            m_attrs->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES, MFFrameSourceTypes_Color);
        }
        m_wakeEvent = CreateEventW(nullptr, FALSE, FALSE, nullptr);
        m_workerThread = CreateThread(nullptr, 0, WorkerProc, this, 0, nullptr);
    }

    ~CMfVirtualStream() {
        Shutdown();
        if (m_workerThread) {
            WaitForSingleObject(m_workerThread, 3000);
            CloseHandle(m_workerThread);
            m_workerThread = nullptr;
        }
        if (m_wakeEvent) CloseHandle(m_wakeEvent);
        if (m_attrs) m_attrs->Release();
        if (m_sd) m_sd->Release();
        if (m_queue) m_queue->Release();
        DeleteCriticalSection(&m_lock);
        DhDllRelease();
    }

    void ApplyCurrentFormat() {
        EnterCriticalSection(&m_lock);
        if (m_sd) {
            IMFMediaTypeHandler* handler = nullptr;
            if (SUCCEEDED(m_sd->GetMediaTypeHandler(&handler)) && handler) {
                IMFMediaType* cur = nullptr;
                if (SUCCEEDED(handler->GetCurrentMediaType(&cur)) && cur) {
                    UINT32 w = 1280, h = 720, num = 30, den = 1;
                    GUID sub{};
                    MFGetAttributeSize(cur, MF_MT_FRAME_SIZE, &w, &h);
                    MFGetAttributeRatio(cur, MF_MT_FRAME_RATE, &num, &den);
                    cur->GetGUID(MF_MT_SUBTYPE, &sub);
                    m_outW = (int)w;
                    m_outH = (int)h;
                    m_outFps = (den > 0 && num > 0) ? (int)(num / den) : 30;
                    m_outKind = (sub == MFVideoFormat_RGB32) ? 2 : 0;
                    cur->Release();
                }
                handler->Release();
            }
        }
        LeaveCriticalSection(&m_lock);
    }

    HRESULT NotifyStart(bool wasRunning, const PROPVARIANT* startPos) {
        ApplyCurrentFormat();
        EnterCriticalSection(&m_lock);
        if (m_shutdown) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        m_state = MF_STREAM_STATE_RUNNING;
        HRESULT hr = m_queue ? m_queue->QueueEventParamVar(wasRunning ? MEStreamSeeked : MEStreamStarted, GUID_NULL, S_OK, startPos) : S_OK;
        LeaveCriticalSection(&m_lock);
        SetEvent(m_wakeEvent);
        return hr;
    }

    HRESULT NotifyStop() {
        EnterCriticalSection(&m_lock);
        m_state = MF_STREAM_STATE_STOPPED;
        ClearTokens();
        HRESULT hr = (!m_shutdown && m_queue) ? m_queue->QueueEventParamVar(MEStreamStopped, GUID_NULL, S_OK, nullptr) : S_OK;
        LeaveCriticalSection(&m_lock);
        SetEvent(m_wakeEvent);
        return hr;
    }

    HRESULT Shutdown() {
        EnterCriticalSection(&m_lock);
        m_shutdown = true;
        m_source = nullptr;
        m_state = MF_STREAM_STATE_STOPPED;
        ClearTokens();
        if (m_queue) m_queue->Shutdown();
        LeaveCriticalSection(&m_lock);
        InterlockedExchange(&m_workerStop, 1);
        if (m_wakeEvent) SetEvent(m_wakeEvent);
        return S_OK;
    }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IMFMediaEventGenerator || riid == IID_IMFMediaStream || riid == IID_IMFMediaStream2) {
            *ppv = static_cast<IMFMediaStream2*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == __uuidof(IKsControl)) {
            *ppv = static_cast<IKsControl*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IMFAttributes) {
            *ppv = static_cast<IMFAttributes*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }

    // IKsControl
    HRESULT STDMETHODCALLTYPE KsProperty(PKSPROPERTY, ULONG, void*, ULONG, ULONG* BytesReturned) override {
        if (BytesReturned) *BytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    HRESULT STDMETHODCALLTYPE KsMethod(PKSMETHOD, ULONG, void*, ULONG, ULONG* BytesReturned) override {
        if (BytesReturned) *BytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    HRESULT STDMETHODCALLTYPE KsEvent(PKSEVENT, ULONG, void*, ULONG, ULONG* BytesReturned) override {
        if (BytesReturned) *BytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }

    // IMFMediaEventGenerator
    HRESULT STDMETHODCALLTYPE GetEvent(DWORD dwFlags, IMFMediaEvent** ppEvent) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        IMFMediaEventQueue* q = m_queue; q->AddRef();
        LeaveCriticalSection(&m_lock);
        HRESULT hr = q->GetEvent(dwFlags, ppEvent);
        q->Release();
        return hr;
    }
    HRESULT STDMETHODCALLTYPE BeginGetEvent(IMFAsyncCallback* pCallback, IUnknown* punkState) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_queue->BeginGetEvent(pCallback, punkState);
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE EndGetEvent(IMFAsyncResult* pResult, IMFMediaEvent** ppEvent) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_queue->EndGetEvent(pResult, ppEvent);
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE QueueEvent(MediaEventType met, REFGUID guidExtendedType, HRESULT hrStatus, const PROPVARIANT* pvValue) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_queue->QueueEventParamVar(met, guidExtendedType, hrStatus, pvValue);
        LeaveCriticalSection(&m_lock);
        return hr;
    }

    // IMFMediaStream
    HRESULT STDMETHODCALLTYPE GetMediaSource(IMFMediaSource** ppMediaSource) override {
        if (!ppMediaSource) return E_POINTER;
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_source) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        *ppMediaSource = m_source;
        m_source->AddRef();
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetStreamDescriptor(IMFStreamDescriptor** ppStreamDescriptor) override {
        if (!ppStreamDescriptor) return E_POINTER;
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_sd) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        *ppStreamDescriptor = m_sd;
        m_sd->AddRef();
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE RequestSample(IUnknown* pToken) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        if (m_state == MF_STREAM_STATE_STOPPED) { LeaveCriticalSection(&m_lock); return MF_E_INVALIDREQUEST; }
        if (pToken) pToken->AddRef();
        m_tokens.push_back(pToken);
        LeaveCriticalSection(&m_lock);
        SetEvent(m_wakeEvent);
        return S_OK;
    }

    // IMFMediaStream2
    HRESULT STDMETHODCALLTYPE SetStreamState(MF_STREAM_STATE value) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        m_state = value;
        LeaveCriticalSection(&m_lock);
        SetEvent(m_wakeEvent);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetStreamState(MF_STREAM_STATE* value) override {
        if (!value) return E_POINTER;
        EnterCriticalSection(&m_lock);
        *value = m_state;
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }

    DH_DELEGATE_MF_ATTRIBUTES("STRM_ATTR")
};

class CMfVirtualSource final : public IMFMediaSourceEx, public IMFGetService, public IMFAttributes, public IKsControl, public IMFSampleAllocatorControl {
    LONG m_ref = 1;
    CRITICAL_SECTION m_lock{};
    IMFMediaEventQueue* m_queue = nullptr;
    IMFAttributes* m_attrs = nullptr;
    IMFPresentationDescriptor* m_pd = nullptr;
    IMFStreamDescriptor* m_sd = nullptr;
    CMfVirtualStream* m_stream = nullptr;
    bool m_shutdown = false;
    bool m_startedOnce = false;
    bool m_running = false;
    bool m_attrsInitialized = false;

    HRESULT EnsureDescriptors() {
        if (m_pd && m_sd && m_stream) return S_OK;
        std::vector<IMFMediaType*> mts(kMfFormatCount, nullptr);
        for (DWORD i = 0; i < kMfFormatCount; ++i) {
            HRESULT hr = CreateMfVideoType(kMfFormats[i], &mts[i]);
            if (FAILED(hr)) {
                for (auto* p : mts) if (p) p->Release();
                return hr;
            }
        }
        HRESULT hr = MFCreateStreamDescriptor(0, kMfFormatCount, mts.data(), &m_sd);
        if (SUCCEEDED(hr) && m_sd) {
            IMFMediaTypeHandler* handler = nullptr;
            if (SUCCEEDED(m_sd->GetMediaTypeHandler(&handler)) && handler) {
                handler->SetCurrentMediaType(mts[0]);
                handler->Release();
            }
            m_sd->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0);
            m_sd->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE);
            m_sd->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES, MFFrameSourceTypes_Color);
            m_sd->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, 1);
        }
        for (auto* p : mts) if (p) p->Release();
        if (FAILED(hr)) return hr;

        hr = MFCreatePresentationDescriptor(1, &m_sd, &m_pd);
        if (FAILED(hr)) return hr;
        m_pd->SelectStream(0);
        m_stream = new CMfVirtualStream(this, m_sd);
        return S_OK;
    }

public:
    CMfVirtualSource() {
        DhDllAddRef();
        MFStartup(MF_VERSION);
        InitializeCriticalSection(&m_lock);
        MFCreateEventQueue(&m_queue);
        MFCreateAttributes(&m_attrs, 8);
        if (m_attrs) {
            m_attrs->SetUINT32(MF_VIRTUALCAMERA_PROVIDE_ASSOCIATED_CAMERA_SOURCES, 1);
            DhPopulateSensorProfiles(m_attrs);
        }
        EnsureDescriptors();
    }

    void InitializeAttributes(IMFAttributes* parentAttrs) {
        EnterCriticalSection(&m_lock);
        if (m_attrs && !m_attrsInitialized) {
            m_attrsInitialized = true;
            if (parentAttrs) {
                parentAttrs->CopyAllItems(m_attrs);
            }
            DhPopulateSensorProfiles(m_attrs);
        }
        LeaveCriticalSection(&m_lock);
    }

    ~CMfVirtualSource() {
        Shutdown();
        if (m_stream) m_stream->Release();
        if (m_sd) m_sd->Release();
        if (m_pd) m_pd->Release();
        if (m_attrs) m_attrs->Release();
        if (m_queue) m_queue->Release();
        DeleteCriticalSection(&m_lock);
        MFShutdown();
        DhDllRelease();
    }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IMFMediaEventGenerator || riid == IID_IMFMediaSource || riid == IID_IMFMediaSourceEx) {
            *ppv = static_cast<IMFMediaSourceEx*>(this);
        } else if (riid == IID_IMFGetService) {
            *ppv = static_cast<IMFGetService*>(this);
        } else if (riid == IID_IMFAttributes) {
            *ppv = static_cast<IMFAttributes*>(this);
        } else if (riid == __uuidof(IKsControl)) {
            *ppv = static_cast<IKsControl*>(this);
        } else if (riid == IID_IMFSampleAllocatorControl) {
            *ppv = static_cast<IMFSampleAllocatorControl*>(this);
        } else {
            *ppv = nullptr;
            return E_NOINTERFACE;
        }
        AddRef();
        return S_OK;
    }

    // IKsControl
    HRESULT STDMETHODCALLTYPE KsProperty(PKSPROPERTY, ULONG, void*, ULONG, ULONG* BytesReturned) override {
        if (BytesReturned) *BytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    HRESULT STDMETHODCALLTYPE KsMethod(PKSMETHOD, ULONG, void*, ULONG, ULONG* BytesReturned) override {
        if (BytesReturned) *BytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    HRESULT STDMETHODCALLTYPE KsEvent(PKSEVENT, ULONG, void*, ULONG, ULONG* BytesReturned) override {
        if (BytesReturned) *BytesReturned = 0;
        return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND);
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&m_ref); }
    ULONG STDMETHODCALLTYPE Release() override {
        ULONG c = InterlockedDecrement(&m_ref);
        if (c == 0) delete this;
        return c;
    }

    // IMFMediaEventGenerator
    HRESULT STDMETHODCALLTYPE GetEvent(DWORD dwFlags, IMFMediaEvent** ppEvent) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        IMFMediaEventQueue* q = m_queue; q->AddRef();
        LeaveCriticalSection(&m_lock);
        HRESULT hr = q->GetEvent(dwFlags, ppEvent);
        q->Release();
        return hr;
    }
    HRESULT STDMETHODCALLTYPE BeginGetEvent(IMFAsyncCallback* pCallback, IUnknown* punkState) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_queue->BeginGetEvent(pCallback, punkState);
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE EndGetEvent(IMFAsyncResult* pResult, IMFMediaEvent** ppEvent) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_queue->EndGetEvent(pResult, ppEvent);
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE QueueEvent(MediaEventType met, REFGUID guidExtendedType, HRESULT hrStatus, const PROPVARIANT* pvValue) override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_queue) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_queue->QueueEventParamVar(met, guidExtendedType, hrStatus, pvValue);
        LeaveCriticalSection(&m_lock);
        return hr;
    }

    // IMFMediaSource
    HRESULT STDMETHODCALLTYPE GetCharacteristics(DWORD* pdwCharacteristics) override {
        if (!pdwCharacteristics) return E_POINTER;
        *pdwCharacteristics = MFMEDIASOURCE_IS_LIVE;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE CreatePresentationDescriptor(IMFPresentationDescriptor** ppPresentationDescriptor) override {
        if (!ppPresentationDescriptor) return E_POINTER;
        EnterCriticalSection(&m_lock);
        if (m_shutdown) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = EnsureDescriptors();
        if (SUCCEEDED(hr) && m_pd) hr = m_pd->Clone(ppPresentationDescriptor);
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE Start(IMFPresentationDescriptor* pPresentationDescriptor, const GUID* pguidTimeFormat, const PROPVARIANT* pvarStartPosition) override {
        if (pguidTimeFormat && *pguidTimeFormat != GUID_NULL) return MF_E_UNSUPPORTED_TIME_FORMAT;
        EnterCriticalSection(&m_lock);
        if (m_shutdown) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = EnsureDescriptors();
        if (FAILED(hr)) { LeaveCriticalSection(&m_lock); return hr; }

        // Propagate caller's selected stream media type onto our internal stream descriptor
        if (pPresentationDescriptor && m_sd) {
            BOOL sel = FALSE;
            IMFStreamDescriptor* reqSd = nullptr;
            if (SUCCEEDED(pPresentationDescriptor->GetStreamDescriptorByIndex(0, &sel, &reqSd)) && reqSd) {
                IMFMediaTypeHandler* reqH = nullptr;
                IMFMediaTypeHandler* ourH = nullptr;
                IMFMediaType* chosen = nullptr;
                if (SUCCEEDED(reqSd->GetMediaTypeHandler(&reqH)) && reqH &&
                    SUCCEEDED(reqH->GetCurrentMediaType(&chosen)) && chosen &&
                    SUCCEEDED(m_sd->GetMediaTypeHandler(&ourH)) && ourH) {
                    ourH->SetCurrentMediaType(chosen);
                }
                if (chosen) chosen->Release();
                if (reqH) reqH->Release();
                if (ourH) ourH->Release();
                reqSd->Release();
            }
        }

        bool firstStart = !m_startedOnce;
        bool wasRunning = m_running;
        m_startedOnce = true;
        m_running = true;

        PROPVARIANT varStart;
        PropVariantInit(&varStart);
        if (pvarStartPosition) PropVariantCopy(&varStart, pvarStartPosition);
        else { varStart.vt = VT_I8; varStart.hVal.QuadPart = 0; }

        if (m_queue && m_stream) {
            m_queue->QueueEventParamUnk(firstStart ? MENewStream : MEUpdatedStream, GUID_NULL, S_OK, static_cast<IMFMediaStream*>(m_stream));
            m_stream->NotifyStart(wasRunning, &varStart);
            m_queue->QueueEventParamVar(MESourceStarted, GUID_NULL, S_OK, &varStart);
        }
        PropVariantClear(&varStart);
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Stop() override {
        EnterCriticalSection(&m_lock);
        if (m_shutdown) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        m_running = false;
        if (m_stream) m_stream->NotifyStop();
        if (m_queue) m_queue->QueueEventParamVar(MESourceStopped, GUID_NULL, S_OK, nullptr);
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Pause() override {
        return MF_E_INVALID_STATE_TRANSITION;
    }
    HRESULT STDMETHODCALLTYPE Shutdown() override {
        EnterCriticalSection(&m_lock);
        if (!m_shutdown) {
            m_shutdown = true;
            m_running = false;
            if (m_stream) m_stream->Shutdown();
            if (m_queue) m_queue->Shutdown();
        }
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }

    // IMFMediaSourceEx
    HRESULT STDMETHODCALLTYPE GetSourceAttributes(IMFAttributes** ppAttributes) override {
        if (!ppAttributes) return E_POINTER;
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_attrs) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        *ppAttributes = static_cast<IMFAttributes*>(this);
        (*ppAttributes)->AddRef();
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetStreamAttributes(DWORD dwStreamIdentifier, IMFAttributes** ppAttributes) override {
        if (!ppAttributes) return E_POINTER;
        if (dwStreamIdentifier != 0) return MF_E_INVALIDSTREAMNUMBER;
        EnterCriticalSection(&m_lock);
        if (m_shutdown || !m_stream) { LeaveCriticalSection(&m_lock); return MF_E_SHUTDOWN; }
        HRESULT hr = m_stream->QueryInterface(IID_IMFAttributes, (void**)ppAttributes);
        LeaveCriticalSection(&m_lock);
        return hr;
    }
    HRESULT STDMETHODCALLTYPE SetD3DManager(IUnknown* pMgr) override {
        return S_OK;
    }

    // IMFSampleAllocatorControl
    HRESULT STDMETHODCALLTYPE SetDefaultAllocator(DWORD dwOutputStreamID, IUnknown*) override {
        return (dwOutputStreamID == 0) ? S_OK : MF_E_INVALIDSTREAMNUMBER;
    }
    HRESULT STDMETHODCALLTYPE GetAllocatorUsage(DWORD dwOutputStreamID, DWORD* pdwInputStreamID, MFSampleAllocatorUsage* peUsage) override {
        if (!pdwInputStreamID || !peUsage) return E_POINTER;
        if (dwOutputStreamID != 0) return MF_E_INVALIDSTREAMNUMBER;
        *pdwInputStreamID = 0;
        *peUsage = MFSampleAllocatorUsage_DoesNotAllocate;
        return S_OK;
    }

    // IMFGetService
    HRESULT STDMETHODCALLTYPE GetService(REFGUID guidService, REFIID riid, LPVOID*) override {
        return MF_E_UNSUPPORTED_SERVICE;
    }

    DH_DELEGATE_MF_ATTRIBUTES("SRC_ATTR")
};

class CMfVirtualActivate final : public IMFActivate {
    LONG m_ref = 1;
    CRITICAL_SECTION m_lock{};
    IMFAttributes* m_attrs = nullptr;
    CMfVirtualSource* m_source = nullptr;
public:
    CMfVirtualActivate() {
        DhDllAddRef();
        MFStartup(MF_VERSION);
        InitializeCriticalSection(&m_lock);
        MFCreateAttributes(&m_attrs, 8);
        if (m_attrs) {
            m_attrs->SetUINT32(MF_VIRTUALCAMERA_PROVIDE_ASSOCIATED_CAMERA_SOURCES, 1);
            m_attrs->SetGUID(MFT_TRANSFORM_CLSID_Attribute, CLSID_DriverHubMfVirtualSource);
        }
    }
    ~CMfVirtualActivate() {
        if (m_source) { m_source->Release(); m_source = nullptr; }
        if (m_attrs) { m_attrs->Release(); m_attrs = nullptr; }
        DeleteCriticalSection(&m_lock);
        MFShutdown();
        DhDllRelease();
    }

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IMFAttributes || riid == IID_IMFActivate) {
            *ppv = static_cast<IMFActivate*>(this);
            AddRef();
            return S_OK;
        }
        if (riid == IID_IMFMediaSource || riid == IID_IMFMediaSourceEx || riid == IID_IMFMediaEventGenerator) {
            return ActivateObject(riid, ppv);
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

    // IMFActivate
    HRESULT STDMETHODCALLTYPE ActivateObject(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        EnterCriticalSection(&m_lock);
        if (!m_source) {
            m_source = new CMfVirtualSource();
            if (m_source) m_source->InitializeAttributes(m_attrs);
        }
        CMfVirtualSource* src = m_source;
        if (src) src->AddRef();
        LeaveCriticalSection(&m_lock);
        if (!src) return E_OUTOFMEMORY;
        HRESULT hr = src->QueryInterface(riid, ppv);
        src->Release();
        return hr;
    }
    HRESULT STDMETHODCALLTYPE ShutdownObject() override {
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE DetachObject() override {
        EnterCriticalSection(&m_lock);
        if (m_source) {
            m_source->Release();
            m_source = nullptr;
        }
        LeaveCriticalSection(&m_lock);
        return S_OK;
    }

    DH_DELEGATE_MF_ATTRIBUTES("ACT_ATTR")
};
