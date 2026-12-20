# Development guide

## Project and scope

This repository is a fork of `Piotr-Grochowski/eu.blebox`, a Homey SDK v3 app for
BleBox devices over local HTTP, mDNS-SD, polling, and action webhooks. It includes
upstream through `716f400897efbdedcf1fdfe7dd02f1b4bfa1aa04` (4.4.0, 2026-12-11)
and preserves the fork's airSensor AQI/kick features. The fork version is 4.4.2,
with 50 drivers. Runtime code is CommonJS JavaScript.

Keep changes focused. Follow `CONTRIBUTING.md`, preserve local formatting, and
avoid broad automatic lint fixes. Preserve paired-device identity, driver IDs,
capability IDs, setting IDs, and Flow card IDs across updates. Existing installed
fork devices must upgrade in place, without deletion or pairing.

## Where to work

| Location | Responsibility |
| --- | --- |
| `app.js` | Startup and shared Flow action listeners that delegate to devices. |
| `api.js` | Incoming action webhooks, including buttons, water/rain sensors, switches, and input sensors. |
| `lib/util.js` | HTTP helpers, response parsing, authentication, and request timeouts. |
| `lib/bleboxapi.js` | BleBox protocol methods and firmware/API-level endpoint selection. |
| `lib/bleboxdriver_v2.js` | mDNS-SD/manual IP pairing and polling/action integration choices; configure subclasses through `onInitAddOn()`. |
| `lib/bleboxdevice.js` | Shared initialization, discovery handling, availability, metadata refresh, and polling. |
| `lib/bleboxdriver.js`, `lib/bleboxmdnsdevice.js` | Legacy discovery/polling, still used by some drivers. |
| `lib/switchboxdriver.js`, `lib/switchboxdevice.js` | Shared switchBox behavior. |
| `lib/bleboxinputsensordevice.js` | Shared input sensor behavior. |
| `drivers/<driver>/` | Device-specific code, Compose definitions, pairing UI, and assets. |
| `.homeycompose/` | App metadata, discovery, custom capabilities, shared Flow definitions, and pairing templates. |
| `locales/en.json` | Translations, including pairing UI strings. |
| `test/airsensor.test.js` | Upgrade, scheduling, recovery, pairing, API, and manifest regression tests. |
| `README.md`, `.homeychangelog.json` | Features, upgrade behavior, and release history. |

Inspect a driver's imports before changing it: multiple generations of base
classes coexist. Prefer the v2 pairing pattern for new drivers where appropriate;
do not migrate unrelated existing drivers in a small fix.

## Manifest and compatibility rules

- Root `app.json` is generated and tracked. Edit `.homeycompose/app.json`, driver
  Compose files, or relevant shared definitions, then regenerate with the Homey
  CLI. Review generated changes for unintended differences.
- Driver settings now live in `drivers/<driver>/driver.settings.compose.json`.
  Homey Compose replaces inline `driver.compose.json` settings with that file's
  contents. The airSensor kick settings must remain in the separate settings file.
- Pairing HTML exists in individual driver directories and in
  `.homeycompose/drivers/pair/add_blebox_device/index.html`. Inspect the active
  file and shared template before editing; do not assume copies are identical.
- Preserve the v2 pairing events: `SetData`, `methodChanged`, `ipChanged`,
  `actionsChanged`, `pollingChanged`, `intervalChanged`, and `list_devices`.
- `poll_interval` is in milliseconds. `polling_enabled` and `webhooks_enabled`
  use `'Yes'`/`'No'` strings. `use_kick` is a boolean; `delay_after_kick` is seconds.
- Preserve paired-device data. Discovery pairing uses `currDevice.id`; manual IP
  pairing uses `'bbx-' + result.id`. App ID remains `eu.blebox`, airSensor driver
  ID remains `airsensor`, and its class remains `sensor`.
- Paths and driver IDs are case-sensitive. Retain `rollerGate` and `doorBox_v2`.
  Upstream 4.4.0's committed generated manifest lowercases `rollergate`; Compose
  regeneration from the tracked `rollerGate` directory restores the fork's ID.
- Adding a capability to Compose does not upgrade already paired devices. Use an
  awaited `hasCapability()`/`addCapability()` migration before polling. Do not
  remove and re-add capabilities as a migration: preserve existing Flow bindings.
- Preserve older firmware branches and response shapes. `getDeviceState()` tries
  `/api/device/state`, then `/info`, and unwraps a `device` property when present.
  Put endpoint selection in `bleboxapi.js`.
- Flow changes may involve app listeners, device methods, driver Flow Compose
  files, and shared definitions. Check each affected layer.
- Keep versions aligned in `.homeycompose/app.json`, generated `app.json`,
  `package.json`, and both root version fields in `package-lock.json`. The
  development typings/tsconfig do not establish the Homey runtime's Node version.

