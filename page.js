import * as THREE from './lib/three.module.min.js';
import { OrbitControls } from './lib/OrbitControls.js';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The videos play while they are on screen; with reduced motion, only when asked.
const videos = document.querySelectorAll('video[muted]');
if (still) for (const v of videos) { v.autoplay = false; v.pause(); v.controls = true; }
else {
  const seen = new IntersectionObserver(es => { for (const e of es) e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause(); }, { threshold: .25 });
  for (const v of videos) seen.observe(v);
}

const copy = document.getElementById('copy');
copy.onclick = async () => {
  await navigator.clipboard.writeText(document.getElementById('cmd').textContent);
  copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy', 1500);
};

// The recorded person: media/motion.json says where each mesh and motion is in media/motion.bin.
const VIEWS = {            // where the eye is and what it looks at (m), on the person
  'Whole body': { eye: [-1.5, 1.3, 4.0], at: [0, .78, 0] },
  'Fingers': { eye: [-.35, 1.5, 2.5], at: [0, 1.13, 0] },
  'With a tool': { eye: [-.9, 1.7, 2.6], at: [0, 1.06, 0] },
};
const canvas = document.getElementById('stage');
async function stage() {
  const [meta, bin] = await Promise.all([fetch('media/motion.json').then(r => r.json()), fetch('media/motion.bin').then(r => r.arrayBuffer())]);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, .05, 40);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc8c8d4, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(2, 5, 3); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2.5, bottom: -2 }); sun.shadow.radius = 5; scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: .16 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(24, 48, 0xb9b9c6, 0xd6d6de); grid.material.transparent = true; grid.material.opacity = .8; scene.add(grid);
  scene.fog = new THREE.Fog(0xffffff, 4, 9);
  const people = meta.meshes.map(ms => {
    const g = new THREE.Group(); g.rotation.x = -Math.PI / 2; g.visible = false;      // the recording's z is up
    for (const m of ms) {
      const q = new Uint16Array(bin, m.v[0], m.v[1] * 4), xyz = new Float32Array(m.v[1] * 3);
      for (let i = 0; i < m.v[1]; i++) for (let k = 0; k < 3; k++) xyz[3 * i + k] = q[4 * i + k] * m.s + m.lo[k];
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(xyz, 3)); geo.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, m.f[0], m.f[1]), 1)); geo.computeVertexNormals();
      const [r, gr] = m.c, color = r ? 0xe0301c : gr ? 0x58c22a : 0x1f1ad0;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: .55, side: THREE.DoubleSide })); mesh.castShadow = true; g.add(mesh);
    }
    const holder = new THREE.Group(); holder.add(g); scene.add(holder); return { g, holder };
  });
  const controls = new OrbitControls(camera, canvas); controls.enableZoom = false; controls.enablePan = false; controls.maxPolarAngle = 1.62; controls.minPolarAngle = .5; controls.enableDamping = true;
  canvas.style.touchAction = 'pan-y';
  let clip, start, frame = -1;
  const one = new THREE.Quaternion();
  function pose(i) {
    if (i === frame) return; frame = i;
    people[clip.meshes].g.children.forEach((m, j) => { const o = (i * clip.count + j); m.position.set(clip.P[3 * o] / 8000, clip.P[3 * o + 1] / 8000, clip.P[3 * o + 2] / 8000); m.quaternion.copy(one.set(clip.Q[4 * o], clip.Q[4 * o + 1], clip.Q[4 * o + 2], clip.Q[4 * o + 3]).normalize()); });
  }
  function show(c) {
    clip = c; start = performance.now(); frame = -1; people.forEach((p, i) => { p.g.visible = p.holder.visible = i === c.meshes; }); pose(0);
    const p = people[c.meshes]; p.holder.position.set(0, 0, 0); p.holder.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(p.holder, true); p.holder.position.y = -box.min.y;
    p.holder.rotation.y = Math.PI;      // the person faces the page
    const v = VIEWS[c.name]; camera.position.set(...v.eye); controls.target.set(...v.at); controls.update();
    for (const b of document.querySelectorAll('#clips button')) b.setAttribute('aria-pressed', b.textContent === c.name);
  }
  for (const c of meta.clips) {
    c.count = meta.meshes[c.meshes].length; c.P = new Int16Array(bin, c.p, c.n * c.count * 3); c.Q = new Int16Array(bin, c.q, c.n * c.count * 4);
    const b = document.createElement('button'); b.type = 'button'; b.textContent = c.name; b.onclick = () => show(c); document.getElementById('clips').append(b);
  }
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(size).observe(canvas); size();
  const wanted = new URLSearchParams(location.search).get('motion'); show(meta.clips.find(c => c.name === wanted) || meta.clips[0]);
  let visible = true; new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(canvas);
  renderer.setAnimationLoop(now => {
    if (!visible) return;
    if (!still) { const t = (now - start) / 1000 * clip.fps, n = clip.n - 1, k = Math.floor(t) % (2 * n); pose(Math.max(0, k < n ? k : 2 * n - k)); }   // there and back: no jump at the end
    controls.update(); renderer.render(scene, camera);
  });
}
stage().catch(e => { console.error(e); document.getElementById('hint').textContent = 'The 3D model needs WebGL. The film below shows the same recording.'; });
