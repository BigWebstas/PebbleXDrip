# PebbleXDrip

A Pebble quick-launch app that shows your xDrip+ CGM data — number, trend,
delta and a 2-hour graph. It is **not** a watchface, so you can run any
watchface and still get a glucose glance on demand.

![screenshot](docs/watch.png)

## Install

Download the `.pbw` from [Releases](../../releases) and open it with the
Pebble app, or:

    pebble install --phone <phone-ip> pebblexdrip-1.2.0.pbw

Then:

1. **xDrip+** → Settings → Inter-app settings → enable **xDrip Web Service**.
2. **Pebble app** → your watch → Quick Launch → bind a button to
   **xDrip CGM**. Long-press it from any watchface to open the app.

## Index agent plugin

The same `.pbw` is also a plugin for the Pebble mobile app (2.0 or later), so
the Index agent can use xDrip+ data:

- **"What's my glucose?"** — reading, trend, change and age. A reading older
  than 12 minutes is flagged as stale.
- **"Snooze my glucose alerts for an hour"** — 1 to 720 minutes, 30 if you
  give no length.
- **Data source** `health/glucose` — `value`, `delta`, `trend`, `status`,
  `updated`, readable by Index and by watchfaces that use plugins.

Allow the **Local Network** permission when the Pebble app asks; both the
plugin and the watch app need it to reach xDrip+. Units follow the app's
settings.

The snooze runs without a confirmation step, so a misheard request can silence
alerts. If you would rather confirm each one, add
`"requiresConfirmation": true` to `snooze_alerts` in `pebblexdrip/package.json`.

## How it works

```
xDrip+  --local web server-->  PebbleKit JS (phone)  --AppMessage-->  app
        http://127.0.0.1:17580/sgv.json
```

The phone JS polls xDrip+'s local Nightscout-style endpoint and sends the
reading to the watch. The app refreshes on launch, on SELECT, and once a
minute while open.

xDrip+'s own glucose notification still mirrors to the watch under any
watchface, so that covers passive glances.

## Display

- **Number** — mg/dL. Green in range, red low, yellow high, grey when stale.
- **Arrow** — xDrip trend.
- **Line** — signed delta and minutes since the reading.
- **Graph** — last ~2 h. Dots are coloured by value on the same scale as
  the number. The lighter band is the 70–180 target range.
- **Snooze** — hold a button to snooze xDrip+ alerts. The button picks the
  duration: **UP = 30 min**, **SELECT = 90 min**, **DOWN = 12 h**. The banner
  confirms the length ("snoozed 90m").

## Build from source

Needs Pebble SDK 4.44 or later.

    cd pebblexdrip
    pebble build
    pebble install --phone <phone-ip>

Targets: basalt, chalk, diorite. Units: mg/dL or mmol/L.
