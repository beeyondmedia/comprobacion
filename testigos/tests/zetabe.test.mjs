import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoLayout, zetabeTitle, zetabeFontSize, statusBox } from '../js/ppt.js';

const site = { title: '29. CDMX_CARTELERA DIGITAL_Hamburgo', location: 'Hamburgo 49, Juárez', format: 'Cartelera Digital', city: 'CDMX', photos: [] };

test('Zetabé: barra con número, ciudad, formato y ubicación', () => {
  assert.equal(zetabeTitle(site), '29. CDMX CARTELERA DIGITAL - HAMBURGO 49, JUÁREZ');
  assert.equal(zetabeTitle({ title: 'Reforma 222', location: 'Reforma 222', photos: [] }), 'REFORMA 222');
});

test('Zetabé: letra de 36 pt que baja con textos largos', () => {
  assert.equal(zetabeFontSize('1. CDMX LANDMARK - REFORMA 222'), 36);
  assert.ok(zetabeFontSize('x'.repeat(150)) < 36);
  assert.ok(zetabeFontSize('x'.repeat(1000)) >= 16);
});

test('Zetabé: fotos 4:3 debajo de la barra, sin encimarse ni tocar el estatus', () => {
  const st = statusBox('zetabe');
  for (let n = 1; n <= 6; n++) {
    const boxes = photoLayout(n, 'zetabe');
    assert.equal(boxes.length, n);
    for (const b of boxes) {
      assert.ok(Math.abs(b.w / b.h - 4 / 3) < 1e-6);
      assert.ok(b.y >= 1.05 && b.x >= 0 && b.x + b.w <= 10 && b.y + b.h <= st.y, `n=${n}`);
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = boxes[i], c = boxes[j];
      assert.ok(a.x + a.w <= c.x + 1e-6 || c.x + c.w <= a.x + 1e-6 || a.y + a.h <= c.y + 1e-6 || c.y + c.h <= a.y + 1e-6, `n=${n} ${i}/${j}`);
    }
  }
});

test('Beeyond sigue igual', () => {
  assert.deepEqual(photoLayout(4), photoLayout(4, 'beeyond'));
  assert.equal(photoLayout(4)[0].x, 3492917 / 914400);
});
