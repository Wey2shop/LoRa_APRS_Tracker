/* T-Deck Plus UI simulator - WebAssembly glue.
 * Compiles the real UI core (src/tdeck_ui) for the browser. The JavaScript side
 * (sim.js) plays the hardware: screen, keyboard, trackball, touch, speaker, radio.
 * GPL-3.0-or-later.
 */
#include "../../src/tdeck_ui/tdui_app.h"

#define WASM_IMPORT(name) __attribute__((import_module("env"), import_name(#name)))
#define WASM_EXPORT(name) extern "C" __attribute__((export_name(#name)))

extern "C" {
    WASM_IMPORT(js_millis)    uint32_t js_millis();
    WASM_IMPORT(js_tone)      void     js_tone(uint32_t hz, uint32_t ms, uint32_t vol, uint32_t voice);
    WASM_IMPORT(js_kb)        void     js_kb(uint32_t level);
    WASM_IMPORT(js_screen)    void     js_screen(uint32_t level);
    WASM_IMPORT(js_log)       void     js_log(const char* text);
    WASM_IMPORT(js_setting)   void     js_setting(uint32_t id, int32_t value);
    WASM_IMPORT(js_beacon)    void     js_beacon();
    WASM_IMPORT(js_send)      int32_t  js_send(const char* to, const char* text);
    WASM_IMPORT(js_radio)     void     js_radio(uint32_t hz, uint32_t sf, uint32_t cr, uint32_t bw);
    WASM_IMPORT(js_shortcuts) void     js_shortcuts(uint32_t count);
    WASM_IMPORT(js_profile)   void     js_profile(uint32_t index);
    WASM_IMPORT(js_theme)     void     js_theme();
    WASM_IMPORT(js_websetup)  void     js_websetup();
    WASM_IMPORT(js_aprs)      void     js_aprs();

    // freestanding runtime: the compiler may emit calls to these
    void* memset(void* d, int c, unsigned long n) { unsigned char* p = (unsigned char*)d; while (n--) *p++ = (unsigned char)c; return d; }
    void* memcpy(void* d, const void* s, unsigned long n) { unsigned char* a = (unsigned char*)d; const unsigned char* b = (const unsigned char*)s; while (n--) *a++ = *b++; return d; }
    void* memmove(void* d, const void* s, unsigned long n) {
        unsigned char* a = (unsigned char*)d; const unsigned char* b = (const unsigned char*)s;
        if (a < b) { while (n--) *a++ = *b++; } else { a += n; b += n; while (n--) *--a = *--b; }
        return d;
    }
}

static uint16_t     fb[TD_W * TD_H];
static TdModel      model;
static TdGfx        gfx;
static char         strA[256], strB[256];

static int32_t settingValue(uint8_t id) {
    const TdSettings& s = model.settings;
    switch (id) {
        case TDS_BRIGHTNESS: return s.brightness;
        case TDS_TIMEOUT: return s.screenTimeout;
        case TDS_TURN180: return s.turn180;
        case TDS_UNITS: return s.imperial;
        case TDS_KBLIGHT: return s.kbLight;
        case TDS_KBLEVEL: return s.kbLevel;
        case TDS_KBFLASH: return s.kbFlashOnMsg;
        case TDS_MSG_POPUP: return s.msgPopup;
        case TDS_LOCK_MSG: return s.lockMsg;
        case TDS_VOLUME: return s.volume;
        case TDS_SOUND_MSG: return s.soundMsg;
        case TDS_SOUND_TX: return s.soundTx;
        case TDS_SOUND_STATION: return s.soundStation;
        case TDS_SOUND_LOWBATT: return s.soundLowBatt;
        case TDS_BLUETOOTH: return s.bluetooth;
        case TDS_PROFILE: return s.profile;
        case TDS_THEME: return s.theme;
        case TDS_TIMEZONE: return s.timeZone;
        case TDS_LOCKVIEW: return s.lockView;
        case TDS_ALTUNIT: return s.altFeet;
        case TDS_TEMPUNIT: return s.tempF;
        case TDS_DIGI: return s.digipeater;
        case TDS_SOUNDSTYLE: return s.soundStyle;
        case TDS_STYLE_STATION: return s.styleStation;
        case TDS_STYLE_TX: return s.styleTx;
        case TDS_STYLE_LOWBATT: return s.styleLowBatt;
        case TDS_STYLE_UI: return s.styleUi;
        default: return 0;
    }
}

