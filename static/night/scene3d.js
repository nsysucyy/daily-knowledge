// 房間的 3D 畫面。模型全部用程式堆出來，不下載任何模型檔。
//
// 對外只有幾個方法：setTime（時鐘→窗外顏色與燈光）、setPose（人在做什麼）、
// shake（地震）、setLights（停電）、setWeather（雨）。
// 沒有 WebGL 的裝置呼叫 mount 會回 false，由畫面那邊改用平面版。

import * as T from "../vendor/three.module.js";
import { windowColor, lightPlan, POSES } from "./look.js?v=4";

/* 磁磚地板：用 canvas 畫一張貼圖（台灣老公寓的那種米色磁磚） */
function tileTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  x.fillStyle = "#cbbfae"; x.fillRect(0, 0, 128, 128);
  x.fillStyle = "#c2b5a2";
  for (let i = 0; i < 900; i++) x.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
  x.strokeStyle = "#a79a88"; x.lineWidth = 3;
  x.strokeRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

/* 課本封面：隨便幾種顏色，書背有字條 */
function bookMaterials() {
  return ["#8c3b3b", "#2f4858", "#3d6b4a", "#7a5c2e", "#4a3b63"].map(
    c => new T.MeshLambertMaterial({ color: c }));
}

export class Room3D {
  constructor() {
    this.ok = false;
    this.pose = "study";
    this.poseT = 0;
    this.shakeAmt = 0;
    this.clock = 21;
    this.blackout = false;
    this.rain = 0;
    this.t0 = performance.now();
    this._raf = null;
    this._onResize = () => this.resize();
  }

  mount(el) {
    try {
      this.renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    } catch (e) { return false; }
    if (!this.renderer || !this.renderer.getContext()) return false;
    this.el = el;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";

    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(42, 1.6, 0.1, 60);
    this.camFrom = [2.55, 1.95, 3.15];
    this.camAt = [-0.15, 1.1, -0.55];
    this.camera.position.set(...this.camFrom);
    this.camera.lookAt(...this.camAt);

    this.build();
    this.ok = true;
    this.resize();
    window.addEventListener("resize", this._onResize);
    this.loop();
    return true;
  }

