import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { auditAiImageMetadata, checkImages } from '../src/index.js';
import { png, jpeg } from './fixtures.js';

test('clean header-only png: no metadata signals (not proof of human-made)', () => {
  const r = auditAiImageMetadata(png(800, 600));
  assert.equal(r.verdict, 'no-metadata-signals');
  assert.deepEqual(r.signals, []);
  assert.match(r.disclaimer, /does not prove/);
});

test('C2PA + trainedAlgorithmicMedia markers are strong signals', () => {
  const buf = Buffer.concat([
    jpeg(1200, 800),
    Buffer.from('<x:xmpmeta><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType></x:xmpmeta> c2pa manifest'),
  ]);
  const r = auditAiImageMetadata(buf);
  assert.equal(r.verdict, 'metadata-signals-found');
  const ids = r.signals.map(s => s.id);
  assert.ok(ids.includes('c2pa') && ids.includes('xmp-trained-algorithmic'));
});

test('stable-diffusion parameter block in PNG text is detected', () => {
  const buf = Buffer.concat([
    png(512, 512),
    Buffer.from('tEXtparameters\0a castle, Steps: 30, Sampler: Euler a, CFG scale: 7'),
  ]);
  const r = auditAiImageMetadata(buf);
  assert.equal(r.verdict, 'metadata-signals-found');
  assert.ok(r.signals.some(s => s.id === 'stable-diffusion-params'));
});

test('common generator dimensions alone are only a weak signal', () => {
  const r = auditAiImageMetadata(png(1024, 1024));
  assert.equal(r.verdict, 'weak-signals-only');
  assert.deepEqual(r.signals.map(s => s.id), ['common-generator-dimensions']);
});

test('checkImages aiAudit is opt-in and never affects ok', () => {
  const buf = Buffer.concat([png(1024, 1024), Buffer.from('tEXtSoftware\0Midjourney')]);
  const plain = checkImages([{ path: 'a.png', buffer: buf }]);
  assert.equal(plain.files[0].aiAudit, undefined);
  const audited = checkImages([{ path: 'a.png', buffer: buf }], { aiAudit: true });
  assert.equal(audited.ok, plain.ok);
  assert.equal(audited.files[0].aiAudit.verdict, 'metadata-signals-found');
});
