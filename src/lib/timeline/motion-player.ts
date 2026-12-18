/**
 * Stick-figure motion stimuli: decode an animation in the player's JSON
 * format and draw it on a canvas, from a fixed camera.
 *
 * Unlike a clip viewer, it has no controls: a participant sees the motion,
 * cannot pause, seek or turn it.
 *
 * Format: { fps, n_frames, duration_s, scale, joints: string[],
 * side: ('L'|'R'|'C')[], bones: [i, j][], frames: int[] } with frames flat
 * (frame, joint, axis), axes forward / left / up, in shoulder widths times
 * `scale`.
 */

export type MotionAnim = {
	fps: number;
	n_frames: number;
	duration_s: number;
	scale?: number;
	joints: string[];
	side: string[];
	bones: [number, number][];
	frames: number[];
};

type Decoded = {
	F: Float32Array; nJ: number; nF: number; fps: number; dur: number;
	cx: number; cy: number; R: number; H: number; J: Record<string, number>;
	side: string[]; bones: [number, number][];
};

const PITCH = (10 * Math.PI) / 180;

export function decodeMotion(anim: MotionAnim): Decoded {
	const nJ = anim.joints.length, nF = anim.n_frames, s = anim.scale || 1000;
	const F = new Float32Array(anim.frames.length);
	for (let i = 0; i < F.length; i++) F[i] = anim.frames[i] / s;
	let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, zmax = 0;
	for (let i = 0; i < nF * nJ; i++) {
		const x = F[3 * i], y = F[3 * i + 1], z = F[3 * i + 2];
		if (x < x0) x0 = x;
		if (x > x1) x1 = x;
		if (y < y0) y0 = y;
		if (y > y1) y1 = y;
		if (z > zmax) zmax = z;
	}
	const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
	let R = 0;
	for (let i = 0; i < nF * nJ; i++) R = Math.max(R, Math.hypot(F[3 * i] - cx, F[3 * i + 1] - cy));
	const J: Record<string, number> = {};
	anim.joints.forEach((n, i) => (J[n] = i));
	return {
		F, nJ, nF, fps: anim.fps, dur: Math.max(anim.duration_s, 1 / anim.fps), cx, cy,
		R: Math.max(R, 1.6), H: Math.max(zmax, 4.2), J, side: anim.side, bones: anim.bones
	};
}

/** The camera when a config names none: front view, 260 px high. */
export const DEFAULT_VIEW = { yaw: 0, height: 260 } as const;

export type MotionView = { draw(t: number): void; resize(): void; attached(): boolean; duration: number };

