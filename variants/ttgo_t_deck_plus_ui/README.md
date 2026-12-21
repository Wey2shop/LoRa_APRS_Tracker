# T-Deck Plus touch UI (`ttgo_t_deck_plus_ui`)

A full-screen touch interface for the LilyGO T-Deck Plus, built on the standard CA2RXU tracker firmware. Radio, GPS, beaconing, messaging and all settings are the normal tracker code; only the screen and input handling are new. It uses the same partition table and `tracker_conf.json` as `ttgo_t_deck_plus`, so it can be installed as a firmware-only update over an existing T-Deck Plus install without losing your settings.

### On the real device

| | |
|:-:|:-:|
| ![Home on a T-Deck Plus](../../images/tdeck_ui/photo_home.jpg) | ![Friend Finder on a T-Deck Plus](../../images/tdeck_ui/photo_friend_finder.jpg) |
| ![Nearby on a T-Deck Plus](../../images/tdeck_ui/photo_nearby.jpg) | ![Settings on a T-Deck Plus](../../images/tdeck_ui/photo_settings.jpg) |

### Screens

The screenshots below are from the desktop simulator in `tools/tdeck_sim`, which runs the same UI code at the real 320×240 resolution.

| | |
|:-:|:-:|
| ![Home](../../images/tdeck_ui/home.png) | ![Lock screen](../../images/tdeck_ui/lock_screen.png) |
| **Home**: position, locator, speed/course, last station heard, beacon status | **Lock screen**: clock, widgets, new-message preview |
| ![Messages](../../images/tdeck_ui/messages.png) | ![Chat](../../images/tdeck_ui/chat_received.png) |
| **Messages**: conversations, hold a chat to delete it | **Chat**: sending, sent and received (acked) ticks |
| ![Transmitting](../../images/tdeck_ui/chat_transmitting.png) | ![New message](../../images/tdeck_ui/message_popup.png) |
| **TX indicator** beside the GPS icon while on air | **New message** pop-up (optional) |
| ![Nearby](../../images/tdeck_ui/near.png) | ![Friend Finder](../../images/tdeck_ui/friend_finder.png) |
| **Nearby** stations with APRS symbols, distance and bearing | **Friend Finder** radar and heading to a station |
| ![Alerts](../../images/tdeck_ui/alerts.png) | ![Quick messages](../../images/tdeck_ui/quick_messages.png) |
| **Alerts**: open one to jump to it, or clear all | **Quick messages**: editable shortcuts (APRSThursday, WX, email) |
| ![Settings](../../images/tdeck_ui/setup.png) | ![Theme editor](../../images/tdeck_ui/theme_editor.png) |
| **Settings** on the device (display, units, sounds, profiles, radio) | **Theme editor** with presets and custom colours |

### Themes

Nine built-in presets (Sky is the default), each editable. A few of them on the Home screen:

| | |
|:-:|:-:|
| ![Midnight](../../images/tdeck_ui/theme_midnight.png) | ![Daylight](../../images/tdeck_ui/theme_daylight.png) |
| **Midnight** | **Daylight** |
| ![Amber](../../images/tdeck_ui/theme_amber.png) | ![Violet](../../images/tdeck_ui/theme_violet.png) |
| **Amber** | **Violet** |

## Notes

- Pin-driving options (TX/message LED, buzzer, flashlight, PTT) are not offered on this board and are forced off, including from the web setup page, because those GPIOs are used by the T-Deck Plus hardware.
- Sounds play through the T-Deck Plus speaker (I2S pins 5/6/7).
- UI preferences are kept in `/tdeck_ui.bin` on SPIFFS, separate from `tracker_conf.json`.
- Fonts: Montserrat (SIL OFL 1.1, see [src/tdeck_ui/licenses](../../src/tdeck_ui/licenses/README.md)). APRS symbols: [hessu/aprs-symbols](https://github.com/hessu/aprs-symbols) (see the same folder).

UI by M7USD, firmware by CA2RXU.
