const canvas = document.querySelector('#canvas');
const ctx = canvas.getContext('2d');

let image; 
let depthBuffer; 
let drawnPixelsCount = 0; 

// --- 1. МАТЕМАТИКА 4x4 ---
function translation3D(tx, ty, tz) {
  return [
    [1, 0, 0, tx],
    [0, 1, 0, ty],
    [0, 0, 1, tz],
    [0, 0, 0, 1]
  ];
}

function scaling3D(sx, sy, sz) {
  return [
    [sx, 0, 0, 0],
    [0, sy, 0, 0],
    [0, 0, sz, 0],
    [0, 0, 0, 1]
  ];
}

function rotationX(degrees) {
  const rad = degrees * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return [
    [1, 0, 0, 0],
    [0, c, -s, 0],
    [0, s, c, 0],
    [0, 0, 0, 1]
  ];
}

function rotationY(degrees) {
  const rad = degrees * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return [
    [c, 0, s, 0],
    [0, 1, 0, 0],
    [-s, 0, c, 0],
    [0, 0, 0, 1]
  ];
}

function rotationZ(degrees) {
  const rad = degrees * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return [
    [c, -s, 0, 0],
    [s, c, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1]
  ];
}

function multiply4(a, b) {
  const res = [[0,0,0,0], [0,0,0,0], [0,0,0,0], [0,0,0,0]];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      for (let k = 0; k < 4; k++) {
        res[i][j] += a[i][k] * b[k][j];
      }
    }
  }
  return res;
}

function transform3D(m, p) {
  const v = [p.x, p.y, p.z, 1];
  const r = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      r[i] += m[i][j] * v[j];
    }
  }
  // Возвращаем только x, y, z (w нам пока не нужен, так как перспектива делается отдельно)
  return { x: r[0], y: r[1], z: r[2] };
}

// --- 2. ГЕОМЕТРИЯ ---
const MODELS = {
  cube: {
    vertices: [
      { x: -1, y: -1, z: -1 }, { x: 1, y: -1, z: -1 }, // 0, 1
      { x: 1, y: 1, z: -1 },   { x: -1, y: 1, z: -1 }, // 2, 3
      { x: -1, y: -1, z: 1 },  { x: 1, y: -1, z: 1 },  // 4, 5
      { x: 1, y: 1, z: 1 },    { x: -1, y: 1, z: 1 }   // 6, 7
    ],
    edges: [
      [0,1], [1,2], [2,3], [3,0], // Задняя грань
      [4,5], [5,6], [6,7], [7,4], // Передняя грань
      [0,4], [1,5], [2,6], [3,7]  // Соединения
    ],
    triangles: [
      [0, 3, 2], [0, 2, 1], // Задняя грань
      [4, 5, 6], [4, 6, 7], // Передняя грань
      [0, 1, 5], [0, 5, 4], // Нижняя
      [3, 7, 6], [3, 6, 2], // Верхняя
      [0, 4, 7], [0, 7, 3], // Левая
      [1, 2, 6], [1, 6, 5]  // Правая
    ]
  },
  pyramid: {
    vertices: [
      { x: -1, y: -1, z: -1 }, { x: 1, y: -1, z: -1 }, // 0, 1 (основание)
      { x: 1, y: -1, z: 1 },   { x: -1, y: -1, z: 1 }, // 2, 3 (основание)
      { x: 0, y: 1, z: 0 }                             // 4 (вершина)
    ],
    edges: [
      [0,1], [1,2], [2,3], [3,0], // Основание
      [0,4], [1,4], [2,4], [3,4]  // Ребра к вершине
    ],
    triangles: [
      [0, 3, 2], [0, 2, 1], // Основание
      [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4] // Боковые грани
    ]
  }
};

const CUBE_QUADS = [
  [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]
];
MODELS.cube.triangles = CUBE_QUADS.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);

const PYR_QUADS = [ [0, 3, 2, 1] ];
MODELS.pyramid.triangles = [
  ...PYR_QUADS.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]),
  [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]
];

