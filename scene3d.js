(() => {
  const canvas = document.getElementById("stage3d");
  const loading = document.getElementById("stage-loading");
  const fallback = document.getElementById("stage-fallback");
  if (!canvas || !window.THREE || !window.HAND_DATA) {
    loading?.classList.add("is-done");
    if (fallback) fallback.hidden = false;
    return;
  }

  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const qs = (x = 0, y = 0, z = 0) =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YXZ"));
  const mix = THREE.MathUtils.lerp;
  const clamp = THREE.MathUtils.clamp;
  const smoother = (t) => {
    t = clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  };
  const smoothRange = (x, a, b) => smoother((x - a) / Math.max(1e-6, b - a));

  const UNIF = {
    wave: { value: 0 },
    pain: { value: 0 },
    pulse: { value: 0.8 },
    cut: { value: 0 },
    scan: { value: 0 },
    scanY: { value: 0.16 },
    therapy: { value: 0 },
    clock: { value: 0 },
  };

  let renderer, scene, camera;
  let hand, measurementPatch, pads, applicator, therapyGlow;
  let skin, skinTwo, skinMats = [], skinTwoMats = [], redFoci = [];
  let charts, chartBars = [];
  let keyLight, fillLight, rimLight, hemi, floor;
  const handMats = [];
  const patchMats = [];
  const padMats = [];
  let ready = false;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = { progress: 0, target: 0 };
  const scenes = () => [...document.querySelectorAll(".scene")];

  // Pose: [x,y,z, scale, rx,ry,rz, alpha] — hand stays centered; only rotates / changes state
  const KEYFRAMES = [
    { // hello — palm to camera, wave
      t: 0.0,
      pose: [0, -0.35, 0, 1.15, 0.92, -0.09, Math.PI - 0.06, 1],
      cam: [0, 0.05, 18], look: [0, -0.1, 0],
      hand: 1, patch: 0, pads: 0, charts: 0,
      pain: 0, wave: 1, therapy: 0,
      bg: 0x020c16, fog: 0x020c16, fogNear: 20, fogFar: 46,
      key: [0xfff0df, 2.2], fill: [0xb3d9ed, 0.95], rim: [0xdfff00, 0.35], hemi: 1.35,
    },
    { // pain — wrist toward us, red pulse
      t: 0.14,
      pose: [0, -0.55, 0.15, 1.28, 1.04, -0.08, 0.22, 1],
      cam: [0, 0, 18], look: [0, -0.2, 0],
      hand: 1, patch: 0, pads: 0, charts: 0,
      pain: 1, wave: 0, therapy: 0,
      bg: 0x0a1016, fog: 0x1a0c0c, fogNear: 16, fogFar: 40,
      key: [0xffd4c4, 2.0], fill: [0x7a92a8, 0.8], rim: [0xff4a32, 1.05], hemi: 1.1,
    },
    { // compare — soft orbit / tilt (different angle = different response)
      t: 0.28,
      pose: [0, -0.25, 0, 1.2, 0.55, -0.55, 1.05, 1],
      cam: [0, 0.08, 18], look: [0, -0.05, 0],
      hand: 1, patch: 0, pads: 0, charts: 0,
      pain: 0.15, wave: 0, therapy: 0,
      bg: 0x04182a, fog: 0x04182a, fogNear: 14, fogFar: 38,
      key: [0xffe8d2, 2.3], fill: [0x9ec8e0, 1.05], rim: [0xdfff00, 0.45], hemi: 1.25,
    },
    { // measure — patch on hand
      t: 0.44,
      pose: [0, -0.45, 0, 1.22, 0.86, -0.46, Math.PI / 2 + 0.04, 1],
      cam: [0, 0.02, 18], look: [0, -0.12, 0],
      hand: 1, patch: 1, pads: 0, charts: 0,
      pain: 0, wave: 0, therapy: 0,
      bg: 0x03141f, fog: 0x0a2218, fogNear: 14, fogFar: 38,
      key: [0xf5ffe0, 2.35], fill: [0xa6d0c0, 1.1], rim: [0xdfff00, 1.1], hemi: 1.4,
    },
    { // treat — therapy contacts
      t: 0.56,
      pose: [0, -0.4, 0, 1.18, 0.86, -0.38, Math.PI / 2, 1],
      cam: [0, 0.06, 18], look: [0, -0.08, 0],
      hand: 1, patch: 0, pads: 1, charts: 0,
      pain: 0.06, wave: 0, therapy: 1,
      bg: 0x041018, fog: 0x14220e, fogNear: 14, fogFar: 38,
      key: [0xfff2df, 2.4], fill: [0xb0d0c8, 1.05], rim: [0xdfff00, 1.2], hemi: 1.4,
    },
    { // hand exits left before market charts
      t: 0.64,
      pose: [-8.5, -0.2, 0, 1.05, 0.6, -0.3, 1.4, 0],
      cam: [0, 0.1, 18], look: [0, 0, 0],
      hand: 0, patch: 0, pads: 0, charts: 0.35,
      pain: 0, wave: 0, therapy: 0,
      bg: 0x020c16, fog: 0x0a2030, fogNear: 16, fogFar: 42,
      key: [0xe8f4ff, 2.1], fill: [0x88b8d8, 1.1], rim: [0xdfff00, 0.55], hemi: 1.3,
    },
    { // market — charts only
      t: 0.74,
      pose: [-10, -0.2, 0, 1.0, 0.6, -0.3, 1.4, 0],
      cam: [0, 0.1, 18], look: [0, 0, 0],
      hand: 0, patch: 0, pads: 0, charts: 1,
      pain: 0, wave: 0, therapy: 0,
      bg: 0x020c16, fog: 0x0a2030, fogNear: 16, fogFar: 42,
      key: [0xe8f4ff, 2.15], fill: [0x88b8d8, 1.15], rim: [0xdfff00, 0.7], hemi: 1.35,
    },
    { // who — hand returns to center
      t: 0.86,
      pose: [0, -0.3, 0, 1.12, 0.72, -0.14, 2.05, 1],
      cam: [0, 0.05, 18], look: [0, -0.05, 0],
      hand: 1, patch: 0, pads: 0, charts: 0,
      pain: 0, wave: 0, therapy: 0,
      bg: 0x04182a, fog: 0x04182a, fogNear: 16, fogFar: 40,
      key: [0xfff0df, 2.25], fill: [0xb3d9ed, 1.05], rim: [0xdfff00, 0.55], hemi: 1.35,
    },
    { // bye — palm, wave
      t: 1.0,
      pose: [0, -0.35, 0, 1.15, 0.92, -0.09, Math.PI - 0.06, 1],
      cam: [0, 0.05, 18], look: [0, -0.1, 0],
      hand: 1, patch: 0, pads: 0, charts: 0,
      pain: 0, wave: 1, therapy: 0,
      bg: 0x020c16, fog: 0x020c16, fogNear: 20, fogFar: 46,
      key: [0xfff0df, 2.2], fill: [0xb3d9ed, 0.95], rim: [0xdfff00, 0.45], hemi: 1.35,
    },
  ];

  function decodeBuffer(s, Type) {
    const a = atob(s);
    const b = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) b[i] = a.charCodeAt(i);
    return new Type(b.buffer);
  }

  function geometryFrom(m) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(decodeBuffer(m.position, Float32Array), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(decodeBuffer(m.normal, Float32Array), 3));
    g.setIndex(new THREE.BufferAttribute(decodeBuffer(m.index, Uint32Array), 1));
    g.computeBoundingSphere();
    return g;
  }

  function skinTexture() {
    let seed = 15;
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const ctx = c.getContext("2d");
    const im = ctx.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const n = 128 + (seed / 4294967296 - 0.5) * 32;
      im.data.set([n, n, n, 255], i * 4);
    }
    ctx.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(5, 6);
    return t;
  }

  function sampleSurface(x, y) {
    const n = HAND_DATA.surfaceN;
    const a = HAND_DATA.surface;
    let fx = clamp((x / 1.2 + 0.5) * (n - 1), 0, n - 1);
    let fy = clamp((y / 1 + 0.5) * (n - 1), 0, n - 1);
    let i = Math.min(n - 2, Math.floor(fx));
    let j = Math.min(n - 2, Math.floor(fy));
    let tx = fx - i;
    let ty = fy - j;
    return mix(
      mix(a[j * n + i], a[j * n + i + 1], tx),
      mix(a[(j + 1) * n + i], a[(j + 1) * n + i + 1], tx),
      ty
    );
  }

  function handShader(mat, isMain = false) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uWave: UNIF.wave,
        uPain: UNIF.pain,
        uPulse: UNIF.pulse,
        uCut: UNIF.cut,
        uScan: UNIF.scan,
        uScanY: UNIF.scanY,
        uTherapy: UNIF.therapy,
        uClock: UNIF.clock,
      });
      shader.vertexShader = "uniform float uWave; varying vec3 vAnatomy;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
 float handWeightN=1.0-smoothstep(-0.30,0.30,position.y);float handAngleN=uWave*handWeightN;mat2 handRotN=mat2(cos(handAngleN),sin(handAngleN),-sin(handAngleN),cos(handAngleN));objectNormal.xy=handRotN*objectNormal.xy;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
 vAnatomy=position;float handWeight=1.0-smoothstep(-0.30,0.30,position.y);float handAngle=uWave*handWeight;mat2 handRot=mat2(cos(handAngle),sin(handAngle),-sin(handAngle),cos(handAngle));transformed.xy=handRot*transformed.xy;`
      );
      shader.fragmentShader =
        "varying vec3 vAnatomy;uniform float uPain,uPulse,uCut,uScan,uScanY,uTherapy,uClock;\n" +
        shader.fragmentShader;
      if (isMain) {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
 float warm=exp(-pow(vAnatomy.x*.9,2.0)-pow((vAnatomy.y-.8)*.9,2.0));
 diffuseColor.rgb*=vec3(1.0+.025*warm,1.0-.020*warm,1.0-.026*warm);
 float treatmentArea=exp(-pow(vAnatomy.x/.50,2.0)-pow((vAnatomy.y-.16)/.46,2.0))*smoothstep(.06,.30,vAnatomy.z);
 diffuseColor.rgb+=vec3(.075,.052,.008)*treatmentArea*uTherapy*(.82+.18*sin(uClock*2.0));
 vec2 painUV=vec2(vAnatomy.x/0.60,vAnatomy.y/0.46);float painArea=exp(-dot(painUV,painUV)*2.2)*smoothstep(0.02,0.27,vAnatomy.z);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.86,0.04,0.02),painArea*uPain*(0.34+0.42*uPulse));
 float scanBand=exp(-pow((vAnatomy.y-uScanY)/0.035,2.0))*smoothstep(0.10,0.35,vAnatomy.z);
 diffuseColor.rgb+=vec3(0.12,0.16,0.02)*scanBand*uScan;`
        );
      }
    };
    mat.customProgramCacheKey = () => (isMain ? "terax-main-v1" : "terax-sub-v1");
  }

  function roundedBox(w, h, d, r = 0.06) {
    r = Math.min(r, w / 4, h / 4, d / 4);
    const shape = new THREE.Shape();
    const x = -w / 2;
    const y = -h / 2;
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: d - 2 * r,
      bevelEnabled: true,
      bevelSize: r * 0.4,
      bevelThickness: r,
      bevelSegments: 3,
      steps: 1,
      curveSegments: 6,
    });
    g.translate(0, 0, -(d - 2 * r) / 2);
    return g;
  }

  function tube3(points, r, color, group, segments = 40) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => V3(...p)));
    const g = new THREE.TubeGeometry(curve, segments, r, 7, false);
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, transparent: true });
    const o = new THREE.Mesh(g, m);
    group.add(o);
    return { mesh: o, curve };
  }

  function applyOpacity(mats, a) {
    for (const m of mats) {
      m.opacity = clamp(a, 0, 1);
      m.depthWrite = a > 0.85;
      m.transparent = true;
    }
  }

  function makeHand() {
    hand = new THREE.Group();
    scene.add(hand);
    const bump = skinTexture();
    for (const m of HAND_DATA.meshes) {
      const g = geometryFrom(m);
      const isMain = m.name === "Hand";
      if (isMain) {
        const p = g.getAttribute("position");
        const uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          uv[i * 2] = p.getX(i) / 3;
          uv[i * 2 + 1] = p.getY(i) / 6;
        }
        g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      }
      const mat = new THREE.MeshPhysicalMaterial({
        color: isMain ? "#c79379" : "#c59d8d",
        roughness: isMain ? 0.58 : 0.36,
        metalness: 0,
        clearcoat: isMain ? 0.035 : 0.1,
        clearcoatRoughness: 0.65,
        sheen: isMain ? 0.24 : 0,
        sheenColor: new THREE.Color("#b9785f"),
        transparent: true,
        side: THREE.FrontSide,
      });
      if (isMain) {
        mat.bumpMap = bump;
        mat.bumpScale = 0.006;
      }
      handShader(mat, isMain);
      hand.add(new THREE.Mesh(g, mat));
      handMats.push(mat);
    }
    makeMeasurementPatch();
    makePads();
  }

  function makeMeasurementPatch() {
    measurementPatch = new THREE.Group();
    hand.add(measurementPatch);
    const mm = (c, rough = 0.6, metal = 0) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, transparent: true });
      patchMats.push(m);
      return m;
    };
    const tan = mm("#c9a27c", 0.78);
    const gold = mm("#d3bf7f", 0.4, 0.4);
    const white = mm("#e7e9df", 0.62);
    const shape = new THREE.Shape();
    const w = 1.04, h = 0.96, r = 0.18, x = -w / 2, y = -h / 2;
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    const bg = new THREE.ExtrudeGeometry(shape, {
      depth: 0.035, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.008, bevelSegments: 3, steps: 1, curveSegments: 14,
    });
    const bp = bg.attributes.position;
    for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) - 0.17 * bp.getX(i) ** 2);
    bg.computeVertexNormals();
    measurementPatch.add(new THREE.Mesh(bg, tan));
    const geom = new THREE.BoxGeometry(0.026, 0.026, 0.007);
    const array = new THREE.InstancedMesh(geom, gold, 24 * 18);
    const dummy = new THREE.Object3D();
    let k = 0;
    for (let row = 0; row < 18; row++) {
      for (let col = 0; col < 24; col++) {
        const xx = (col - 11.5) * 0.034;
        const yy = row < 9 ? (row - 8) * 0.035 - 0.068 : (row - 9) * 0.035 + 0.068;
        dummy.scale.setScalar((row === 0 || row === 17) && (col < 3 || col > 20) ? 0 : 1);
        dummy.position.set(xx, yy, 0.045 - 0.17 * xx * xx);
        dummy.rotation.y = 0.34 * xx;
        dummy.updateMatrix();
        array.setMatrixAt(k++, dummy.matrix);
      }
    }
    measurementPatch.add(array);
    const conn = new THREE.Mesh(roundedBox(0.18, 0.17, 0.07, 0.03), white);
    conn.position.set(0.56, 0, 0.025);
    measurementPatch.add(conn);
    const lead = tube3([[0.62, 0, 0.025], [0.9, 0.07, 0.04], [1.22, 0.22, 0.11], [1.6, 0.65, 0.2]], 0.029, "#e6e8df", measurementPatch);
    patchMats.push(lead.mesh.material);
    measurementPatch.visible = false;
  }

  function makePads() {
    pads = new THREE.Group();
    hand.add(pads);
    const pm = (c, rough = 0.5, metal = 0) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, transparent: true, opacity: 0 });
      padMats.push(m);
      return m;
    };
    const metal = pm("#c5d1d5", 0.24, 0.72);
    const dark = pm("#243a45", 0.55);
    const rim = pm("#d7dcce", 0.55);
    const plate = new THREE.Mesh(roundedBox(1.45, 2.15, 0.055, 0.045), metal);
    plate.position.set(0.02, 1.02, -0.46);
    pads.add(plate);
    const under = new THREE.Mesh(roundedBox(1.5, 2.2, 0.025, 0.04), dark);
    under.position.set(0.02, 1.02, -0.503);
    pads.add(under);
    const returnLead = tube3([[0.67, 1.8, -0.46], [1.05, 2.2, -0.42], [1.8, 2.8, -0.25]], 0.025, "#2c424d", pads);
    padMats.push(returnLead.mesh.material);
    applicator = new THREE.Group();
    pads.add(applicator);
    const disc = (radius, thickness, z, material) => {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thickness, 48), material);
      o.rotation.x = Math.PI / 2;
      o.position.z = z;
      applicator.add(o);
    };
    disc(0.48, 0.065, 0.037, metal);
    disc(0.5, 0.014, 0.003, rim);
    disc(0.43, 0.025, 0.083, dark);
    disc(0.18, 0.08, 0.135, dark);
    const handle = tube3([[0, 0, 0.14], [0, 0, 0.42], [0.03, 0.06, 0.69], [0.08, 0.55, 0.85], [0.08, 1.1, 0.88]], 0.1, "#293e48", applicator, 30);
    padMats.push(handle.mesh.material);
    const lead = tube3([[0.08, 1.1, 0.88], [0.2, 1.4, 0.88], [0.6, 2.0, 0.68], [1.65, 2.8, 0.2]], 0.022, "#2b414b", applicator);
    padMats.push(lead.mesh.material);
    applicator.position.set(0.02, 0.16, sampleSurface(0.02, 0.16) + 0.003);
    therapyGlow = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.47, 64),
      new THREE.MeshBasicMaterial({ color: "#edd59c", transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
    );
    therapyGlow.position.z = -0.007;
    applicator.add(therapyGlow);
    pads.visible = false;
  }

  function makeTissue(fatH, muscleH) {
    const group = new THREE.Group();
    const mats = [];
    let z0 = -1.72;
    const depth = 2.65;
    const w = 5.0;
    const mat = (color, rough = 0.66) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, transparent: true, opacity: 0 });
      mats.push(m);
      return m;
    };
    const bone = mat("#d7c39d", 0.73);
    const cortex = mat("#e5d4b4");
    const muscle = mat("#ad5e59");
    const fiber = mat("#bf7770");
    const fat = mat("#cfaa59");
    const fatLight = mat("#e0bd6c");
    const dermis = mat("#bb7d87");
    const dermisFiber = mat("#d7a7a6");
    const epidermis = mat("#caa182");
    const corn = mat("#d8bba0");
    const vRed = mat("#a34c52");
    const vBlue = mat("#628ca0");
    const height = (x, z, amp = 1) => amp * (0.035 * Math.sin(x * 2.2 + z * 0.8) + 0.02 * Math.sin(x * 5 - z * 3));
    const layer = (name, y0, h, material) => {
      const positions = [];
      const ix = [];
      const nx = 28;
      const nz = 12;
      for (let top = 0; top < 2; top++) {
        for (let j = 0; j <= nz; j++) {
          for (let i = 0; i <= nx; i++) {
            const x = -w / 2 + (w * i) / nx;
            const z = -depth / 2 + (depth * j) / nz;
            const y = y0 + (top ? h : 0) + height(x, z);
            positions.push(x, y, z);
          }
        }
      }
      const size = (nx + 1) * (nz + 1);
      for (let k = 0; k < 2; k++) {
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            const a = k * size + j * (nx + 1) + i;
            const b = a + 1;
            const c = a + nx + 1;
            const d = c + 1;
            if (k) ix.push(a, c, b, b, c, d);
            else ix.push(a, b, c, b, d, c);
          }
        }
      }
      for (let j = 0; j <= nz; j++) {
        for (let i = 0; i <= nx; i++) {
          if (i < nx && (j === 0 || j === nz)) {
            const a = j * (nx + 1) + i;
            const b = a + 1;
            ix.push(a, a + size, b, b, a + size, b + size);
          }
          if (j < nz && (i === 0 || i === nx)) {
            const a = j * (nx + 1) + i;
            const b = a + nx + 1;
            ix.push(a, b, a + size, b, b + size, a + size);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      const o = new THREE.Mesh(g, material);
      o.material.side = THREE.DoubleSide;
      o.name = name;
      group.add(o);
    };
    layer("bone", z0, 0.52, bone);
    layer("cortex", z0, 0.055, cortex);
    const muscleBottom = z0 + 0.52;
    layer("muscle", muscleBottom, muscleH, muscle);
    const fatBottom = muscleBottom + muscleH;
    layer("fat", fatBottom, fatH, fat);
    const dermBottom = fatBottom + fatH;
    layer("dermis", dermBottom, 0.84, dermis);
    layer("epidermis", dermBottom + 0.84, 0.13, epidermis);
    layer("corn", dermBottom + 0.97, 0.035, corn);
    const sph = new THREE.SphereGeometry(1, 12, 8);
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 8; i++) {
        const o = new THREE.Mesh(sph, (i + j) % 3 ? fatLight : fat);
        o.position.set(-2.0 + i * 0.55, fatBottom + fatH * (0.26 + 0.48 * j), depth / 2 + 0.012);
        o.scale.set(0.27, fatH * 0.27, 0.115);
        group.add(o);
      }
    }
    const curve = (points, r, m) => {
      const cv = new THREE.CatmullRomCurve3(points.map((p) => V3(...p)));
      const o = new THREE.Mesh(new THREE.TubeGeometry(cv, 36, r, 6, false), m);
      group.add(o);
    };
    for (let i = 0; i < 9; i++) {
      const y = muscleBottom + 0.08 + ((muscleH - 0.16) * i) / 8;
      curve([[-2.45, y, 1.345], [-1, y + 0.035 * Math.sin(i), 1.36], [0.6, y - 0.035, 1.36], [2.45, y + 0.025, 1.345]], 0.014, fiber);
    }
    for (let i = 0; i < 8; i++) {
      const y = dermBottom + 0.07 + i * 0.071;
      curve([[-2.45, y, 1.345], [-1, y + 0.08 * Math.sin(i * 2), 1.36], [0.5, y - 0.06 * Math.cos(i), 1.37], [2.45, y + 0.04, 1.345]], 0.012, dermisFiber);
    }
    for (const [offset, m] of [[0, vRed], [0.1, vBlue]]) {
      curve([[-2.4, dermBottom + 0.14 + offset, 1.39], [-0.4, dermBottom + 0.28 + offset, 1.4], [2.4, dermBottom + 0.17 + offset, 1.39]], 0.017, m);
    }
    const focus = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68, 0.68),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uPulse: UNIF.pulse, uOpacity: { value: 0 } },
        vertexShader: "varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
        fragmentShader:
          "varying vec2 vUv;uniform float uPulse,uOpacity;void main(){float a=exp(-dot(vUv-.5,vUv-.5)*22.0);gl_FragColor=vec4(1.0,.055,.025,a*(.16+.34*uPulse)*uOpacity);}",
      })
    );
    focus.position.set(0.35, muscleBottom + muscleH * 0.55, 1.405);
    group.add(focus);
    redFoci.push(focus);
    return { group, mats };
  }

  function makeSkins() {
    const a = makeTissue(0.65, 1.25);
    skin = a.group;
    skin.scale.setScalar(0.48);
    skinMats = a.mats;
    scene.add(skin);

    const b = makeTissue(1.2, 0.7);
    skinTwo = b.group;
    skinTwo.scale.setScalar(0.48);
    skinTwoMats = b.mats;
    scene.add(skinTwo);

    applyOpacity(skinMats, 0);
    applyOpacity(skinTwoMats, 0);
    skin.visible = false;
    skinTwo.visible = false;
  }

  function makeCharts() {
    charts = new THREE.Group();
    scene.add(charts);
    const heights = [0.42, 0.55, 0.68, 0.84, 1.0];
    const labels = ["2025", "2026", "2027", "2029", "2031"];
    heights.forEach((h, i) => {
      const mat = new THREE.MeshStandardMaterial({
        color: i === heights.length - 1 ? "#dfff00" : "#6f93a8",
        roughness: 0.45,
        metalness: 0.1,
        transparent: true,
        opacity: 0,
        emissive: i === heights.length - 1 ? "#6a7a00" : "#000000",
        emissiveIntensity: i === heights.length - 1 ? 0.35 : 0,
      });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1, 0.55), mat);
      bar.position.set((i - 2) * 0.85, 0.5, 0);
      bar.scale.y = 0.001;
      charts.add(bar);
      chartBars.push({ mesh: bar, mat, targetH: h * 3.4, label: labels[i] });
    });
    // base plane
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.06, 1.2),
      new THREE.MeshStandardMaterial({ color: "#1a3344", transparent: true, opacity: 0, roughness: 0.8 })
    );
    base.position.y = -0.03;
    charts.add(base);
    chartBars.push({ mesh: base, mat: base.material, targetH: 1, isBase: true });
    charts.visible = false;
  }

  function makeEnvironment() {
    floor = new THREE.Mesh(
      new THREE.CircleGeometry(8, 64),
      new THREE.MeshStandardMaterial({ color: "#0a1c2c", roughness: 0.92, metalness: 0.05, transparent: true, opacity: 0.1 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.7;
    scene.add(floor);
  }

  function sampleKeyframes(progress) {
    const p = clamp(progress, 0, 1);
    let i = 0;
    while (i < KEYFRAMES.length - 1 && KEYFRAMES[i + 1].t < p) i++;
    const a = KEYFRAMES[i];
    const b = KEYFRAMES[Math.min(i + 1, KEYFRAMES.length - 1)];
    const span = Math.max(1e-6, b.t - a.t);
    const t = smoother(clamp((p - a.t) / span, 0, 1));
    return { a, b, t };
  }

  function colorMix(ca, cb, t) {
    const c = new THREE.Color(ca);
    c.lerp(new THREE.Color(cb), t);
    return c;
  }

  function blend(a, b, t, key) {
    return mix(a[key], b[key], t);
  }

  function applyFrame(progress, time) {
    const { a, b, t } = sampleKeyframes(progress);
    UNIF.clock.value = time;
    UNIF.pulse.value = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(time * 2.4));

    const pose = a.pose.map((v, i) => mix(v, b.pose[i], t));
    const handAlpha = blend(a, b, t, "hand") * pose[7];
    hand.position.set(pose[0], pose[1], pose[2]);
    hand.quaternion.copy(qs(pose[4], pose[5], pose[6]));
    hand.scale.setScalar(pose[3]);
    applyOpacity(handMats, handAlpha);
    hand.visible = handAlpha > 0.01;

    // Wave hello / bye — gentle looping when wave flag is on
    const waveAmt = blend(a, b, t, "wave");
    if (waveAmt > 0.01 && !reduced) {
      const cycle = (time * 0.55) % 1;
      UNIF.wave.value =
        Math.sin(cycle * Math.PI * 2 * 0.85) * 0.095 * smoothRange(cycle, 0, 0.18) * (1 - smoothRange(cycle, 0.72, 1)) * waveAmt;
    } else {
      UNIF.wave.value = mix(UNIF.wave.value, 0, 0.08);
    }

    UNIF.pain.value = blend(a, b, t, "pain");
    UNIF.therapy.value = blend(a, b, t, "therapy");
    UNIF.scan.value = blend(a, b, t, "patch") * 0.85;

    // Patch
    const patchA = blend(a, b, t, "patch") * handAlpha;
    if (measurementPatch) {
      measurementPatch.visible = patchA > 0.01;
      const approach = clamp(patchA, 0, 1);
      measurementPatch.position.set(0, 0.15, sampleSurface(0, 0.15) + 0.015 + (1 - approach) * 0.85);
      measurementPatch.rotation.y = (1 - approach) * -0.55;
      applyOpacity(patchMats, approach);
    }

    // Pads / treatment
    const padsA = blend(a, b, t, "pads") * handAlpha;
    if (pads) {
      pads.visible = padsA > 0.01;
      applyOpacity(padMats, padsA);
      if (therapyGlow) therapyGlow.material.opacity = padsA * (0.18 + 0.14 * Math.sin(time * 2) ** 2);
      if (applicator) applicator.position.set(0.02, 0.16 + Math.sin(time * 0.8) * 0.03 * padsA, sampleSurface(0.02, 0.16) + 0.003);
    }

    // Camera — always centered on the hand
    const cam = a.cam.map((v, i) => mix(v, b.cam[i], t));
    const look = a.look.map((v, i) => mix(v, b.look[i], t));
    camera.position.set(cam[0], cam[1], cam[2]);
    camera.lookAt(look[0], look[1], look[2]);

    // Environment
    const bg = colorMix(a.bg, b.bg, t);
    scene.background = bg;
    scene.fog.color.copy(colorMix(a.fog, b.fog, t));
    scene.fog.near = mix(a.fogNear, b.fogNear, t);
    scene.fog.far = mix(a.fogFar, b.fogFar, t);
    renderer.setClearColor(bg, 1);

    keyLight.color.copy(colorMix(a.key[0], b.key[0], t));
    keyLight.intensity = mix(a.key[1], b.key[1], t);
    fillLight.color.copy(colorMix(a.fill[0], b.fill[0], t));
    fillLight.intensity = mix(a.fill[1], b.fill[1], t);
    rimLight.color.copy(colorMix(a.rim[0], b.rim[0], t));
    rimLight.intensity = mix(a.rim[1], b.rim[1], t);
    hemi.intensity = mix(a.hemi, b.hemi, t);
    if (floor) floor.material.opacity = 0.08 + 0.06 * handAlpha;

    // Market chart: fade with scroll story; draw only when in view while scrolling
    const chartsA = blend(a, b, t, "charts");
    const chartsEl = document.getElementById("market-charts");
    if (chartsEl) {
      chartsEl.style.opacity = String(chartsA);
      const visibleEnough = chartsA > 0.12;
      chartsEl.classList.toggle("is-on", visibleEnough);
      chartsEl.setAttribute("aria-hidden", visibleEnough ? "false" : "true");

      const rect = chartsEl.getBoundingClientRect();
      const inViewport =
        rect.bottom > window.innerHeight * 0.18 &&
        rect.top < window.innerHeight * 0.88;
      const shouldGrow = visibleEnough && chartsA > 0.45 && inViewport && window.scrollY > 40;

      if (shouldGrow && !chartsEl.classList.contains("is-grown")) {
        // restart CSS draw animation on enter
        chartsEl.classList.remove("is-grown");
        void chartsEl.offsetWidth;
        chartsEl.classList.add("is-grown");
      } else if (!shouldGrow) {
        chartsEl.classList.remove("is-grown");
      }
    }
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    const frustum = 4.6;
    camera.left = -frustum * aspect;
    camera.right = frustum * aspect;
    camera.top = frustum;
    camera.bottom = -frustum;
    camera.updateProjectionMatrix();
  }

  function init() {
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x020c16);
      scene.fog = new THREE.Fog(0x020c16, 20, 46);

      camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 60);
      camera.position.set(0, 0, 18);

      hemi = new THREE.HemisphereLight("#d7e6ef", "#5b4140", 1.35);
      scene.add(hemi);
      keyLight = new THREE.DirectionalLight("#fff0df", 2.2);
      keyLight.position.set(-4, 6, 10);
      scene.add(keyLight);
      fillLight = new THREE.DirectionalLight("#b3d9ed", 0.95);
      fillLight.position.set(7, -1, 7);
      scene.add(fillLight);
      rimLight = new THREE.DirectionalLight("#dfff00", 0.4);
      rimLight.position.set(-5, 3, -7);
      scene.add(rimLight);

      makeHand();
      makeEnvironment();
      ready = true;
      resize();
      loading?.classList.add("is-done");
    } catch (err) {
      console.error("TerAx 3D:", err);
      loading?.classList.add("is-done");
      if (fallback) fallback.hidden = false;
    }
  }

  function readProgress() {
    const list = scenes();
    if (!list.length) return 0;
    const first = list[0];
    const last = list[list.length - 1];
    const top = first.offsetTop;
    const bottom = last.offsetTop + last.offsetHeight - window.innerHeight;
    const y = window.scrollY;
    return clamp((y - top) / Math.max(bottom - top, 1), 0, 1);
  }

  let last = performance.now();
  let clock = 0;

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;

    state.target = readProgress();
    // Laconic ease — slower catch-up
    const ease = reduced ? 1 : 1 - Math.exp(-dt * 2.4);
    state.progress += (state.target - state.progress) * ease;

    if (ready) {
      applyFrame(state.progress, clock);
      renderer.render(scene, camera);
    }
    requestAnimationFrame(tick);
  }

  window.addEventListener("resize", resize);
  init();
  requestAnimationFrame(tick);

  window.TerAxScene = { getProgress: () => state.progress };
})();