  build() {
    const s = this.scene;
    this.home = new T.Group();
    s.add(this.home);
    s.fog = new T.Fog(0x0b1222, 9, 22);

    // 燈光
    this.amb = new T.AmbientLight(0x8899bb, 0.25); s.add(this.amb);
    this.lamp = new T.PointLight(0xffc473, 1.5, 7, 1.6);     // 檯燈
    this.lamp.position.set(-0.55, 1.62, -0.55); s.add(this.lamp);
    this.ceiling = new T.PointLight(0xffeccd, 0.4, 11, 1.4); // 日光燈（暖白）
    this.ceiling.position.set(0, 2.7, 0.3); s.add(this.ceiling);
    this.windowLight = new T.DirectionalLight(0x4a6a9c, 0.35);
    this.windowLight.position.set(-1.5, 2.4, -4); s.add(this.windowLight);
    this.screen = new T.PointLight(0x9fd8ff, 0, 1.8, 2);     // 手機／螢幕的光
    s.add(this.screen);

    // 地板與牆
    const floor = new T.Mesh(new T.PlaneGeometry(9, 9),
      new T.MeshLambertMaterial({ map: tileTexture() }));
    floor.rotation.x = -Math.PI / 2; s.add(floor);
    const wallMat = new T.MeshLambertMaterial({ color: 0xd9d2c6 });
    const back = new T.Mesh(new T.PlaneGeometry(9, 3.4), wallMat);
    back.position.set(0, 1.7, -2.6); s.add(back);
    const side = new T.Mesh(new T.PlaneGeometry(5.2, 3.4), wallMat);
    side.position.set(-2.6, 1.7, 0); side.rotation.y = Math.PI / 2; s.add(side);

    // 窗戶（含鐵窗）
    this.sky = new T.Mesh(new T.PlaneGeometry(2.3, 1.5),
      new T.MeshBasicMaterial({ color: 0x16223a }));
    this.sky.position.set(-0.1, 1.85, -2.57); this.home.add(this.sky);
    const frame = new T.Group();
    const barMat = new T.MeshLambertMaterial({ color: 0x5d5a52 });
    for (let i = 0; i <= 5; i++) {
      const b = new T.Mesh(new T.BoxGeometry(0.045, 1.5, 0.045), barMat);
      b.position.set(-1.25 + i * 0.46, 1.85, -2.52); frame.add(b);
    }
    for (let j = 0; j <= 2; j++) {
      const b = new T.Mesh(new T.BoxGeometry(2.3, 0.045, 0.045), barMat);
      b.position.set(-0.1, 1.1 + j * 0.75, -2.52); frame.add(b);
    }
    this.home.add(frame);
    // 窗簾
    const curtain = new T.Mesh(new T.PlaneGeometry(0.5, 1.7),
      new T.MeshLambertMaterial({ color: 0xa8b6c4, side: T.DoubleSide }));
    curtain.position.set(-1.35, 1.9, -2.45); this.home.add(curtain);

    // 書桌
    const woodMat = new T.MeshLambertMaterial({ color: 0x9b6f45 });
    const desk = new T.Mesh(new T.BoxGeometry(2.1, 0.08, 0.95), woodMat);
    desk.position.set(-0.35, 1.0, -1.1); this.home.add(desk);
    for (const [dx, dz] of [[-1.3, -1.5], [-1.3, -0.7], [0.58, -1.5], [0.58, -0.7]]) {
      const leg = new T.Mesh(new T.BoxGeometry(0.08, 1.0, 0.08), woodMat);
      leg.position.set(dx, 0.5, dz); this.home.add(leg);
    }

    // 檯燈
    const lampG = new T.Group();
    lampG.add(mesh(new T.CylinderGeometry(0.11, 0.13, 0.03), 0x3a3f46, [0, 1.05, 0]));
    lampG.add(mesh(new T.CylinderGeometry(0.018, 0.018, 0.55), 0x3a3f46, [0, 1.33, 0]));
    const shade = mesh(new T.ConeGeometry(0.17, 0.2, 14, 1, true), 0xe8d7b0, [0.03, 1.6, 0]);
    shade.rotation.z = Math.PI * 0.12; shade.material.side = T.DoubleSide;
    lampG.add(shade);
    lampG.position.set(-0.6, 0, -0.55); this.home.add(lampG);

    // 課本堆、筆記、保溫瓶、泡麵、手機
    this.books = new T.Group();
    const bm = bookMaterials();
    for (let i = 0; i < 5; i++) {
      const b = new T.Mesh(new T.BoxGeometry(0.42, 0.055, 0.3), bm[i % bm.length]);
      b.position.set(-1.0 + Math.random() * 0.06, 1.07 + i * 0.058, -1.25 + Math.random() * 0.05);
      b.rotation.y = (Math.random() - 0.5) * 0.25;
      this.books.add(b);
    }
    this.home.add(this.books);
    this.paper = new T.Mesh(new T.PlaneGeometry(0.52, 0.37),
      new T.MeshLambertMaterial({ color: 0xf6f3e9 }));
    this.paper.rotation.x = -Math.PI / 2;
    this.paper.position.set(-0.3, 1.045, -0.92); this.home.add(this.paper);
    this.cup = mesh(new T.CylinderGeometry(0.055, 0.045, 0.16), 0xb8c2cc, [0.1, 1.12, -0.95]);
    this.home.add(this.cup);
    this.noodle = mesh(new T.CylinderGeometry(0.12, 0.09, 0.13), 0xd8d2c4, [0.42, 1.1, -1.3]);
    this.home.add(this.noodle);
    this.phoneObj = new T.Mesh(new T.BoxGeometry(0.09, 0.012, 0.17),
      new T.MeshLambertMaterial({ color: 0x23282f }));
    this.phoneObj.position.set(0.3, 1.05, -0.78); this.home.add(this.phoneObj);

    // 電風扇
    this.fan = new T.Group();
    this.fan.add(mesh(new T.CylinderGeometry(0.2, 0.22, 0.03), 0x6a7078, [0, 0.02, 0]));
    this.fan.add(mesh(new T.CylinderGeometry(0.03, 0.03, 1.1), 0x8a9098, [0, 0.57, 0]));
    this.blades = new T.Group();
    for (let i = 0; i < 3; i++) {
      const bl = mesh(new T.BoxGeometry(0.34, 0.012, 0.11), 0xc8ccd2, [0.17, 0, 0]);
      bl.rotation.z = (i * Math.PI * 2) / 3;
      const holder = new T.Group(); holder.add(bl);
      holder.rotation.z = (i * Math.PI * 2) / 3;
      this.blades.add(holder);
    }
    this.blades.position.set(0, 1.15, 0.05);
    this.blades.rotation.x = Math.PI / 2;
    this.fan.add(this.blades);
    this.fan.position.set(1.55, 0, -1.2); this.home.add(this.fan);

    // 書架與床
    const shelf = new T.Group();
    shelf.add(mesh(new T.BoxGeometry(1.25, 0.06, 0.3), 0x8a6239, [0, 1.6, 0]));
    shelf.add(mesh(new T.BoxGeometry(1.25, 0.06, 0.3), 0x8a6239, [0, 2.05, 0]));
    for (let i = 0; i < 7; i++)
      shelf.add(mesh(new T.BoxGeometry(0.05, 0.3, 0.22), bm[i % bm.length].color.getHex(), [-0.5 + i * 0.09, 1.78, 0]));
    shelf.position.set(1.5, 0, -2.3); this.home.add(shelf);
    const bed = new T.Group();
    bed.add(mesh(new T.BoxGeometry(1.0, 0.35, 1.95), 0x7c6a58, [0, 0.18, 0]));
    bed.add(mesh(new T.BoxGeometry(1.02, 0.12, 1.95), 0x5d7a8c, [0, 0.41, 0]));
    bed.add(mesh(new T.BoxGeometry(0.75, 0.14, 0.4), 0xeae4da, [0, 0.5, -0.72]));
    bed.position.set(-1.85, 0, 0.75); this.home.add(bed);

    // 考場：另一組景，平常收起來
    this.exam = buildExamRoom();
    this.exam.visible = false;
    s.add(this.exam);

    // 人
    this.person = makePerson();
    this.person.position.set(-0.35, 0, -0.35);
    s.add(this.person);

    // 椅子
    this.chair = new T.Group();
    this.chair.add(mesh(new T.BoxGeometry(0.44, 0.07, 0.42), 0x3f4650, [0, 0.47, 0]));
    this.chair.add(mesh(new T.BoxGeometry(0.44, 0.5, 0.07), 0x3f4650, [0, 0.74, 0.2]));
    this.chair.add(mesh(new T.CylinderGeometry(0.04, 0.04, 0.45), 0x2b3036, [0, 0.23, 0]));
    this.chair.add(mesh(new T.CylinderGeometry(0.2, 0.2, 0.04), 0x2b3036, [0, 0.03, 0]));
    this.chair.position.set(-0.35, 0, -0.3); this.home.add(this.chair);

    // 雨
    const rainGeo = new T.BufferGeometry();
    const pos = new Float32Array(300 * 3);
    for (let i = 0; i < 300; i++) {
      pos[i * 3] = -1.3 + Math.random() * 2.4;
      pos[i * 3 + 1] = 1.1 + Math.random() * 1.5;
      pos[i * 3 + 2] = -2.55 - Math.random() * 0.5;
    }
    rainGeo.setAttribute("position", new T.BufferAttribute(pos, 3));
    this.rainPts = new T.Points(rainGeo, new T.PointsMaterial({ color: 0xaac4e0, size: 0.028, transparent: true, opacity: 0 }));
    this.home.add(this.rainPts);

    this.setTime(this.clock);
  }

