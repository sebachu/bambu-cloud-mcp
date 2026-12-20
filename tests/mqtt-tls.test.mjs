import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mqttTlsOptions } from '../dist/mqtt-client.js';

test('explicit printer CA requires a verified chain and the configured certificate identity', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bambu-mqtt-ca-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'ca.pem');
  fs.writeFileSync(file, 'fixture CA');
  const opts = mqttTlsOptions('printer-serial', file);
  assert.equal(opts.rejectUnauthorized, true);
  assert.equal(opts.ca.toString(), 'fixture CA');
  assert.equal(opts.checkServerIdentity('192.0.2.1', { subject: { CN: 'printer-serial' } }), undefined);
  assert.match(opts.checkServerIdentity('192.0.2.1', { subject: { CN: 'wrong-serial' } }).message, /identity/);
  assert.throws(() => mqttTlsOptions('printer-serial', file + '.missing'), /ENOENT/);
});
