/* xDrip CGM - Pebble mobile app plugin (needs Pebble app 2.0+).
 *
 * Gives the Index agent (and watchfaces) the current glucose reading and lets it
 * snooze xDrip+ alerts, via the same local web server the watchapp uses.
 * Runs separately from pkjs/index.js and is cold-started for every request, so
 * nothing is kept in variables. localStorage IS shared with pkjs, which is how the
 * units setting applies here too.
 */

var URL_BASE = 'http://127.0.0.1:17580/sgv.json';
var STALE_SEC = 720;            // > 12 min, same as the watchapp
var SNOOZE_DEFAULT_MIN = 30;
var SNOOZE_MAX_MIN = 720;

var TREND_WORDS = {
  DoubleUp: 'rising fast', SingleUp: 'rising', FortyFiveUp: 'rising slowly', Flat: 'steady',
  FortyFiveDown: 'falling slowly', SingleDown: 'falling', DoubleDown: 'falling fast'
};

async function fetchRows(query) {
  var res = await fetch(URL_BASE + query);
  if (res.status !== 200) { throw new Error('xDrip+ web service returned HTTP ' + res.status); }
  return res.text();
}

async function readGlucose() {
  var rows = JSON.parse(await fetchRows('?count=2'));
  var latest = rows && rows[0];
  var sgv = latest ? parseInt(latest.sgv, 10) : 0;
  var date = latest ? parseInt(latest.date, 10) : 0;
  if (!(sgv > 0) || !(date > 0)) { throw new Error('xDrip+ has no glucose reading'); }
  var prev = rows[1] ? parseInt(rows[1].sgv, 10) : 0;
  var ageSec = Math.max(0, Math.round((Date.now() - date) / 1000));
  return {
    sgv: sgv,
    delta: prev > 0 ? sgv - prev : null,
    trend: TREND_WORDS[latest.direction] || null,
    date: date,
    ageSec: ageSec,
    stale: ageSec > STALE_SEC
  };
}

// mg/dL -> the unit chosen on the watchapp's settings page.
function display(mgdl) {
  if (localStorage.getItem('units') !== 'mmol') { return { value: mgdl, text: String(mgdl), unit: 'mg/dL' }; }
  var v = Math.sign(mgdl) * Math.round(Math.abs(mgdl) * 10 / 18) / 10;
  return { value: v, text: v.toFixed(1), unit: 'mmol/L' };
}

function signed(d) { return (d.value >= 0 ? '+' : '') + d.text; }

function describe(g) {
  var now = display(g.sgv);
  var mins = Math.floor(g.ageSec / 60);
  var parts = ['Glucose ' + now.text + ' ' + now.unit];
  if (g.trend) { parts.push(g.trend); }
  if (g.delta !== null) { parts.push('change ' + signed(display(g.delta))); }
  parts.push(mins < 1 ? 'read just now' : 'read ' + mins + ' min ago');
  var text = parts.join(', ') + '.';
  return g.stale ? 'STALE reading, do not treat as current. ' + text : text;
}

Pebble.registerSourceHandler(async function (request, respond) {
  try {
    var g = await readGlucose();
    var now = display(g.sgv);
    // A stale number is never offered as the value: consumers only see how old it is.
    var props = { updated: { timestamp: { value: Math.floor(g.date / 1000) } } };
    if (g.stale) {
      props.status = { shortText: { text: 'stale' }, longText: { text: describe(g) } };
    } else {
      props.value = {
        numericValue: { value: now.value, unit: now.unit },
        shortText: { text: now.text }
      };
      props.status = { shortText: { text: 'ok' }, longText: { text: describe(g) } };
      if (g.trend) { props.trend = { shortText: { text: g.trend } }; }
      if (g.delta !== null) {
        var d = display(g.delta);
        props.delta = { numericValue: { value: d.value, unit: d.unit }, shortText: { text: signed(d) } };
      }
    }
    respond.data({
      validUntilMs: Date.now() + 60000,
      instances: [{ instanceId: 'current', properties: props }]
    });
  } catch (e) {
    respond.error('UNKNOWN', e.message);
  }
});

async function snooze(args, respond) {
  var raw = args && args.minutes;
  var mins = raw === undefined || raw === null ? SNOOZE_DEFAULT_MIN : Number(raw);
  // Reject rather than clamp: silencing alerts for a length nobody asked for is worse than failing.
  if (!Number.isInteger(mins) || mins < 1 || mins > SNOOZE_MAX_MIN) {
    respond.error('INVALID_ARGS', 'minutes must be a whole number from 1 to ' + SNOOZE_MAX_MIN);
    return;
  }
  var body = await fetchRows('?count=1&tasker=snooze+' + mins);
  var m = /tasker_result"\s*:\s*"?([a-z ]+)/i.exec(body);
  if (m && !/ok|snooze|queued/i.test(m[1])) {
    respond.error('UNKNOWN', 'xDrip+ did not snooze: ' + m[1]);
    return;
  }
  respond.ok({
    text: m ? 'xDrip+ alerts snoozed for ' + mins + ' minutes.'
            : 'Sent a ' + mins + ' minute snooze, but xDrip+ did not confirm it. Check xDrip+.'
  });
}

Pebble.registerActionHandler(async function (request, respond) {
  try {
    if (request.action === 'get_glucose') {
      respond.ok({ text: describe(await readGlucose()) });
    } else if (request.action === 'snooze_alerts') {
      await snooze(request.args, respond);
    } else {
      respond.error('INVALID_ARGS', 'unknown action ' + request.action);
    }
  } catch (e) {
    respond.error('UNKNOWN', e.message);
  }
});
