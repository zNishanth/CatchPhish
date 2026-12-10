import * as React from "react";
import { useLanguage } from "../context/LanguageContext";

type Rgb = [number, number, number];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fibSphere(n: number, seed: number) {
  const rnd = mulberry32(seed);
  const out = new Float32Array(n * 5);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = golden * i + (rnd() - 0.5) * 0.35;
    out[i * 5] = Math.cos(th) * r;
    out[i * 5 + 1] = y;
    out[i * 5 + 2] = Math.sin(th) * r;
    const j = rnd();
    out[i * 5 + 3] = 1 + j * j * j * 0.16 - 0.015;
    out[i * 5 + 4] = rnd();
  }
  return out;
}

function rotate(x: number, y: number, z: number, cy: number, sy: number, cx: number, sx: number, out: number[]) {
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  out[0] = x1;
  out[1] = y * cx - z1 * sx;
  out[2] = y * sx + z1 * cx;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const LIGHT = (() => {
  const v = [0.5, -0.72, 0.48];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

function shade(x: number, y: number, z: number) {
  const lit = x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2];
  return { lit, density: 0.1 + 0.9 * smooth(-0.7, 0.75, lit) };
}

function hexToRgb(hex: string): Rgb {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n) || h.length < 6) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function ramp(a: Rgb, b: Rgb, steps: number) {
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 1 : i / (steps - 1);
    out.push(
      `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`
    );
  }
  return out;
}

function makeBuckets(colors: number, alphas: number) {
  const b: number[][] = [];
  for (let i = 0; i < colors * alphas; i++) b.push([]);
  return {
    add(c: number, a: number, x: number, y: number, s: number) {
      b[c * alphas + a].push(x, y, s);
    },
    flush(ctx: CanvasRenderingContext2D, palette: string[]) {
      for (let c = 0; c < colors; c++) {
        for (let a = 0; a < alphas; a++) {
          const list = b[c * alphas + a];
          if (!list.length) continue;
          ctx.fillStyle = palette[c];
          ctx.globalAlpha = (a + 1) / alphas;
          for (let i = 0; i < list.length; i += 3) {
            const s = list[i + 2];
            ctx.fillRect(list[i] - s / 2, list[i + 1] - s / 2, s, s);
          }
          list.length = 0;
        }
      }
      ctx.globalAlpha = 1;
    },
  };
}

function sizeCanvas(wrap: HTMLElement, canvas: HTMLCanvasElement) {
  const r = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  return { w, h, dpr };
}

export function Mark({ size = 20 }: { size?: number }) {
  const pts = [
    [12, 3, 1.3], [7.5, 4.5, 1.15], [16.5, 4.5, 1.2], [4.5, 8.5, 1.05], [10, 8, 1.25],
    [15, 7.5, 1.3], [19.5, 9, 1.1], [3.5, 13.5, 1], [8.5, 13, 1.15], [13.5, 12.5, 1.2],
    [18.5, 13.5, 1], [6, 18, 0.95], [11.5, 17.5, 1.05], [16.5, 18, 0.95], [12, 21, 0.9],
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {pts.map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill={i === 5 || i === 10 || i === 2 ? "var(--sol-accent)" : "currentColor"} />
      ))}
    </svg>
  );
}