static void hSetting(const TdSettings*, uint8_t id) { js_setting(id, settingValue(id)); }
static bool hSend(const char* to, const char* text) { return js_send(to, text) != 0; }
static void hTone(uint16_t hz, uint16_t ms, uint8_t vol, uint8_t voice) { js_tone(hz, ms, vol, voice); }
static void hKb(uint8_t l) { js_kb(l); }
static void hScreen(uint8_t l) { js_screen(l); }
static void hRadio(uint32_t hz, uint8_t sf, uint8_t cr, uint32_t bw) { js_radio(hz, sf, cr, bw); }
static void hShortcuts(const TdShortcut*, uint8_t n) { js_shortcuts(n); }      // JS reads them with sim_get_shortcut
static void hProfile(uint8_t i, const TdProfile*) { js_profile(i); }            // JS reads it with sim_get_profile
static void hTheme(const TdTheme*) { js_theme(); }                              // JS reads it with sim_get_theme
static void hAprs(const TdAprs*, const char*) { js_aprs(); }                    // JS reads it with sim_get_aprs

static const TdHost host = {
    js_millis, js_beacon, hSend, hSetting, hTone, hKb, hScreen, hRadio, hShortcuts, hProfile, hTheme, js_websetup, hAprs, js_log
};

static void copyStr(char* d, const char* s, int cap) { int i = 0; for (; s[i] && i < cap - 1; i++) d[i] = s[i]; d[i] = 0; }

// Splits "a|b|c" from src into fields; returns the pointer after the field.
static const char* field(const char* p, char* out, int cap) {
    int n = 0;
    while (*p && *p != '|') { if (n < cap - 1) out[n++] = *p; p++; }
    out[n] = 0;
    return *p == '|' ? p + 1 : p;
}

static int append(char* d, int at, int cap, const char* s) {
    while (*s && at < cap - 1) d[at++] = *s++;
    d[at] = 0;
    return at;
}

// ---------------------------------------------------------------- lifecycle
WASM_EXPORT(sim_strA) char* sim_strA() { return strA; }
WASM_EXPORT(sim_strB) char* sim_strB() { return strB; }
WASM_EXPORT(sim_fb) uint16_t* sim_fb() { return fb; }

// Defaults match upstream's UK preset; JS then restores saved state.
WASM_EXPORT(sim_init) void sim_init() {
    gfx.begin(fb, false);
    TdSettings& s = model.settings;
    s.brightness = 200; s.screenTimeout = 2; s.turn180 = false; s.imperial = true;
    s.kbLight = 2; s.kbLevel = 127; s.kbFlashOnMsg = true; s.msgPopup = true; s.lockMsg = true;
    s.volume = 6; s.soundMsg = true; s.soundTx = false; s.soundStation = false; s.soundLowBatt = true;
    s.bluetooth = true; s.profile = 0; s.theme = TD_DEFAULT_THEME; s.timeZone = 0; s.lockView = 0; s.altFeet = false; s.tempF = false;
    model.radioFreqHz = 439912500u; model.radioSf = 12; model.radioCr = 5; model.radioBwHz = 125000; model.radioPower = 20;
    copyStr(model.version, "sim / 971d5b4", sizeof(model.version));
    model.nextBeaconS = -1;
    model.beaconIntervalS = 120;
    TdAprs& a = model.aprs;     // upstream Configuration::setDefaultValues()
    copyStr(a.path, "WIDE1-1", sizeof(a.path));
    a.commentEvery = 10; a.fixedRateMin = 15; a.standingMin = 15; a.sendAltitude = true; a.rememberMin = 30;
    a.battSleepMv = 2900;
    copyStr(a.winlinkPass, "NOPASS", sizeof(a.winlinkPass));
    a.btKiss = true; a.btNmea = false;
    copyStr(a.btName, "LoRaTracker", sizeof(a.btName));
    TDUI::loadDefaultShortcuts(&model);
    TDUI::begin(&model, &host);
}