// --- 3. ПРОЕКЦИИ ---
const NEAR = 0.1; // Ближняя плоскость

function clipEdgeNear(a, b) {
  const inA = a.z >= NEAR;
  const inB = b.z >= NEAR;

  if (!inA && !inB) return null; // Оба за плоскостью
  if (inA && inB) return [a, b]; // Оба перед плоскостью

  // Один за, один перед — ищем пересечение
  const t = (NEAR - a.z) / (b.z - a.z);
  const cut = {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    z: NEAR
  };
  return inA ? [a, cut] : [cut, b];
}

function projectOrtho(p) {
  const scale = 100; // Увеличиваем для наглядности
  return {
    x: canvas.width / 2 + p.x * scale,
    y: canvas.height / 2 - p.y * scale // Y на Canvas идет вниз
  };
}

function projectPerspective(p, focal) {
  if (p.z < NEAR) return null;
  return {
    x: canvas.width / 2 + focal * p.x / p.z,
    y: canvas.height / 2 - focal * p.y / p.z
  };
}

// --- 4. ОТРИСОВКА ---
let playing = true;
let angleY = 0;
let lastTime = 0;

function drawScene() {
  const width = canvas.width;
  const height = canvas.height;
  const modelType = document.querySelector('#model-select').value;
  const projType = document.querySelector('#proj-select').value;
  const renderMode = document.querySelector('#renderMode').value;
  const perspective = projType === 'persp';
  
  const rx = Number(document.querySelector('#rx').value);
  const ry = Number(document.querySelector('#ry').value) + angleY;
  const rz = Number(document.querySelector('#rz').value);
  const scale = Number(document.querySelector('#scale').value);
  const tz = Number(document.querySelector('#tz').value);
  const focal = Number(document.querySelector('#focal').value);

  // Собираем матрицу M
  let M = multiply4(translation3D(0, 0, tz), rotationZ(rz));
  M = multiply4(M, rotationY(ry));
  M = multiply4(M, rotationX(rx));
  M = multiply4(M, scaling3D(scale, scale, scale));

  const geom = {
    vertices: [
      { x: -3, y: -3, z: 0 }, { x: 3, y: -3, z: 0 }, { x: 0, y: 3, z: 0 }, // Треугольник 1 (внутри)
      { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 2, y: 0, z: 0 },     // Треугольник 2 (вырожденный, на одной линии)
      { x: -10, y: -10, z: 0 }, { x: 10, y: -10, z: 0 }, { x: 0, y: 10, z: 0 }, // Треугольник 3 (выходит за края)
      // Два перекрывающихся треугольника (красный ближе, зеленый дальше)
      { x: -2, y: -2, z: 2 }, { x: 2, y: -2, z: 2 }, { x: 0, y: 2, z: 2 }, // Треугольник 4 (ближе)
      { x: -2, y: -2, z: 5 }, { x: 2, y: -2, z: 5 }, { x: 0, y: 2, z: 5 }  // Треугольник 5 (дальше)
    ],
    triangles: [
      [0, 1, 2], // 1
      [3, 4, 5], // 2
      [6, 7, 8], // 3
      [9, 10, 11], // 4
      [12, 13, 14] // 5
    ],
    edges: [] // Чтобы каркас не мешал
  };
  const transformed = geom.vertices.map(v => transform3D(M, v));

  // === РЕЖИМ КАРКАСА ===
  if (renderMode === 'wireframe') {
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;

    for (const [i, j] of geom.edges) {
      const clipped = clipEdgeNear(transformed[i], transformed[j]);
      if (!clipped) continue;
      const [a, b] = clipped;
      
      let pa, pb;
      if (perspective) {
        pa = projectPerspective(a, focal); pb = projectPerspective(b, focal);
      } else {
        pa = projectOrtho(a); pb = projectOrtho(b);
      }

      if (pa && pb) {
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
    }
    document.querySelector('#tri-count').textContent = '0 (Каркас)';
    document.querySelector('#pixel-count').textContent = '0';
    updateUI(geom.vertices[0], transformed[0], projType, focal, M);
    return; 
  }

  // === РЕЖИМ ЗАКРАСКИ ===
  // 1. Инициализация буферов
  if (!image) image = ctx.createImageData(width, height);
  depthBuffer = new Float64Array(width * height).fill(Infinity);
  drawnPixelsCount = 0;
  
  // Заливаем фон белым
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255; data[i+1] = 255; data[i+2] = 255; data[i+3] = 255;
  }

  const color1 = hexToRgb(document.querySelector('#color1').value);
  const color2 = hexToRgb(document.querySelector('#color2').value);
  let triCount = 0;

  // 2. Проходим по всем треугольникам
  for (let t = 0; t < geom.triangles.length; t++) {
    const [i1, i2, i3] = geom.triangles[t];
    let poly3D = [transformed[i1], transformed[i2], transformed[i3]];

    // 3. Отсечение по Near
    poly3D = clipPolygonNear(poly3D, NEAR);
    if (poly3D.length < 3) continue; // Полностью отсекся

    // 4. Триангуляция (если получился четырехугольник)
    const tris = triangulateFan(poly3D);

    // 5. Проекция и растеризация
    for (const tri of tris) {
      triCount++;
      // Проецируем 3D вершины в 2D, сохраняя Z
      const projected = tri.map(p => {
        let screen;
        if (perspective) {
          screen = projectPerspective(p, focal);
        } else {
          screen = projectOrtho(p);
        }
        return { x: screen.x, y: screen.y, z: p.z };
      });

      // Выбираем цвет (четные треугольники - цвет 1, нечетные - цвет 2)
      let color;
      if (t === 0) color = [255, 0, 0];       // Тест 1: Внутри (Красный)
      else if (t === 1) color = [0, 0, 0];    // Тест 2: Вырожденный (Черный, но он не нарисуется)
      else if (t === 2) color = [0, 0, 255];  // Тест 3: Выходит за края (Синий)
      else if (t === 3) color = [255, 0, 255];// Тест 4: Ближний (Розовый)
      else color = [0, 255, 0];               // Тест 4: Дальний (Зеленый)
      rasterTriangle(projected[0], projected[1], projected[2], color, perspective);
    }
  }

  // 6. Вывод на экран
  ctx.putImageData(image, 0, 0);

  // 7. Обновление диагностики
  document.querySelector('#tri-count').textContent = triCount;
  document.querySelector('#pixel-count').textContent = drawnPixelsCount;
  updateUI(geom.vertices[0], transformed[0], projType, focal, M);
}