  /** 換景：home＝自己的房間，exam＝考場 */
  setScene(name) {
    if (!this.ok || this.scene0 === name) return;
    this.scene0 = name;
    const atExam = name === "exam";
    this.exam.visible = atExam;
    this.home.visible = !atExam;
    this.person.position.set(atExam ? 0.1 : -0.35, 0, atExam ? -0.9 : -0.35);
    this.camFrom = atExam ? [2.15, 2.1, 2.75] : [2.55, 1.95, 3.15];
    this.camAt = atExam ? [0.1, 1.05, -1.25] : [-0.15, 1.1, -0.55];
    this.setTime(this.clock);
  }

  setTime(clock) {
    this.clock = clock;
    if (!this.ok) return;
    const k = windowColor(clock, this.weather || {});
    this.sky.material.color.set(k.sky);
    this.scene.background = new T.Color(k.sky).multiplyScalar(0.3);
    if (this.scene.fog) this.scene.fog.color.set(new T.Color(k.sky).multiplyScalar(0.35));
    this.windowLight.color.set(k.glow);
    this.applyLights();
  }

  setLights({ blackout = false, lamp = true } = {}) {
    this.blackout = blackout; this.lampOn = lamp;
    this.applyLights();
  }

  applyLights() {
    if (!this.ok) return;
    const p = lightPlan({
      clock: this.clock, blackout: this.blackout,
      lampOn: this.lampOn !== false, weather: this.weather || {},
    });
    const atExam = this.scene0 === "exam";
    this.lamp.intensity = atExam ? 0 : p.lamp;
    this.ceiling.intensity = atExam ? 1.4 : p.ceiling;
    this.amb.intensity = atExam ? Math.max(0.62, p.amb) : p.amb;
    this.windowLight.intensity = atExam ? Math.max(0.6, p.window) : p.window;
  }

