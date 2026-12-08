'use strict';

/**
 * Latency measurement against a config's endpoint.
 *
 * WireGuard speaks UDP, so there is no TCP port to time. We ICMP-ping the
 * endpoint host instead: when a server blocks ICMP we report `null` rather
 * than inventing a number.
 */

const { execFile } = require('child_process');

function ping(host) {
  return new Promise((resolve) => {
    if (!host) return resolve(null);
    // -n 1 probe, -w 1000ms wait, -4 force IPv4 (dual-stack hosts otherwise
    // burn the whole budget on an unreachable v6 address).
    execFile('ping.exe', ['-n', '1', '-w', '1000', '-4', host], { windowsHide: true }, (err, stdout) => {
      if (err && !stdout) return resolve(null);
      const text = String(stdout || '');
      const m = text.match(/(\d+)\s*ms/i);
      if (m) return resolve(parseInt(m[1], 10));
      // "<1ms" is reported by Windows as time<1ms - the regex above catches
      // the 1, but make sure a timeout never slips through as 0.
      if (/timed out|unreachable|could not find/i.test(text)) return resolve(null);
      resolve(null);
    });
  });
}

module.exports = { ping };