// Вспомогательная функция для конвертации HEX в RGB
function hexToRgb(hex) {
  const bigint = parseInt(hex.slice(1), 16);
  return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
}

function updateUI(vOrig, vTrans, projType, focal, M) {
  document.querySelector('#v-orig').innerHTML = `<td>Исходная</td><td>${vOrig.x.toFixed(2)}</td><td>${vOrig.y.toFixed(2)}</td><td>${vOrig.z.toFixed(2)}</td>`;
  document.querySelector('#v-trans').innerHTML = `<td>После матрицы</td><td>${vTrans.x.toFixed(2)}</td><td>${vTrans.y.toFixed(2)}</td><td>${vTrans.z.toFixed(2)}</td>`;
  
  const proj = projType === 'ortho' ? projectOrtho(vTrans) : projectPerspective(vTrans, focal);
  if (proj) {
    document.querySelector('#v-screen').innerHTML = `<td>Экранная</td><td>${proj.x.toFixed(2)}</td><td>${proj.y.toFixed(2)}</td><td>-</td>`;
  } else {
    document.querySelector('#v-screen').innerHTML = `<td>Экранная</td><td colspan="3">Невидима</td>`;
  }

  // Вывод матрицы
  let html = '<table>';
  for (let i = 0; i < 4; i++) {
    html += '<tr>';
    for (let j = 0; j < 4; j++) {
      html += `<td>${M[i][j].toFixed(2)}</td>`;
    }
    html += '</tr>';
  }
  html += '</table>';
  document.querySelector('#matrix-display').innerHTML = html;
}