/** A canvas in `host` that draws `anim` at time t (seconds, looped). */
export function createMotionView(host: HTMLElement, anim: MotionAnim, opts: { yaw: number; height: number; label: string }): MotionView {
	const A = decodeMotion(anim);
	const canvas = document.createElement('canvas');
	canvas.className = 'motion-canvas';
	canvas.setAttribute('role', 'img');
	canvas.setAttribute('aria-label', opts.label);
	host.appendChild(canvas);
	const ctx = canvas.getContext('2d')!;
	const yaw = (opts.yaw * Math.PI) / 180;
	let W = 0, dpr = 1, lastT = 0;
	const Hpx = opts.height;
	const cs = getComputedStyle(host);
	const v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d;
	const col = {
		bg: v('--motion-bg', '#f1efe9'), ink: v('--motion-ink', '#1d1b18'), left: v('--motion-left', '#6b665d'),
		grid: v('--motion-grid', '#e2ded4'), floor: v('--motion-floor', '#bdb7aa'), shadow: v('--motion-shadow', 'rgba(0,0,0,.14)')
	};

	function resize() {
		dpr = window.devicePixelRatio || 1;
		W = Math.max(120, host.clientWidth || 300);
		canvas.width = Math.round(W * dpr);
		canvas.height = Math.round(Hpx * dpr);
		canvas.style.width = '100%';
		canvas.style.height = Hpx + 'px';
		draw(lastT);
	}

	function draw(time: number) {
		lastT = time;
		if (!W) return;
		const t = ((time % A.dur) + A.dur) % A.dur;
		const u = Math.min(t * A.fps, A.nF - 1), i0 = Math.floor(u), i1 = Math.min(i0 + 1, A.nF - 1), a = u - i0;
		const F = A.F, nJ = A.nJ;
		const pt = (j: number): number[] => {
			const p = 3 * (i0 * nJ + j), q = 3 * (i1 * nJ + j);
			return [F[p] + (F[q] - F[p]) * a, F[p + 1] + (F[q + 1] - F[p + 1]) * a, F[p + 2] + (F[q + 2] - F[p + 2]) * a];
		};
		// Camera: orbit around the vertical axis through the centre of the
		// clip's floor area, looking slightly down.
		const ct = Math.cos(yaw), st = Math.sin(yaw), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
		const d = [cp * ct, cp * st, sp], r = [-st, ct, 0], up = [-sp * ct, -sp * st, cp];
		const Dc = 10 + A.R, T = [A.cx, A.cy, A.H * 0.5];
		const C = [T[0] + Dc * d[0], T[1] + Dc * d[1], T[2] + Dc * d[2]];
		const s = Math.min((W * 0.88) / (2 * A.R + 0.8), (Hpx * 0.84) / (A.H + 2 * A.R * sp + 0.5));
		const ox = W / 2, oy = Hpx / 2 + A.R * sp * s * 0.5;
		const proj = (p: number[]) => {
			const q = [p[0] - C[0], p[1] - C[1], p[2] - C[2]];
			const depth = -(q[0] * d[0] + q[1] * d[1] + q[2] * d[2]);
			const k = Dc / depth;
			return [ox + (q[0] * r[0] + q[1] * r[1]) * k * s, oy - (q[0] * up[0] + q[1] * up[1] + q[2] * up[2]) * k * s, depth];
		};
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.fillStyle = col.bg;
		ctx.fillRect(0, 0, W, Hpx);
		// Floor grid, one line per unit (shoulder width), and its front edge.
		const g0x = Math.floor(A.cx - A.R - 0.5), g1x = Math.ceil(A.cx + A.R + 0.5);
		const g0y = Math.floor(A.cy - A.R - 0.5), g1y = Math.ceil(A.cy + A.R + 0.5);
		ctx.lineWidth = 1;
		ctx.strokeStyle = col.grid;
		ctx.beginPath();
		for (let x = g0x; x <= g1x; x++) { const p = proj([x, g0y, 0]), q = proj([x, g1y, 0]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
		for (let y = g0y; y <= g1y; y++) { const p = proj([g0x, y, 0]), q = proj([g1x, y, 0]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
		ctx.stroke();
		const corners = [[g0x, g0y], [g1x, g0y], [g1x, g1y], [g0x, g1y]].map((c) => proj([c[0], c[1], 0]));
		let best = 0, bestY = -Infinity;
		for (let k = 0; k < 4; k++) { const m = (corners[k][1] + corners[(k + 1) % 4][1]) / 2; if (m > bestY) { bestY = m; best = k; } }
		ctx.lineWidth = 1.6;
		ctx.strokeStyle = col.floor;
		ctx.beginPath();
		ctx.moveTo(corners[best][0], corners[best][1]);
		ctx.lineTo(corners[(best + 1) % 4][0], corners[(best + 1) % 4][1]);
		ctx.stroke();
		// Shadow under the pelvis.
		const hip = pt(A.J.Hips), sh = proj([hip[0], hip[1], 0]);
		ctx.fillStyle = col.shadow;
		ctx.beginPath();
		ctx.ellipse(sh[0], sh[1], (0.55 * s * Dc) / sh[2], Math.max(1.5, ((0.55 * s * Dc) / sh[2]) * sp * 1.4), 0, 0, 2 * Math.PI);
		ctx.fill();
		// Bones, far ones first; the head is a disc beyond the head joint.
		const pts: number[][] = [];
		for (let j = 0; j < nJ; j++) pts.push(proj(pt(j)));
		const order = A.bones.map((b, k) => [k, (pts[b[0]][2] + pts[b[1]][2]) / 2]).sort((x, y) => y[1] - x[1]);
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		const lw = Math.max(2.2, 0.11 * s);
		const hj = pt(A.J.Head), nk = pt(A.J.Neck);
		const hv = [hj[0] - nk[0], hj[1] - nk[1], hj[2] - nk[2]], hn = Math.hypot(hv[0], hv[1], hv[2]) || 1;
		const hc = proj([hj[0] + (hv[0] / hn) * 0.22, hj[1] + (hv[1] / hn) * 0.22, hj[2] + (hv[2] / hn) * 0.22]);
		let headDone = false;
		const drawHead = () => {
			ctx.fillStyle = col.ink;
			ctx.beginPath();
			ctx.arc(hc[0], hc[1], (0.3 * s * Dc) / hc[2], 0, 2 * Math.PI);
			ctx.fill();
			headDone = true;
		};
		for (const [k, dep] of order) {
			if (!headDone && dep < hc[2]) drawHead();
			const b = A.bones[k];
			ctx.strokeStyle = A.side[b[1]] === 'L' ? col.left : col.ink;
			ctx.lineWidth = (lw * Dc) / dep;
			ctx.beginPath();
			ctx.moveTo(pts[b[0]][0], pts[b[0]][1]);
			ctx.lineTo(pts[b[1]][0], pts[b[1]][1]);
			ctx.stroke();
		}
		if (!headDone) drawHead();
	}

	resize();
	return { draw, resize, attached: () => canvas.isConnected, duration: A.dur };
}

/**
 * Play several views on one clock, so they stay in sync. Returns stop(). The
 * loop also stops by itself once a view's canvas has left the page.
 */
export function playTogether(views: MotionView[]): () => void {
	const t0 = performance.now();
	let raf = 0;
	const onResize = () => views.forEach((v) => v.resize());
	const stop = () => {
		cancelAnimationFrame(raf);
		window.removeEventListener('resize', onResize);
	};
	const frame = (now: number) => {
		if (!views.every((v) => v.attached())) {
			stop();
			return;
		}
		const t = (now - t0) / 1000;
		for (const v of views) v.draw(t);
		raf = requestAnimationFrame(frame);
	};
	raf = requestAnimationFrame(frame);
	window.addEventListener('resize', onResize);
	return stop;
}