WASM_EXPORT(sim_tick) int32_t sim_tick() {
    if (TDUI::tick()) { TDUI::render(gfx); return 1; }
    return 0;
}

WASM_EXPORT(sim_redraw) void sim_redraw() { TDUI::render(gfx); }

// ---------------------------------------------------------------- input
WASM_EXPORT(sim_key) void sim_key(int32_t ch) { TDUI::key((uint8_t)ch); }
WASM_EXPORT(sim_ball) void sim_ball(int32_t dir) { TDUI::trackball((uint8_t)dir); }
WASM_EXPORT(sim_btn) void sim_btn(int32_t down) { TDUI::trackballButton(down != 0); }
WASM_EXPORT(sim_locked) int32_t sim_locked() { return TDUI::locked() ? 1 : 0; }
WASM_EXPORT(sim_boot_status) void sim_boot_status(int32_t pct) { TDUI::bootStatus(strA, (uint8_t)pct); }
WASM_EXPORT(sim_boot_done) void sim_boot_done() { TDUI::bootDone(); }
WASM_EXPORT(sim_touch) void sim_touch(int32_t state, int32_t x, int32_t y) { TDUI::touch((uint8_t)state, x, y); }

// ---------------------------------------------------------------- model setters (strings via strA / strB)
WASM_EXPORT(sim_set_email) void sim_set_email() { copyStr(model.email, strA, sizeof(model.email)); }
WASM_EXPORT(sim_get_email) void sim_get_email() { copyStr(strA, model.email, sizeof(strA)); }

// strA = "callsign|label|symbol|overlay|micE|comment|status"
WASM_EXPORT(sim_set_profile) void sim_set_profile(int32_t i, int32_t smart, int32_t setting, int32_t eco) {
    if (i < 0 || i >= TD_MAX_PROFILES) return;
    TdProfile& p = model.profiles[i];
    char one[4];
    const char* s = strA;
    s = field(s, p.callsign, sizeof(p.callsign));
    s = field(s, p.label, sizeof(p.label));
    s = field(s, one, sizeof(one)); p.symbol = one[0] ? one[0] : '[';
    s = field(s, one, sizeof(one)); p.overlay = one[0] ? one[0] : '/';
    s = field(s, p.micE, sizeof(p.micE));
    s = field(s, p.comment, sizeof(p.comment));
    field(s, p.status, sizeof(p.status));
    p.smartBeacon = smart != 0; p.smartSetting = (uint8_t)setting; p.gpsEco = eco != 0;
    if (i >= model.nProfiles) model.nProfiles = (uint8_t)(i + 1);
    TDUI::markDirty();
}

// strA <- "callsign|label|symbol|overlay|micE|comment|status", returns smart | setting << 1 | eco << 3
WASM_EXPORT(sim_get_profile) int32_t sim_get_profile(int32_t i) {
    const TdProfile& p = model.profiles[i];
    char one[2] = { 0, 0 };
    int n = 0;
    n = append(strA, n, sizeof(strA), p.callsign); n = append(strA, n, sizeof(strA), "|");
    n = append(strA, n, sizeof(strA), p.label); n = append(strA, n, sizeof(strA), "|");
    one[0] = p.symbol; n = append(strA, n, sizeof(strA), one); n = append(strA, n, sizeof(strA), "|");
    one[0] = p.overlay; n = append(strA, n, sizeof(strA), one); n = append(strA, n, sizeof(strA), "|");
    n = append(strA, n, sizeof(strA), p.micE); n = append(strA, n, sizeof(strA), "|");
    n = append(strA, n, sizeof(strA), p.comment); n = append(strA, n, sizeof(strA), "|");
    append(strA, n, sizeof(strA), p.status);
    return (p.smartBeacon ? 1 : 0) | (p.smartSetting << 1) | (p.gpsEco ? 8 : 0);
}