// --- 5. АНИМАЦИЯ И СОБЫТИЯ ---
function animate(timestamp) {
  if (lastTime !== 0 && playing) {
    const dt = (timestamp - lastTime) / 1000;
    angleY += 30 * dt; // 30 градусов в секунду
  }
  lastTime = timestamp;
  drawScene();
  requestAnimationFrame(animate);
}

// Перерисовка при любом изменении полей
document.querySelectorAll('input, select').forEach(el => {
  el.addEventListener('input', drawScene);
});

document.querySelector('#playBtn').addEventListener('click', (e) => {
  playing = !playing;
  e.target.textContent = playing ? 'Пауза' : 'Запуск';
});

document.querySelector('#resetBtn').addEventListener('click', () => {
  document.querySelector('#rx').value = 0;
  document.querySelector('#ry').value = 0;
  document.querySelector('#rz').value = 0;
  document.querySelector('#scale').value = 1;
  document.querySelector('#tz').value = 5;
  document.querySelector('#focal').value = 300;
  document.querySelector('#model-select').value = 'cube';
  document.querySelector('#proj-select').value = 'persp';
  document.querySelector('#renderMode').value = 'solid';
  document.querySelector('#color1').value = '#e6194b';
  document.querySelector('#color2').value = '#3cb44b';
  angleY = 0;
  drawScene();
});

// Запуск
requestAnimationFrame(animate);

function edge(a, b, p) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function barycentric(a, b, c, p) {
  const area = edge(a, b, c);
  if (Math.abs(area) < 1e-12) return null; // Вырожденный треугольник
  return {
    wa: edge(b, c, p) / area,
    wb: edge(c, a, p) / area,
    wc: edge(a, b, p) / area
  };
}

function depthAt(weights, a, b, c, perspective) {
  const { wa, wb, wc } = weights;
  if (!perspective) {
    return wa * a.z + wb * b.z + wc * c.z; // Для ортографии
  }
  // Для перспективы интерполируем 1/z
  const invZ = wa / a.z + wb / b.z + wc / c.z;
  return 1 / invZ;
}

function cutNear(a, b, near) {
  const t = (near - a.z) / (b.z - a.z);
  return {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    z: near
  };
}

function clipPolygonNear(vertices, near) {
  const output = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const insideA = a.z >= near;
    const insideB = b.z >= near;

    if (insideA && insideB) output.push(b);
    else if (insideA && !insideB) output.push(cutNear(a, b, near));
    else if (!insideA && insideB) output.push(cutNear(a, b, near), b);
  }
  return output;
}

function triangulateFan(points) {
  const res = [];
  for (let i = 1; i + 1 < points.length; i++) {
    res.push([points[0], points[i], points[i + 1]]);
  }
  return res;
}

function rasterTriangle(a, b, c, color, perspective) {
  const width = canvas.width;
  const height = canvas.height;
  
  // Bounding box
  const left = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const right = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const top = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const bottom = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));

  const eps = 1e-9;
  const data = image.data;

  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const w = barycentric(a, b, c, { x: x + 0.5, y: y + 0.5 });
      if (!w) return;

      if (w.wa < -eps || w.wb < -eps || w.wc < -eps) continue;

      const z = depthAt(w, a, b, c, perspective);
      if (!Number.isFinite(z) || z <= 0) continue;

      const idx = y * width + x;
      if (z < depthBuffer[idx]) {
        depthBuffer[idx] = z;
        // Красим пиксель
        const offset = 4 * idx;
        data[offset] = color[0];     // R
        data[offset + 1] = color[1]; // G
        data[offset + 2] = color[2]; // B
        data[offset + 3] = 255;      // A
        drawnPixelsCount++;
      }
    }
  }
}