## Original fork change

<u>Commit `2a366233e59d52df7b71c60bc0b1b71ed5b8e954` (`2a36623`, 2025-08-31):
“air quality capability added; kick action before state reading from air sensor”.</u>

The commit added `measure_aqi` from `result.air.airQualityLevel`, kept the three
PM capabilities, introduced optional GET `/s/kick` with a measurement delay, and
implemented alternating state/kick phases in the shared base class. It also fixed
`rollerGate` casing in generated `app.json` and updated lockfile version metadata.

The upstream sync preserves those features while replacing the original shared
kick scheduler with small hooks in upstream's newer polling implementation.
The original early-resolving kick promise, missing AQI migration, cached interval,
and zero-delay fallback problems are corrected. Preserve the fixes below when
syncing future upstream changes.

## Current airSensor behavior

- `status_led` is a boolean toggle migrated in place before polling. It reads
  `settings.statusLed.enabled` from `/api/settings/state` and writes only that flag
  as `0`/`1` through `/api/settings/set`. Reads and writes are serialized; missing
  write acknowledgements require a settings readback. LED refresh failures retain
  the previous state and do not interrupt measurements or advance the kick phase.
  Refresh runs with state measurements, or once at startup if polling is disabled.

- `onBleBoxInit()` adds `measure_aqi` only if missing. It fills only absent/null
  kick settings with `use_kick = true` and `delay_after_kick = 65`, retaining saved
  values including explicit `false` and `0`. It does not replace device data,
  existing capabilities, address, or polling configuration.
- State reads update `measure_pm25`, `measure_pm1`, `measure_pm10`, and
  `measure_aqi`. AQI still copies the device's numeric `airQualityLevel` directly;
  there is no AQI conversion. Missing/nonnumeric readings retain previous values.
  Malformed state and request/capability failures propagate to the polling loop.
- `airSensorGetKick()` returns the actual HTTP request promise. State reads use
  `/state`, or `/api/air/state` for API level `20191112`. Kick is separate from
  webhook integration; airSensor pairing keeps `driverActions = false`.
- `BleBoxDevice.pollBleBoxCycle()` normally calls `pollBleBox()` and returns
  `true`. A cycle returning `false` skips `last_poll`. `getPollDelay()` normally
  returns the positive polling interval, falling back to 1000 ms.
- Only airSensor overrides these hooks for kick scheduling. Keep upstream's
  discovery/reachability checks, metadata comparisons, exception recovery, and
  throttled `last_poll` writes. Ordinary drivers must retain upstream behavior.
- The first state read is immediate. With kick enabled, successful phases are:

  ```text
  read -> wait before kick -> await GET /s/kick -> measurement wait -> read
  ```

  For interval `P` ms and kick delay `D` ms, wait before kick is `P - D` when
  positive, otherwise 60000 ms. The measurement wait is `D`, including zero.
  Defaults therefore retain approximately 125 seconds between reads, plus request
  time. Changing this cadence requires an explicit behavior change.
- A failed kick remains in the kick phase for retry. A kick never advances
  `last_poll`. Successful state reads use upstream's once-per-minute timestamp
  throttle. Disabling kick restores ordinary polling; changing the setting resets
  the phase. Timing changes apply to subsequent waits, without waking an existing
  wait or creating another polling loop.
- Deletion stops future polling and guards against commands after an in-flight
  metadata request. As in upstream, pending waits are not actively cancelled.

## Development and verification

- Install the lockfile with `npm ci`. `homey` is provided by Homey's runtime;
  do not add it as a regular application dependency.
- Run `npm test` on Node 18 or newer. Tests use Node's test runner with mocked
  Homey, HTTP API, and timers; they do not contact a Homey or wait real minutes.
  `node test/airsensor.test.js` also runs the suite without worker isolation.
- Cover existing fork and older paired-device upgrades, idempotent migrations,
  saved false/zero settings, kick enabled/disabled, interval above/at/below delay,
  request failures, offline recovery, setting changes, deletion, and an unrelated
  polling driver. Verify both discovery and manual-IP pairing identities.
- Run `npm run lint`. Inherited upstream violations remain; compare changed code
  against upstream instead of applying broad fixes. The rewritten airSensor code
  and tests should lint cleanly. Test-specific ESLint rules account for Node's
  test runner and the multiple mock classes in one fixture file.
- Run `homey app validate --level debug` to regenerate the manifest and check
  development packaging. Review `git diff` afterward. Also check `git diff --check`.
- For a persistent Homey test use `homey app install` to update the installed fork
  with the same app ID. Do not uninstall the existing app or delete its airSensor
  device as an upgrade step. Verify the same device tile, retained settings,
  working PM/AQI Flows, and fresh readings after kick. Hardware verification is
  separate from mocked tests and CLI validation.