// APRS config: strA = "path|winlinkPass|btName", strB = "commentEvery,fixedRate,standing,alt,remember,bSend,bTel,bAlways,bMon,sleepMv,telActive,telSend,tempCorr+1000,btKiss,btNmea"
WASM_EXPORT(sim_get_aprs) void sim_get_aprs() {
    const TdAprs& a = model.aprs;
    int n = append(strA, 0, sizeof(strA), a.path);
    n = append(strA, n, sizeof(strA), "|");
    n = append(strA, n, sizeof(strA), a.winlinkPass);
    n = append(strA, n, sizeof(strA), "|");
    append(strA, n, sizeof(strA), a.btName);
    const uint32_t v[15] = { a.commentEvery, a.fixedRateMin, a.standingMin, a.sendAltitude, a.rememberMin, a.battSend, a.battTelemetry,
                             a.battAlways, a.battMonitor, a.battSleepMv, a.telActive, a.telSend, (uint32_t)(a.tempCorrTenths + 1000),
                             a.btKiss, a.btNmea };
    n = 0;
    for (int k = 0; k < 15; k++) {
        char d[12]; int m = 0; uint32_t x = v[k];
        do { d[m++] = (char)('0' + x % 10); x /= 10; } while (x);
        if (k) strB[n++] = ',';
        while (m) strB[n++] = d[--m];
    }
    strB[n] = 0;
}

WASM_EXPORT(sim_set_aprs) void sim_set_aprs() {
    uint32_t v[15] = { 0 };
    int k = 0;
    for (const char* p = strB; *p && k < 15; p++) {
        if (*p == ',') k++;
        else if (*p >= '0' && *p <= '9') v[k] = v[k] * 10 + (uint32_t)(*p - '0');
    }
    if (k != 12 && k != 14) return;             // 13 values: saved before the Bluetooth options existed
    TdAprs& a = model.aprs;
    const char* s = field(strA, a.path, sizeof(a.path));
    s = field(s, a.winlinkPass, sizeof(a.winlinkPass));
    if (k == 14) { field(s, a.btName, sizeof(a.btName)); a.btKiss = v[13] != 0; a.btNmea = v[14] != 0; }
    a.commentEvery = (uint16_t)v[0]; a.fixedRateMin = (uint16_t)v[1]; a.standingMin = (uint16_t)v[2]; a.sendAltitude = v[3] != 0;
    a.rememberMin = (uint16_t)v[4]; a.battSend = v[5] != 0; a.battTelemetry = v[6] != 0; a.battAlways = v[7] != 0; a.battMonitor = v[8] != 0;
    a.battSleepMv = (uint16_t)v[9]; a.telActive = v[10] != 0; a.telSend = v[11] != 0; a.tempCorrTenths = (int16_t)((int)v[12] - 1000);
    TDUI::markDirty();
}

// Theme as "preset,bg,bg2,bar,card,accent,text,dim,ok,warn,bad,gradient,radius,outline" (decimal).
WASM_EXPORT(sim_get_theme) void sim_get_theme() {
    const TdTheme& t = model.theme;
    const uint32_t v[14] = { t.preset, t.bg, t.bg2, t.bar, t.card, t.accent, t.text, t.dim, t.ok, t.warn, t.bad,
                             t.gradient ? 1u : 0u, t.radius, t.outline ? 1u : 0u };
    int n = 0;
    for (int k = 0; k < 14; k++) {
        char d[12]; int m = 0; uint32_t x = v[k];
        do { d[m++] = (char)('0' + x % 10); x /= 10; } while (x);
        if (k) strA[n++] = ',';
        while (m) strA[n++] = d[--m];
    }
    strA[n] = 0;
}

WASM_EXPORT(sim_set_theme) void sim_set_theme() {
    uint32_t v[14] = { 0 };
    int k = 0;
    for (const char* p = strA; *p && k < 14; p++) {
        if (*p == ',') k++;
        else if (*p >= '0' && *p <= '9') v[k] = v[k] * 10 + (uint32_t)(*p - '0');
    }
    if (k != 13) return;
    TdTheme& t = model.theme;
    t.valid = true; t.preset = (uint8_t)v[0]; t.bg = v[1]; t.bg2 = v[2]; t.bar = v[3]; t.card = v[4]; t.accent = v[5];
    t.text = v[6]; t.dim = v[7]; t.ok = v[8]; t.warn = v[9]; t.bad = v[10]; t.gradient = v[11] != 0; t.radius = (uint8_t)v[12]; t.outline = v[13] != 0;
    TDUI::markDirty();
}