  setWeather(w = {}) {
    this.weather = w;
    this.rain = w.typhoon ? 1 : (w.rain || 0);
    if (this.ok) {
      this.rainPts.material.opacity = Math.min(0.75, this.rain * 0.8);
      this.setTime(this.clock);
    }
  }

  setPose(pose) {
    if (!POSES.includes(pose)) pose = "study";
    if (pose === this.pose) return;
    this.pose = pose;
    this.poseT = 0;
  }

  shake(strength = 1) { this.shakeAmt = Math.min(1.4, this.shakeAmt + strength); }

  /** 滑鼠／手指移動時鏡頭微微跟著（手機上用傾斜也可以，這裡只接指標） */
  look(nx, ny) { this.lookX = nx; this.lookY = ny; }

  loop() {
    if (!this.ok) return;
    this._raf = requestAnimationFrame(() => this.loop());
    const t = (performance.now() - this.t0) / 1000;
    this.poseT += 1 / 60;
    animatePerson(this.person, this.pose, t);

    // 人的位置：看窗外會走過去，睡覺會到床上
    const atExam = this.scene0 === "exam";
    const target = atExam ? new T.Vector3(0.1, 0, -0.9)
      : this.pose === "window" ? new T.Vector3(-0.35, 0, -1.75)
      : this.pose === "sleep" ? new T.Vector3(-1.85, 0, 0.75)
      : this.pose === "gone" ? new T.Vector3(-0.35, -3, -0.35)
      : new T.Vector3(-0.35, 0, -0.35);
    this.person.position.lerp(target, 0.06);
    if (this.scene0 !== "exam") this.chair.visible = true;

    // 手機的光
    const phoneOn = this.pose === "phone";
    this.screen.intensity += ((phoneOn ? 1.1 : 0) - this.screen.intensity) * 0.1;
    this.screen.position.set(this.person.position.x + 0.1, 1.35, this.person.position.z + 0.25);
    this.phoneObj.visible = !phoneOn;

    // 電扇
    if (this.blades) this.blades.rotation.z += this.fanOn === false ? 0 : 0.25;

    // 雨
    if (this.rain > 0) {
      const p = this.rainPts.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - 0.035 - this.rain * 0.05;
        if (y < 1.05) y = 2.6;
        p.setY(i, y);
      }
      p.needsUpdate = true;
    }

    // 地震
    if (this.shakeAmt > 0.001) {
      const a = this.shakeAmt;
      this.camera.position.x = this.camFrom[0] + Math.sin(t * 47) * 0.06 * a;
      this.camera.position.y = this.camFrom[1] + Math.sin(t * 61) * 0.05 * a;
      this.books.rotation.z = Math.sin(t * 53) * 0.04 * a;
      this.shakeAmt *= 0.94;
    } else {
      const lx = (this.lookX ?? 0) * 0.35, ly = (this.lookY ?? 0) * 0.18;
      this.camera.position.x += (this.camFrom[0] + lx - this.camera.position.x) * 0.05;
      this.camera.position.y += (this.camFrom[1] - ly - this.camera.position.y) * 0.05;
      this.camera.position.z += (this.camFrom[2] - this.camera.position.z) * 0.05;
      this.books.rotation.z *= 0.9;
    }
    this.camera.lookAt(...this.camAt);
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    if (!this.ok || !this.el) return;
    const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight);
    this.camera.aspect = w / h;
    // 手機上房間是扁的一條：鏡頭拉近一點，人才不會變得很小
    this.camera.fov = w / h > 1.8 ? Math.max(30, 42 * Math.sqrt(1.8 / (w / h))) : 42;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  dispose() {
    if (this._raf) cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    this.ok = false;
    this.scene?.traverse(o => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach(m => m.dispose?.()); });
    this.renderer?.dispose?.();
    this.renderer?.domElement?.remove?.();
  }
}

