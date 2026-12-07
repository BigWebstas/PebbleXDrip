/* xDrip CGM - PebbleKit JS side.
 *
 * Pulls glucose from the xDrip+ local web server (Nightscout-style API).
 * Enable it in xDrip+:
 *   Settings > Inter-app settings > "xDrip Web Service" (ON)
 * Default bind is http://127.0.0.1:17580 on the phone itself.
 */

var BASE = 'http://127.0.0.1:17580';
var HISTORY_MAX = 24;

// Nightscout "direction" string -> trend arrow code (1..7), matches xDrip.
var DIRECTION_TREND = {
  DoubleUp: 1, SingleUp: 2, FortyFiveUp: 3, Flat: 4,
  FortyFiveDown: 5, SingleDown: 6, DoubleDown: 7
};

// Display unit, chosen on the settings page. Data stays mg/dL on the wire; the watch converts.
var UNITS_KEY = 'units';
function getUnits() {
  try { return localStorage.getItem(UNITS_KEY) === 'mmol' ? 'mmol' : 'mgdl'; }
  catch (e) { return 'mgdl'; }
}

function clampByte(n) {
  n = Math.round(n / 2);          // 0..510 mg/dL -> one byte, 2 mg/dL resolution
  if (n < 0) n = 0;
  if (n > 255) n = 255;
  return n;
}

function sendError(code) {
  console.log('xdrip: error ' + code);
  Pebble.sendAppMessage({ ERR: code });
}

// AppMessage has no queue on the watch, so send one merged message per request.
// `snoozeMin` is the snooze length in minutes (0 = plain refresh); the watch picks
// it from which button was held.
function fetchBG(snoozeMin) {
  var req = new XMLHttpRequest();
  // "snooze N" snoozes all active xDrip+ alerts for N minutes (works with no alert
  // playing), and the same call still returns the latest readings, so we snooze +
  // refresh in one trip. "+" is decoded to a space by xDrip's query parser.
  var url = BASE + '/sgv.json?count=' + HISTORY_MAX +
            (snoozeMin ? '&tasker=snooze+' + snoozeMin : '');
  req.open('GET', url, true);
  req.timeout = 8000;

  req.onload = function () {
    console.log('xdrip: HTTP ' + req.status + ' len=' + req.responseText.length);
    if (req.status !== 200) {
      if (snoozeMin) { Pebble.sendAppMessage({ SNOOZED: 0 }); }
      sendError(req.status || 1);
      return;
    }

    var msg = {};
    if (snoozeMin) {
      // tasker_result is in the first record; absent field => older build, assume ok.
      var m = /tasker_result"\s*:\s*"?([a-z ]+)/i.exec(req.responseText);
      var ok = (!m || /ok|snooze|queued/i.test(m[1]));
      msg.SNOOZED = ok ? snoozeMin : 0;   // echo the minutes back so the watch can show them
      console.log('xdrip: snooze result ' + (m ? m[1] : 'n/a') + ' -> ' + msg.SNOOZED);
    }

    var rows;
    try { rows = JSON.parse(req.responseText); }
    catch (e) {
      if (snoozeMin) { Pebble.sendAppMessage(msg); } else { sendError(2); }
      return;
    }
    if (!rows || !rows.length) {
      if (snoozeMin) { Pebble.sendAppMessage(msg); } else { sendError(3); }
      return;
    }

    // Nightscout entries are newest-first.
    var latest = rows[0];
    var sgv = parseInt(latest.sgv, 10) || 0;

    var trend = parseInt(latest.trend, 10);
    if (!trend || trend < 1 || trend > 7) {
      trend = DIRECTION_TREND[latest.direction] || 0;
    }

    var delta = 0;
    if (rows.length > 1) {
      delta = sgv - (parseInt(rows[1].sgv, 10) || sgv);
    }

    var ageMs = Date.now() - (parseInt(latest.date, 10) || Date.now());
    var age = Math.max(0, Math.round(ageMs / 1000));

    var hist = [];
    for (var i = Math.min(rows.length, HISTORY_MAX) - 1; i >= 0; i--) {
      hist.push(clampByte(parseInt(rows[i].sgv, 10) || 0));
    }

    console.log('xdrip: sgv=' + sgv + ' delta=' + delta + ' trend=' + trend +
                ' age=' + age + ' hist=' + hist.length);
    msg.UNITS = getUnits() === 'mmol' ? 1 : 0;
    msg.SGV = sgv;
    msg.DELTA = delta;
    msg.TREND = trend;
    msg.AGE = age;
    msg.HIST_COUNT = hist.length;
    msg.HISTORY = hist;
    Pebble.sendAppMessage(msg);
  };

  req.ontimeout = function () {
    if (snoozeMin) { Pebble.sendAppMessage({ SNOOZED: 0 }); }
    sendError(4);
  };
  req.onerror = function () {
    if (snoozeMin) { Pebble.sendAppMessage({ SNOOZED: 0 }); }
    sendError(5);
  };
  req.send();
}

Pebble.addEventListener('ready', function () { fetchBG(0); });
// The watch sends SNOOZE:<minutes> for a snooze, or any other message to ask for a
// plain refresh.
Pebble.addEventListener('appmessage', function (e) {
  var mins = (e.payload && parseInt(e.payload.SNOOZE, 10)) || 0;
  fetchBG(mins > 0 ? mins : 0);
});

// Settings page (opened from the app's gear in the Pebble phone app). Self-contained
// data: URL so there is nothing to host; the choice comes back in the close URL.
Pebble.addEventListener('showConfiguration', function () {
  var cur = getUnits();
  var html = '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="dark">' +
    '<body style="font-family:sans-serif;margin:0;padding:24px;background:#121212;color:#fff"><h2>xDrip CGM</h2>' +
    '<p>Glucose units</p>' +
    '<label><input type="radio" name="u" value="mgdl"' + (cur === 'mgdl' ? ' checked' : '') + '> mg/dL</label><br>' +
    '<label><input type="radio" name="u" value="mmol"' + (cur === 'mmol' ? ' checked' : '') + '> mmol/L</label><br><br>' +
    '<button style="font-size:1.2em;padding:8px 24px;background:#333;color:#fff;border:1px solid #777;border-radius:6px" onclick="location.href=\'pebblejs://close#\'+' +
    'encodeURIComponent(JSON.stringify({units:document.querySelector(\'input:checked\').value}))">Save</button>';
  Pebble.openURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
});

Pebble.addEventListener('webviewclosed', function (e) {
  if (!e.response) { return; }
  try {
    var units = JSON.parse(decodeURIComponent(e.response)).units;
    localStorage.setItem(UNITS_KEY, units === 'mmol' ? 'mmol' : 'mgdl');
  } catch (err) { return; }
  fetchBG(0);
});