WASM_EXPORT(sim_clear_shortcuts) void sim_clear_shortcuts() { model.nShortcuts = 0; TDUI::markDirty(); }

// strA = label, strB = "TO|text"
WASM_EXPORT(sim_add_shortcut) void sim_add_shortcut() {
    if (model.nShortcuts >= TD_MAX_SHORTCUTS) return;
    TdShortcut& s = model.shortcuts[model.nShortcuts++];
    copyStr(s.label, strA, sizeof(s.label));
    const char* p = field(strB, s.to, sizeof(s.to));
    copyStr(s.text, p, sizeof(s.text));
    TDUI::markDirty();
}

// strA <- label, strB <- "TO|text"
WASM_EXPORT(sim_get_shortcut) void sim_get_shortcut(int32_t i) {
    const TdShortcut& s = model.shortcuts[i];
    copyStr(strA, s.label, sizeof(strA));
    int n = append(strB, 0, sizeof(strB), s.to);
    n = append(strB, n, sizeof(strB), "|");
    append(strB, n, sizeof(strB), s.text);
}

WASM_EXPORT(sim_set_gps) void sim_set_gps(int32_t fix, int32_t sats, double lat, double lon, double altM, double speedKmh, double course) {
    model.gpsFix = fix != 0; model.sats = (uint8_t)sats;
    model.lat = lat; model.lon = lon; model.altM = (float)altM; model.speedKmh = (float)speedKmh; model.courseDeg = (float)course;
    TDUI::markDirty();
}

WASM_EXPORT(sim_set_time) void sim_set_time(int32_t valid, int32_t year, int32_t month, int32_t day, int32_t hh, int32_t mm, int32_t ss) {
    model.timeValid = valid != 0; model.year = (uint16_t)year; model.month = (uint8_t)month; model.day = (uint8_t)day;
    model.hh = (uint8_t)hh; model.mm = (uint8_t)mm; model.ss = (uint8_t)ss;
}

WASM_EXPORT(sim_set_radio) void sim_set_radio(uint32_t hz, int32_t sf, int32_t cr, uint32_t bw, int32_t power) {
    model.radioFreqHz = hz; model.radioSf = (uint8_t)sf; model.radioCr = (uint8_t)cr; model.radioBwHz = bw; model.radioPower = (int8_t)power;
    TDUI::markDirty();
}

WASM_EXPORT(sim_set_wx) void sim_set_wx(int32_t valid, double tempC, double hum, double hpa) {
    model.wxValid = valid != 0; model.tempC = (float)tempC; model.humidity = (float)hum; model.pressureHpa = (float)hpa;
    TDUI::markDirty();
}

WASM_EXPORT(sim_set_power) void sim_set_power(int32_t pct, double volts, int32_t charging, int32_t btConnected) {
    model.hasBattery = true; model.battPct = (uint8_t)pct; model.battV = (float)volts;
    model.charging = charging != 0; model.btConnected = btConnected != 0;
    TDUI::markDirty();
}

WASM_EXPORT(sim_set_beacon) void sim_set_beacon(int32_t nextS, int32_t smart, int32_t intervalS) {
    model.nextBeaconS = nextS; model.smartBeacon = smart != 0; model.beaconIntervalS = intervalS;
}

WASM_EXPORT(sim_get_setting) int32_t sim_get_setting(int32_t id) { return settingValue((uint8_t)id); }

