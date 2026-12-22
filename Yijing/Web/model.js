/* Offline image preparation and garment viewer. No server or CDN is required. */
(() => {
  'use strict';
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };

  async function loadImage(source) {
    const local = typeof source !== 'string';
    const url = local ? URL.createObjectURL(source) : source;
    try {
      return await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('无法读取图片，请换用 JPG、PNG 或 WebP 照片'));
        image.src = url;
      });
    } finally {
      if (local) URL.revokeObjectURL(url);
    }
  }

  // Pixel values 0/1 denote possible background / cloth. Flood the exterior
  // first, then label the remaining islands without cutting through pale fabric.
  function retainCloth(data, w, h, mask, edge) {
    const size = w*h, queue = new Uint32Array(size);
    let tail = 0;
    function add(i, label) {
      if (mask[i] === 0) { mask[i] = label; queue[tail++] = i; }
    }
    function flood(label) {
      for (let head=0; head<tail; head++) {
        const i=queue[head];
        if (i%w) add(i-1,label);
        if (i%w<w-1) add(i+1,label);
        if (i>=w) add(i-w,label);
        if (i<size-w) add(i+w,label);
      }
    }
    if (edge) {
      edge.forEach(i => add(i,2));
      flood(2);
      if (tail < size*.03 || tail > size*.96) return;
      for (let i=0; i<size; i++) mask[i] = mask[i]===2 ? 1 : 0;
    }
    const counts=[0,0];
    let total=0, biggest=0, second=0;
    for (let i=0; i<size; i++) if (!mask[i]) {
      const label=counts.length;
      tail=0;
      add(i,label);
      flood(label);
      counts.push(tail);
      total+=tail;
      if (tail>biggest) { second=biggest; biggest=tail; }
      else second=Math.max(second,tail);
    }
    // Keep coherent subjects, including two separate shoes. If the estimate
    // shattered into unrelated fragments, leave the source untouched.
    if (!biggest || (edge && (biggest+second < total*.8 || biggest < size*.03))) return;
    for (let i=0; i<size; i++) if (counts[mask[i]] < biggest*.04) data[i*4+3]=0;
  }

  function clearBackground({data,width:w,height:h}, tidyOnly) {
    const size = w*h;
    let transparent = 0;
    for (let i=3; i<data.length; i+=4) if (data[i]<32) transparent++;
    const mask = new Uint32Array(size);
    if (tidyOnly || transparent > size*.03) {
      for (let i=0; i<size; i++) mask[i] = data[4*i+3] < 32 ? 1 : 0;
      retainCloth(data,w,h,mask);
      return;
    }
    const edge = [];
    for (let x=0; x<w; x++) edge.push(x,size-w+x);
    for (let y=1; y<h-1; y++) edge.push(y*w,(y+1)*w-1);
    const median = values => values.sort((a,b) => a-b)[values.length>>1];
    const [r,g,b] = [0,1,2].map(c => median(edge.map(i => data[4*i+c])));
    const diff = i => (data[4*i]-r)**2 + (data[4*i+1]-g)**2 + (data[4*i+2]-b)**2;
    // Grey backdrops often have a brightness gradient. Detect a warm white
    // garment by its colour cast independently of that gradient.
    const chroma = i => {
      const cr=data[4*i]-r, cg=data[4*i+1]-g, cb=data[4*i+2]-b;
      return Math.max(cr,cg,cb) - Math.min(cr,cg,cb);
    };
    const deviation = Math.sqrt(median(edge.map(diff)));
    if (deviation>45) return;
    const toneLimit=clamp(14+2*deviation,20,60)**2;
    const colorLimit=clamp(5+3*median(edge.map(chroma)),7,32);
    // A small local vote suppresses speckles and bridges narrow gaps before flooding.
    const stride=w+1, integral=new Uint32Array(stride*(h+1));
    for (let y=0; y<h; y++) {
      let sum=0;
      for (let x=0; x<w; x++) {
        const i=y*w+x;
        if (diff(i)>toneLimit || chroma(i)>colorLimit) sum++;
        integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;
      }
    }
    const radius=clamp(Math.round(Math.min(w,h)/210),1,4);
    for (let y=0; y<h; y++) {
      const y0=Math.max(0,y-radius),y1=Math.min(h,y+radius+1);
      for (let x=0; x<w; x++) {
        const x0=Math.max(0,x-radius),x1=Math.min(w,x+radius+1);
        const count=integral[y1*stride+x1]-integral[y0*stride+x1]
          -integral[y1*stride+x0]+integral[y0*stride+x0];
        if (count>(x1-x0)*(y1-y0)*.32) mask[y*w+x]=1;
      }
    }
    retainCloth(data,w,h,mask,edge);
  }

  const tidy = src => processPhoto(src,true,true);
  const prepare = (file,removeBg=true) => processPhoto(file,removeBg,false);
  async function processPhoto(file,removeBg,tidyOnly) {
    const image = await loadImage(file);
    const ratio = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.max(1, Math.round(image.naturalWidth * ratio));
    const h = Math.max(1, Math.round(image.naturalHeight * ratio));
    const src = makeCanvas(w, h);
    const ctx = src.getContext('2d', {willReadFrequently: true});
    ctx.imageSmoothingEnabled = ratio < 1;
    if (ratio < 1) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    // The bundled demo exports have stray pixels in the corners. Use their
    // cleaned mask only for crop bounds, never to erase detail from the PNG.
    const demo = tidyOnly && typeof file === 'string'
      && /(?:^|[\\/])uploads[\\/]cutout[\\/]demo_\d+_\w+\.png$/i.test(file);
    let hasAlpha = false;
    for (let i = 3; i < pixels.data.length; i += 4) {
      if (pixels.data[i] < 255) { hasAlpha = true; break; }
    }
    if (demo) clearBackground(pixels, true);
    else if (removeBg && !tidyOnly && !hasAlpha) {
      clearBackground(pixels, false);
      ctx.putImageData(pixels, 0, 0);
    }
    let left = w, top = h, right = -1, bottom = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!pixels.data[(x + y * w) * 4 + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (right < left) throw new Error('图片是透明的，请选择另一张照片');
    const width = right - left + 1, height = bottom - top + 1;
    if (tidyOnly) {
      const crop = makeCanvas(width, height);
      crop.getContext('2d').drawImage(src,left,top,width,height,0,0,width,height);
      return crop.toDataURL('image/png');
    }
    const side = Math.min(640, Math.ceil(Math.max(width, height) / .92));
    const scale = side * .92 / Math.max(width, height);
    const result = makeCanvas(side, side);
    const dest = result.getContext('2d');
    dest.imageSmoothingQuality = 'high';
    dest.drawImage(src, left, top, width, height,
      (side - width * scale) / 2, (side - height * scale) / 2, width * scale, height * scale);
    return result.toDataURL('image/png');
  }

  // Reads the repository's single-mesh, embedded-texture glTF 2.0 models.
  async function loadGLB(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error('模型未找到');
    const buffer = await response.arrayBuffer();
    const view = new DataView(buffer);
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2)
      throw new Error('模型格式不支持');
    const jsonSize = view.getUint32(12, true);
    const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonSize)));
    const binary = 28 + jsonSize;
    function read(index) {
      const a = doc.accessors[index], v = doc.bufferViews[a.bufferView];
      const type = {5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array}[a.componentType];
      const components = {SCALAR: 1, VEC2: 2, VEC3: 3}[a.type];
      return new type(buffer, binary + (v.byteOffset || 0) + (a.byteOffset || 0), a.count * components);
    }
    const primitive = doc.meshes[0].primitives[0], attr = primitive.attributes;
    const image = doc.images[0], v = doc.bufferViews[image.bufferView];
    const bytes = new Uint8Array(buffer, binary + (v.byteOffset || 0), v.byteLength);
    const texture = await loadImage(new Blob([bytes], {type: image.mimeType}));
    return {pos: read(attr.POSITION), normal: read(attr.NORMAL), uv: read(attr.TEXCOORD_0),
      indices: read(primitive.indices), texture};
  }

  function vertexNormals(pos, indices) {
    const n = new Float32Array(pos.length);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      for (let j = i; j < i + 3; j++) {
        const p = indices[j] * 3;
        n[p] += uy * vz - uz * vy;
        n[p + 1] += uz * vx - ux * vz;
        n[p + 2] += ux * vy - uy * vx;
      }
    }
    return n; // Normalized in the vertex shader.
  }

  // Keep a grid cell if *any* pixel is visible, including a thin strap or
  // an isolated shoe. The fragment shader uses the original, full-res alpha.
  function sculpt(texture, category) {
    const width = texture.naturalWidth, height = texture.naturalHeight;
    const ratio = Math.min(1, 800 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
    const ctx = makeCanvas(w, h).getContext('2d', {willReadFrequently: true});
    ctx.drawImage(texture, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    // One empty cell around all four sides, and two faces within 16-bit indices.
    const step = Math.ceil(Math.max(w, h) / 152);
    const cols = Math.ceil(w / step), rows = Math.ceil(h / step);
    const s = cols + 2, n = s * (rows + 2);
    const d = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const row = (1 + Math.floor(y / step)) * s + 1;
      for (let x = 0; x < w; x++) {
        if (rgba[(y * w + x) * 4 + 3]) d[row + Math.floor(x / step)] = 1;
      }
    }
    // Distance from each occupied cell to the nearest transparent edge.
    for (let i = s; i < n - s; i++) {
      if (d[i]) d[i] = 1 + Math.min(d[i - 1], d[i - s]);
    }
    let peak = 1;
    for (let i = n - s - 1; i >= s; i--) {
      if (!d[i]) continue;
      d[i] = Math.min(d[i], 1 + d[i + 1], 1 + d[i + s]);
      peak = Math.max(peak, d[i]);
    }
    const depth = ({bag: .17, shoes: .16, outer: .13, bottom: .085, accessory: .06})[category] || .105;
    for (let i = 0; i < n; i++) d[i] = depth * Math.sqrt(d[i] / peak);
    for (let pass = 0; pass < 3; pass++) {
      const a = d.slice();
      for (let i = s; i < n - s; i++) if (a[i])
        d[i] = (2 * a[i] + a[i - 1] + a[i + 1] + a[i - s] + a[i + s]) / 6;
    }
    const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4);
    const triangles = [], longest = Math.max(width, height);
    function stitch(a, b) {
      triangles.push(a, b, b + n, a, b + n, a + n);
    }
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
      const i = (y + 1) * s + x + 1;
      const z = (d[i] + d[i - 1] + d[i - s] + d[i - s - 1]) * .25;
      if (!z) continue;
      const u = Math.min(1, x * step / w), v = Math.min(1, y * step / h);
      for (let j = i; j <= i + n; j += n) {
        pos[3 * j] = (u - .5) * width / longest;
        pos[3 * j + 1] = (.5 - v) * height / longest;
        pos[3 * j + 2] = j === i ? z : -.82 * z;
        uv[2 * j] = u;
        uv[2 * j + 1] = v;
      }
      if (!d[i]) continue;
      const a = i, b = i + 1, c = i + s + 1, f = i + s;
      triangles.push(a, f, c, a, c, b, a + n, c + n, f + n, a + n, b + n, c + n);
      if (!d[i - s]) stitch(a, b);
      if (!d[i + 1]) stitch(b, c);
      if (!d[i + s]) stitch(c, f);
      if (!d[i - 1]) stitch(f, a);
    }
    if (!triangles.length) throw new Error('轮廓过小');
    const indices = new Uint16Array(triangles);
    return {pos, normal: vertexNormals(pos, indices), uv, indices, texture};
  }

  const vertex = `
    attribute vec3 position, normal;
    attribute vec2 uv;
    uniform mat3 rotation;
    uniform vec2 scale;
    varying mediump vec2 tex;
    varying mediump vec3 norm;
    void main() {
      tex = uv;
      norm = normalize(rotation * normal);
      vec3 p = rotation * position;
      gl_Position = vec4(p.xy * scale, -p.z, 1.0);
    }`;
  const fragment = `
    precision mediump float;
    uniform sampler2D photo;
    varying vec2 tex;
    varying vec3 norm;
    void main() {
      vec3 n = normalize(norm);
      vec4 c = texture2D(photo, tex);
      if (c.a < 0.002) discard;
      float key = max(dot(n, normalize(vec3(-0.5, 0.8, 1.3))), 0.0);
      float rim = pow(max(1.0 - abs(n.z), 0.0), 3.0);
      vec3 lit = c.rgb * (0.75 + 0.31 * key) + 0.04 * rim * c.a;
      gl_FragColor = vec4(lit, c.a);
    }`;

  function renderer(gl, {pos, normal, uv, indices, texture}, cleanup) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const i of indices) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[3 * i + k]);
      max[k] = Math.max(max[k], pos[3 * i + k]);
    }
    const center = min.map((v, k) => (v + max[k]) / 2);
    const extent = max.map((v, k) => v - min[k]);
    const size = Math.max(...extent, .01);
    const [width, height, depth] = extent.map(v => v / size);
    for (let i = 0; i < pos.length; i++) pos[i] = (pos[i] - center[i % 3]) / size;
    const program = gl.createProgram();
    cleanup.push(() => { gl.useProgram(null); gl.deleteProgram(program); });
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    for (const [name, data, count] of [['position', pos, 3], ['normal', normal, 3], ['uv', uv, 2], ['', indices]]) {
      const target = name ? gl.ARRAY_BUFFER : gl.ELEMENT_ARRAY_BUFFER;
      const buffer = gl.createBuffer();
      cleanup.push(() => gl.deleteBuffer(buffer));
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      if (name) {
        const attribute = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(attribute);
        gl.vertexAttribPointer(attribute, count, gl.FLOAT, false, 0, 0);
      }
    }
    const tex = gl.createTexture();
    cleanup.push(() => gl.deleteTexture(tex));
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture);
    if (indices.BYTES_PER_ELEMENT === 4 && !gl.getExtension('OES_element_index_uint'))
      throw new Error('不支持此网格');
    const indexType = indices.BYTES_PER_ELEMENT === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    const rotation = gl.getUniformLocation(program, 'rotation');
    const scale = gl.getUniformLocation(program, 'scale');
    const count = indices.length;
    return (x, y, zoom) => {
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y);
      gl.uniformMatrix3fv(rotation, false, [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
      // Fit the whole front to the actual viewport. During an orbit only
      // shrink if a projected corner would reach the edge. Never enlarge a
      // side view, and let explicit pinch zoom override the initial margin.
      const front = .84 * Math.min(w / width, h / height);
      const rotatedW = Math.abs(cy) * width + Math.abs(sy) * depth;
      const rotatedH = Math.abs(sx * sy) * width + Math.abs(cx) * height + Math.abs(sx * cy) * depth;
      const fit = 2 * zoom * Math.min(front, .91 * w / rotatedW, .91 * h / rotatedH);
      gl.uniform2f(scale, fit / w, fit / h);
      gl.drawElements(gl.TRIANGLES, count, indexType, 0);
    };
  }

  let current = null;
  function dispose() {
    if (!current) return;
    const old = current;
    current = null;
    old.cleanup.forEach(fn => fn());
  }

  async function mount(canvas, item) {
    dispose();
    const cleanup = [];
    const session = current = {cleanup};
    const listen = (target, name, fn) => {
      target.addEventListener(name, fn, {passive: false});
      cleanup.push(() => target.removeEventListener(name, fn));
    };
    const oldStyle = canvas.style.cssText;
    canvas.style.touchAction = 'none';
    cleanup.push(() => { canvas.style.cssText = oldStyle; });
    let mode = 'photo', draw, frame = 0;
    const pointers = new Map();
    let x = 0, y = 0, zoom = 1, lastTap = 0, drag = false;
    let idle = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let then = -Infinity, start;
    const photo = () => {
      mode = 'photo';
      idle = false;
      canvas.style.backgroundImage = 'url(' + JSON.stringify(item.image) + ')';
      canvas.style.backgroundRepeat = 'no-repeat';
      canvas.style.backgroundPosition = 'center';
      canvas.style.backgroundSize = 'contain';
      draw = () => {
        canvas.style.transform = 'scale(' + .88 * zoom + ')';
      };
      draw();
    };
    try {
      const gl = canvas.getContext('webgl', {antialias: true, alpha: true});
      if (!gl) throw new Error('WebGL 不可用');
      let mesh;
      if (item.model) {
        try { mesh = await loadGLB(item.model); } catch (_) { /* Rebuild from photo. */ }
      }
      if (session !== current) return 'disposed';
      if (mesh) mode = 'glb';
      else {
        const image = await loadImage(item.image);
        if (session !== current) return 'disposed';
        mesh = sculpt(image, item.category);
        mode = 'mesh';
      }
      draw = renderer(gl, mesh, cleanup);
      listen(canvas, 'webglcontextlost', photo);
      cleanup.push(() => gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT));
    } catch (_) {
      if (session !== current) return 'disposed';
      photo();
    }

    function render(time) {
      frame = 0;
      if (session !== current || document.hidden) return;
      if (idle) {
        frame = requestAnimationFrame(render);
        if (time - then < 32) return;
        then = time;
        if (start === undefined) start = time;
        y = .2 * Math.sin(Math.max(0, time - start - 1200) / 2400);
      }
      draw(x, y, zoom);
    }
    function update() {
      if (!frame && session === current) frame = requestAnimationFrame(render);
    }
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (!w || !h) return;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      update();
    }
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(resize);
      observer.observe(canvas);
      cleanup.push(() => observer.disconnect());
    } else listen(window, 'resize', resize);
    listen(document, 'visibilitychange', update);
    cleanup.push(() => cancelAnimationFrame(frame));
    const distance = () => {
      const [a, b] = pointers.values();
      return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    };
    listen(canvas, 'pointerdown', e => {
      if (pointers.size >= 2 || e.button !== 0) return;
      idle = false;
      pointers.set(e.pointerId, e);
      canvas.setPointerCapture(e.pointerId);
      drag = pointers.size > 1;
    });
    listen(canvas, 'pointermove', e => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
      if (pointers.size === 2) {
        const before = distance();
        pointers.set(e.pointerId, e);
        zoom = clamp(zoom * distance() / before, .6, 2.6);
      } else {
        drag = drag || Math.abs(dx) + Math.abs(dy) > 2;
        y += dx * .015;
        x = clamp(x + dy * .012, -1.45, 1.45);
        pointers.set(e.pointerId, e);
      }
      update();
    });
    function end(e) {
      if (!pointers.delete(e.pointerId)) return;
      if (!drag && e.type === 'pointerup' && e.timeStamp - lastTap < 320 && lastTap) {
        x = y = lastTap = 0;
        zoom = 1;
        update();
      } else lastTap = drag ? 0 : e.timeStamp;
    }
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, event, end);
    listen(canvas, 'wheel', e => {
      e.preventDefault();
      idle = false;
      zoom = clamp(zoom * Math.exp(-e.deltaY * .0016), .6, 2.6);
      update();
    });
    resize();
    return mode;
  }

  window.Model3D = {mount, prepare, tidy, dispose};
})();