export function Arrow({ size = 13 }: { size?: number }) {
  return (
    <svg className="sol-arrow" width={size} height={size} viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2.5 7h9M8 3.5 11.5 7 8 10.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Orb({ accent = "#f0883e", dark = false }: { accent?: string; dark?: boolean }) {
  const { t } = useLanguage();
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grey: Rgb = dark ? [118, 118, 112] : [126, 126, 120];
    const warm = hexToRgb(accent);
    const hot: Rgb = [Math.min(255, warm[0] + 30), Math.min(255, warm[1] + 50), Math.min(255, warm[2] + 50)];
    const colors = ramp(grey, warm, 14).concat(ramp(warm, hot, 3).slice(1));
    const buckets = makeBuckets(colors.length, 5);

    let W = 0;
    let H = 0;
    let dpr = 1;
    let pts = fibSphere(10, 7);
    let n = 0;
    const resize = () => {
      const s = sizeCanvas(wrap, canvas);
      W = s.w;
      H = s.h;
      dpr = s.dpr;
      const want = Math.round(Math.min(12000, Math.max(4000, (W * H) / 28)));
      if (want !== n) {
        n = want;
        pts = fibSphere(n, 11);
      }
    };
    resize();

    const st = {
      yaw: 0.9,
      pitch: -0.32,
      vel: 0.12,
      auto: 0.12,
      drag: false,
      moved: 0,
      lx: 0,
      ly: 0,
      px: -1e4,
      py: -1e4,
      hoverTo: 0,
      hover: 0,
      ripples: [] as { x: number; y: number; t: number }[],
    };
    const tmp = [0, 0, 0];
    let last = performance.now();
    let raf = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!st.drag) {
        st.vel += (st.auto - st.vel) * Math.min(1, dt * 1.6);
        st.yaw += st.vel * dt;
      }
      st.hover += (st.hoverTo - st.hover) * Math.min(1, dt * 6);
      st.ripples = st.ripples.filter((r) => now - r.t < 1600);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const R = Math.min(W, H) * 0.43;
      const cx = W / 2;
      const cy = H / 2;
      const cyw = Math.cos(st.yaw);
      const syw = Math.sin(st.yaw);
      const cp = Math.cos(st.pitch);
      const sp = Math.sin(st.pitch);
      const rad = Math.max(70, R * 0.38);
      const rad2 = rad * rad;
      const base = Math.max(1.05, R / 210);

      const gx = cx + LIGHT[0] * R * 0.55;
      const gy = cy + LIGHT[1] * R * 0.55;
      const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, R * 1.05);
      glow.addColorStop(0, `rgba(${warm[0]},${warm[1]},${warm[2]},${dark ? 0.16 : 0.13})`);
      glow.addColorStop(1, `rgba(${warm[0]},${warm[1]},${warm[2]},0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < n; i++) {
        const o = i * 5;
        rotate(pts[o], pts[o + 1], pts[o + 2], cyw, syw, cp, sp, tmp);
        const x = tmp[0], y = tmp[1], z = tmp[2], k = pts[o + 3];
        let sx = cx + x * R * k;
        let sy = cy + y * R * k;
        const sh = shade(x, y, z);
        let lit = sh.lit;
        let alpha = (sh.density - pts[o + 4]) * 5;
        if (alpha <= 0.02) continue;
        if (alpha > 1) alpha = 1;
        if (z < 0) alpha *= 0.08 + 0.22 * (1 + z);

        if (st.hover > 0.01 && z > -0.1) {
          const dx = sx - st.px, dy = sy - st.py;
          const d2 = dx * dx + dy * dy;
          if (d2 < rad2 && d2 > 0.01) {
            const d = Math.sqrt(d2);
            const f = (1 - d / rad) * (1 - d / rad) * st.hover * R * 0.09;
            sx += (dx / d) * f;
            sy += (dy / d) * f;
            lit += (1 - d / rad) * st.hover * 0.35;
          }
        }
        const t = smooth(-0.25, 0.7, lit);
        const ci = Math.min(colors.length - 1, Math.round(t * 13 + Math.max(0, lit - 1.05) * 6));
        const ai = Math.min(4, Math.floor(alpha * 4.999));
        const size = base * (0.7 + 0.7 * (z * 0.5 + 0.5)) * (0.8 + pts[o + 4] * 0.4);
        buckets.add(ci, ai, sx, sy, size);
      }
      buckets.flush(ctx, colors);
      raf = requestAnimationFrame(draw);
    };

    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const onDown = (e: PointerEvent) => {
      const [x, y] = local(e);
      st.drag = true;
      st.moved = 0;
      st.lx = x;
      st.ly = y;
    };
    const onMove = (e: PointerEvent) => {
      const [x, y] = local(e);
      st.px = x;
      st.py = y;
      st.hoverTo = e.pointerType === "mouse" || st.drag ? 1 : 0;
      if (st.drag) {
        const dx = x - st.lx, dy = y - st.ly;
        st.moved += Math.abs(dx) + Math.abs(dy);
        st.yaw += dx * 0.008;
        st.pitch = Math.max(-1.1, Math.min(1.1, st.pitch + dy * 0.005));
        st.lx = x;
        st.ly = y;
      }
    };
    const onUp = () => { st.drag = false; };
    const onLeave = () => { st.hoverTo = 0; };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    window.addEventListener("resize", resize);

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", resize);
    };
  }, [accent, dark]);

  return (
    <div ref={wrapRef} className="sol-orb" role="img" aria-label={t("hero.orbAria")}>
      <canvas ref={canvasRef} />
    </div>
  );
}

export function Horizon({ accent = "#f0883e", dark = false }: { accent?: string; dark?: boolean }) {
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grey: Rgb = dark ? [100, 100, 94] : [132, 132, 126];
    const warm = hexToRgb(accent);
    const colors = ramp(grey, warm, 10);
    const buckets = makeBuckets(colors.length, 4);

    const draw = () => {
      const { w: W, h: H, dpr } = sizeCanvas(wrap, canvas);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const R = Math.max(W * 0.85, 680);
      const cx = W / 2;
      const cy = R + H * 0.36;
      const rnd = mulberry32(42);
      const count = 4200;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * 0.88 + rnd() * Math.PI * 0.76;
        const rad = R * (0.86 + rnd() * 0.14);
        const sx = cx + Math.cos(ang) * rad;
        const sy = cy + Math.sin(ang) * rad;
        if (sx < -4 || sx > W + 4 || sy < 0 || sy > H + 4) continue;
        const distFromTop = Math.max(0, Math.min(1, 1 - sy / H));
        const ci = Math.min(colors.length - 1, Math.floor(distFromTop * colors.length));
        const ai = Math.min(3, Math.floor(distFromTop * 3.9));
        buckets.add(ci, ai, sx, sy, 1.35);
      }
      buckets.flush(ctx, colors);
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [accent, dark]);

  return (
    <div ref={wrapRef} className="sol-horizon" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