WASM_EXPORT(sim_set_setting) void sim_set_setting(int32_t id, int32_t v) {
    TdSettings& s = model.settings;
    switch (id) {
        case TDS_BRIGHTNESS: s.brightness = (uint8_t)v; break;
        case TDS_TIMEOUT: s.screenTimeout = (uint8_t)v; break;
        case TDS_TURN180: s.turn180 = v != 0; break;
        case TDS_UNITS: s.imperial = v != 0; break;
        case TDS_KBLIGHT: s.kbLight = (uint8_t)v; break;
        case TDS_KBLEVEL: s.kbLevel = (uint8_t)v; break;
        case TDS_KBFLASH: s.kbFlashOnMsg = v != 0; break;
        case TDS_MSG_POPUP: s.msgPopup = v != 0; break;
        case TDS_LOCK_MSG: s.lockMsg = v != 0; break;
        case TDS_VOLUME: s.volume = (uint8_t)v; break;
        case TDS_SOUND_MSG: s.soundMsg = v != 0; break;
        case TDS_SOUND_TX: s.soundTx = v != 0; break;
        case TDS_SOUND_STATION: s.soundStation = v != 0; break;
        case TDS_SOUND_LOWBATT: s.soundLowBatt = v != 0; break;
        case TDS_BLUETOOTH: s.bluetooth = v != 0; break;
        case TDS_PROFILE: s.profile = (uint8_t)v; break;
        case TDS_THEME: s.theme = (uint8_t)v; break;
        case TDS_TIMEZONE: s.timeZone = (uint8_t)v; break;
        case TDS_LOCKVIEW: s.lockView = (uint8_t)v; break;
        case TDS_ALTUNIT: s.altFeet = v != 0; break;
        case TDS_TEMPUNIT: s.tempF = v != 0; break;
        case TDS_DIGI: s.digipeater = v != 0; break;
        case TDS_SOUNDSTYLE: s.soundStyle = (uint8_t)v; break;
        case TDS_STYLE_STATION: s.styleStation = (uint8_t)v; break;
        case TDS_STYLE_TX: s.styleTx = (uint8_t)v; break;
        case TDS_STYLE_LOWBATT: s.styleLowBatt = (uint8_t)v; break;
        case TDS_STYLE_UI: s.styleUi = (uint8_t)v; break;
        default: break;
    }
    TDUI::markDirty();
}

// ---------------------------------------------------------------- events
WASM_EXPORT(sim_ev_message) void sim_ev_message() { TDUI::onMessage(strA, strB); }      // strA = from, strB = text
WASM_EXPORT(sim_ev_outgoing) void sim_ev_outgoing(int32_t state) { TDUI::onOutgoingState(strA, (uint8_t)state); }
WASM_EXPORT(sim_ev_station) void sim_ev_station(int32_t distM, int32_t bearing, int32_t rssi, int32_t snr, int32_t symTable, int32_t symCode) {
    TDUI::onStationHeard(strA, distM, (int16_t)bearing, (int16_t)rssi, (int8_t)snr, strB, (char)symTable, (char)symCode);   // strA = call, strB = comment
}
WASM_EXPORT(sim_ev_beacon_sent) void sim_ev_beacon_sent() { TDUI::onBeaconSent(); }
WASM_EXPORT(sim_ev_tx) void sim_ev_tx(int32_t on) { TDUI::onTransmit(on != 0); }
WASM_EXPORT(sim_ev_msg_tx) void sim_ev_msg_tx(int32_t id) { char n[8]; int k = 0; if (id <= 0) id = 0; char r[8]; int j = 0; do { r[j++] = (char)('0' + id % 10); id /= 10; } while (id && j < 7); while (j) n[k++] = r[--j]; n[k] = 0; TDUI::onMessageTransmitted(strA, strB, n); }    // strA = to, strB = text
WASM_EXPORT(sim_ev_ack) void sim_ev_ack(int32_t id) { char n[8]; int k = 0; char r[8]; int j = 0; do { r[j++] = (char)('0' + id % 10); id /= 10; } while (id && j < 7); while (j) n[k++] = r[--j]; n[k] = 0; TDUI::onAck(strA, n, true); }
WASM_EXPORT(sim_ev_low_battery) void sim_ev_low_battery() { TDUI::onLowBattery(); }
WASM_EXPORT(sim_ev_gps_fix) void sim_ev_gps_fix(int32_t fix) { TDUI::onGpsFix(fix != 0); }
WASM_EXPORT(sim_ev_bluetooth) void sim_ev_bluetooth(int32_t c) { TDUI::onBluetooth(c != 0); }