/* ---------- 考場 ---------- */
function buildExamRoom() {
  const g = new T.Group();
  const deskMat = new T.MeshLambertMaterial({ color: 0xa8926e });
  const legMat = new T.MeshLambertMaterial({ color: 0x6f7984 });
  const chairMat = new T.MeshLambertMaterial({ color: 0x3f4650 });
  const paperMat = new T.MeshLambertMaterial({ color: 0xf6f3e9 });

  // 側邊一排高窗（教室的那種）
  for (let i = 0; i < 3; i++) {
    const w = mesh(new T.PlaneGeometry(1.2, 0.9), 0xbcd0e2, [-2.55, 2.0, -1.4 + i * 1.35]);
    w.rotation.y = Math.PI / 2;
    g.add(w);
  }

  // 黑板
  g.add(mesh(new T.BoxGeometry(3.6, 1.3, 0.06), 0x24402f, [0.1, 1.75, -2.5]));
  g.add(mesh(new T.BoxGeometry(3.8, 0.08, 0.1), 0xb0a68e, [0.1, 1.05, -2.48]));

  // 一排一排的單人桌
  for (let row = 0; row < 3; row++) {
    for (let col = -1; col <= 1; col++) {
      const x = col * 1.15 + 0.1, z = -1.4 + row * 1.25;
      const self = row === 0 && col === 0;              // 玩家坐第一排中間
      const d = new T.Group();
      d.add(mesh(new T.BoxGeometry(0.72, 0.06, 0.48), deskMat.color.getHex(), [0, 0.74, 0]));
      for (const [lx, lz] of [[-0.31, -0.19], [-0.31, 0.19], [0.31, -0.19], [0.31, 0.19]]) {
        const leg = new T.Mesh(new T.BoxGeometry(0.04, 0.74, 0.04), legMat);
        leg.position.set(lx, 0.37, lz);
        d.add(leg);
      }
      const sheet = new T.Mesh(new T.PlaneGeometry(0.3, 0.42), paperMat);
      sheet.rotation.x = -Math.PI / 2;
      sheet.position.set(0, 0.775, 0.02);
      d.add(sheet);
      d.add(mesh(new T.BoxGeometry(0.4, 0.06, 0.38), chairMat.color.getHex(), [0, 0.45, 0.5]));
      d.add(mesh(new T.BoxGeometry(0.4, 0.42, 0.05), chairMat.color.getHex(), [0, 0.68, 0.68]));
      d.position.set(x, 0, z);
      g.add(d);
      // 其他考生（只有背影）
      if (!self) {
        const p = new T.Group();
        p.add(mesh(new T.CapsuleGeometry(0.15, 0.28, 4, 8), 0x55606f, [0, 0.9, 0]));
        p.add(mesh(new T.SphereGeometry(0.13, 12, 10), 0x2c2825, [0, 1.22, 0]));
        p.position.set(x, 0, z + 0.5);
        g.add(p);
      }
    }
  }
  return g;
}

/* ---------- 人 ---------- */
function mesh(geo, color, pos) {
  const m = new T.Mesh(geo, new T.MeshLambertMaterial({ color }));
  if (pos) m.position.set(...pos);
  return m;
}

function makePerson() {
  const g = new T.Group();
  const skin = 0xe8bb94, shirt = 0x4f6d8c, pants = 0x39414d;
  const body = mesh(new T.CapsuleGeometry(0.17, 0.32, 4, 10), shirt, [0, 0.92, 0]);
  const head = mesh(new T.SphereGeometry(0.145, 18, 14), skin, [0, 1.28, 0]);
  const hair = mesh(new T.SphereGeometry(0.152, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), 0x24201e, [0, 1.3, 0]);
  const armL = mesh(new T.CapsuleGeometry(0.052, 0.26, 4, 8), shirt, [-0.21, 0.95, 0.04]);
  const armR = mesh(new T.CapsuleGeometry(0.052, 0.26, 4, 8), shirt, [0.21, 0.95, 0.04]);
  const legL = mesh(new T.CapsuleGeometry(0.062, 0.3, 4, 8), pants, [-0.08, 0.45, 0.06]);
  const legR = mesh(new T.CapsuleGeometry(0.062, 0.3, 4, 8), pants, [0.08, 0.45, 0.06]);
  g.add(body, head, hair, armL, armR, legL, legR);
  g.userData = { body, head, hair, armL, armR, legL, legR };
  return g;
}

function animatePerson(p, pose, t) {
  const u = p.userData;
  if (!u) return;
  const set = (o, x, y, z) => { o.rotation.set(x, y, z); };
  // 預設：坐在桌前
  let headTilt = 0.12, bob = Math.sin(t * 1.6) * 0.012;
  u.legL.rotation.x = -1.2; u.legR.rotation.x = -1.2;
  u.legL.position.set(-0.08, 0.42, 0.18); u.legR.position.set(0.08, 0.42, 0.18);
  p.rotation.y = 0;

  switch (pose) {
    case "study": {
      const w = Math.sin(t * 7) * 0.1;                 // 寫字
      set(u.armR, -1.15 + w, 0, -0.25);
      set(u.armL, -0.85, 0, 0.2);
      headTilt = 0.42 + Math.sin(t * 1.1) * 0.03;
      break;
    }
    case "phone": {
      set(u.armR, -1.5, 0, -0.5); set(u.armL, -1.45, 0, 0.45);
      headTilt = 0.6 + Math.sin(t * 2.2) * 0.02;
      break;
    }
    case "eat": {
      const e = Math.sin(t * 3.4);
      set(u.armR, -1.1 - e * 0.4, 0, -0.3);
      set(u.armL, -0.7, 0, 0.3);
      headTilt = 0.35;
      break;
    }
    case "drink": {
      const d = (Math.sin(t * 2) + 1) / 2;
      set(u.armR, -1.2 - d * 1.0, 0, -0.2);
      set(u.armL, -0.4, 0, 0.25);
      headTilt = 0.1 - d * 0.35;
      break;
    }
    case "sleep": {
      p.rotation.y = -Math.PI / 2;
      u.body.rotation.z = Math.PI / 2;
      u.body.position.set(0, 0.52, 0);
      u.head.position.set(0, 0.55, -0.42);
      u.hair.position.set(0, 0.57, -0.42);
      set(u.armL, 0, 0, Math.PI / 2); set(u.armR, 0, 0, Math.PI / 2);
      u.armL.position.set(0.1, 0.5, -0.1); u.armR.position.set(-0.1, 0.5, 0.12);
      u.legL.rotation.x = 0; u.legR.rotation.x = 0;
      u.legL.position.set(0.06, 0.5, 0.42); u.legR.position.set(-0.06, 0.5, 0.42);
      u.body.scale.y = 1 + Math.sin(t * 0.9) * 0.02;   // 呼吸
      return;
    }
    case "window": {
      p.rotation.y = Math.PI;
      set(u.armL, 0.1, 0, 0.1); set(u.armR, 0.1, 0, -0.1);
      u.legL.rotation.x = 0; u.legR.rotation.x = 0;
      u.legL.position.set(-0.08, 0.45, 0); u.legR.position.set(0.08, 0.45, 0);
      headTilt = -0.12;
      break;
    }
    case "stretch": {
      const a = (Math.sin(t * 1.6) + 1) / 2;
      set(u.armL, -2.6 - a * 0.4, 0, 0.3); set(u.armR, -2.6 - a * 0.4, 0, -0.3);
      headTilt = -0.25;
      break;
    }
    case "walk": {
      const w = Math.sin(t * 6);
      u.legL.rotation.x = w * 0.5; u.legR.rotation.x = -w * 0.5;
      u.legL.position.set(-0.08, 0.45, 0); u.legR.position.set(0.08, 0.45, 0);
      set(u.armL, -w * 0.4, 0, 0.1); set(u.armR, w * 0.4, 0, -0.1);
      break;
    }
    case "exam": {
      const w = Math.sin(t * 9) * 0.14;
      set(u.armR, -1.25 + w, 0, -0.3); set(u.armL, -0.9, 0, 0.25);
      headTilt = 0.5;
      break;
    }
    case "collapse": {
      u.body.rotation.z = 1.35; u.body.position.set(0.1, 0.3, 0.3);
      u.head.position.set(0.3, 0.22, 0.42); u.hair.position.set(0.3, 0.24, 0.42);
      set(u.armL, 0, 0, 1.2); set(u.armR, 0, 0, 1.6);
      u.legL.rotation.x = -0.3; u.legR.rotation.x = -0.1;
      return;
    }
    case "gone": return;
  }
  u.body.rotation.z = 0; u.body.scale.y = 1;
  u.body.position.set(0, 0.92 + bob, 0);
  u.head.position.set(0, 1.28 + bob, 0.02);
  u.hair.position.set(0, 1.3 + bob, 0.02);
  u.armL.position.set(-0.21, 0.95 + bob, 0.04);
  u.armR.position.set(0.21, 0.95 + bob, 0.04);
  u.head.rotation.x = headTilt;
  u.hair.rotation.x = headTilt;
}

export const POSE_LIST = POSES;
