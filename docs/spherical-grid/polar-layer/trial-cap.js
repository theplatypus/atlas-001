// Injected in the page: a trial cap above 85.0511 degrees, on the globe only.
window.installCap = (opts = {}) => {
	const map = window.__atlas001Map;
	const LIM = 85.0511287798066;
	const erase = opts.erase ?? true;
	if (map.getLayer('trial-cap')) map.removeLayer('trial-cap');
	const detail = window.__atlas001Detail();
	const ringOf = (s) => (lon) =>
		Math.max(0, detail.elevation(((lon + 540) % 360) - 180, s * 84.99, opts.level ?? 0));
	const ss = (a, b, x) => {
		const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
		return t * t * (3 - 2 * t);
	};
	const hill = (lon, lat) =>
		2500 *
		Math.max(0, Math.sin((lon * Math.PI) / 60)) *
		ss(86, 87.5, Math.abs(lat)) *
		ss(90, 88.5, Math.abs(lat));
	const AROUND = 1024,
		RINGS = 40;
	const mesh = (s) => {
		const ring = ringOf(s),
			v = [],
			idx = [];
		for (let r = 0; r <= RINGS; r++) {
			const lat = LIM + ((90 - LIM) * r) / RINGS;
			for (let a = 0; a <= AROUND; a++) {
				const lon = -180 + (360 * a) / AROUND;
				const e = ring(lon) * ss(86.2, LIM, lat) + hill(lon, lat);
				v.push(lon, s * lat, e);
			}
		}
		const w = AROUND + 1;
		for (let r = 0; r < RINGS; r++)
			for (let a = 0; a < AROUND; a++) {
				const i = r * w + a;
				idx.push(i, i + 1, i + w, i + 1, i + w + 1, i + w);
			}
		// MapLibre's own cone: the ring at its height, the pole at 0.
		const cone = v.length / 3;
		for (let a = 0; a <= AROUND; a++) {
			const lon = -180 + (360 * a) / AROUND;
			v.push(lon, s * LIM, ring(lon));
		}
		for (let a = 0; a <= AROUND; a++) v.push(-180 + (360 * a) / AROUND, s * 90, 0);
		const from = idx.length;
		for (let a = 0; a < AROUND; a++) idx.push(cone + a, cone + a + 1, cone + a + w);
		return { v: new Float32Array(v), idx: new Uint32Array(idx), from };
	};
	const meshes = [mesh(1), mesh(-1)];
	let programs = new Map(),
		bufs;
	const build = (gl, sd) => {
		const key = sd.variantName;
		if (programs.has(key)) return programs.get(key);
		const vs = `#version 300 es
${sd.vertexShaderPrelude}
${sd.define}
in vec3 a_place; uniform float u_exaggeration; uniform float u_lift; uniform bool u_raised; out vec2 v_place;
void main(){ v_place=a_place.xy; float lat=radians(a_place.y), lon=radians(a_place.x);
 vec3 s=vec3(sin(lon)*cos(lat), sin(lat), cos(lon)*cos(lat));
 vec2 t=vec2(a_place.x/360.0+0.5, a_place.y>0.0?0.0:1.0);
 float e=a_place.z*u_exaggeration;
 gl_Position = u_raised ? interpolateProjectionFor3D(t,s,e) : interpolateProjection(t,s,0.0);
 // Nearer the eye by as much as ground u_lift metres higher, but at the same place on the screen.
 if (u_raised) { vec4 up = interpolateProjectionFor3D(t,s,e+u_lift); gl_Position.z = min(gl_Position.z, up.z/up.w*gl_Position.w); } }`;
		const fs = `#version 300 es
precision highp float; in vec2 v_place; out vec4 c; uniform int u_mode;
void main(){ if(u_mode==1){c=vec4(0.0);return;} float k=mod(floor(v_place.x/30.0)+floor(abs(v_place.y)),2.0);
 c = ${opts.plain ? 'vec4(1.0,0.0,1.0,1.0)' : 'k<0.5?vec4(1.0,0.0,1.0,1.0):vec4(0.75,0.0,0.85,1.0)'}; }`;
		const sh = (t, src) => {
			const s = gl.createShader(t);
			gl.shaderSource(s, src);
			gl.compileShader(s);
			if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
				throw new Error(gl.getShaderInfoLog(s) + '\n' + src.slice(0, 300));
			return s;
		};
		const p = gl.createProgram();
		gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
		gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
		gl.bindAttribLocation(p, 0, 'a_place');
		gl.linkProgram(p);
		if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
		const u = {};
		for (const n of [
			'u_projection_matrix',
			'u_projection_fallback_matrix',
			'u_projection_tile_mercator_coords',
			'u_projection_clipping_plane',
			'u_projection_transition',
			'u_exaggeration',
			'u_lift',
			'u_raised',
			'u_mode'
		])
			u[n] = gl.getUniformLocation(p, n);
		// A square at the far plane, to put the depth back to.
		const fv = sh(
			gl.VERTEX_SHADER,
			`#version 300 es
in vec3 a_place; void main(){ vec2 p=vec2(gl_VertexID==1?3.0:-1.0, gl_VertexID==2?3.0:-1.0); gl_Position=vec4(p,1.0,1.0)+0.0*vec4(a_place,0.0);} `
		);
		const ff = sh(
			gl.FRAGMENT_SHADER,
			`#version 300 es
precision highp float; out vec4 c; void main(){c=vec4(0.0);} `
		);
		const q = gl.createProgram();
		gl.attachShader(q, fv);
		gl.attachShader(q, ff);
		gl.bindAttribLocation(q, 0, 'a_place');
		gl.linkProgram(q);
		const out = { p, u, q };
		programs.set(key, out);
		return out;
	};
	window.__capError = null;
	window.__capFrames = 0;
	map.addLayer({
		id: 'trial-cap',
		type: 'custom',
		renderingMode: '3d',
		onAdd(_m, gl) {
			bufs = meshes.map((m) => {
				const vao = gl.createVertexArray();
				gl.bindVertexArray(vao);
				const vb = gl.createBuffer();
				gl.bindBuffer(gl.ARRAY_BUFFER, vb);
				gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW);
				gl.enableVertexAttribArray(0);
				gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
				const ib = gl.createBuffer();
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
				gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
				gl.bindVertexArray(null);
				return vao;
			});
		},
		render(gl, args) {
			try {
				if (args.shaderData.variantName === 'mercator') return;
				window.__capFrames++;
				const { p, u, q } = build(gl, args.shaderData),
					d = args.defaultProjectionData,
					raised = !!map.terrain;
				const range = gl.getParameter(gl.DEPTH_RANGE);
				gl.useProgram(p);
				gl.uniformMatrix4fv(u.u_projection_matrix, false, d.mainMatrix);
				gl.uniformMatrix4fv(u.u_projection_fallback_matrix, false, d.fallbackMatrix);
				gl.uniform4f(u.u_projection_tile_mercator_coords, ...d.tileMercatorCoords);
				gl.uniform4f(u.u_projection_clipping_plane, ...d.clippingPlane);
				gl.uniform1f(u.u_projection_transition, d.projectionTransition);
				gl.uniform1f(u.u_exaggeration, raised ? map.terrain.exaggeration : 0);
				gl.uniform1i(u.u_raised, raised ? 1 : 0);
				gl.disable(gl.CULL_FACE);
				gl.disable(gl.BLEND);
				meshes.forEach((m, i) => {
					gl.bindVertexArray(bufs[i]);
					const cap = () => {
						gl.uniform1i(u.u_mode, 0);
						gl.uniform1f(u.u_lift, 200);
						gl.drawElements(gl.TRIANGLES, m.from, gl.UNSIGNED_INT, 0);
					};
					if (!raised) {
						gl.disable(gl.DEPTH_TEST);
						cap();
						return;
					}
					gl.enable(gl.DEPTH_TEST);
					if (erase) {
						gl.colorMask(false, false, false, false);
						gl.depthMask(false);
						gl.depthFunc(gl.LEQUAL);
						gl.enable(gl.STENCIL_TEST);
						gl.stencilMask(0xff);
						gl.clearStencil(0);
						gl.clear(gl.STENCIL_BUFFER_BIT);
						gl.stencilFunc(gl.ALWAYS, 1, 0xff);
						gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
						gl.uniform1i(u.u_mode, 1);
						gl.uniform1f(u.u_lift, opts.lift ?? 4000);
						gl.drawElements(gl.TRIANGLES, m.idx.length - m.from, gl.UNSIGNED_INT, 4 * m.from);
						gl.useProgram(q);
						gl.stencilFunc(gl.EQUAL, 1, 0xff);
						gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
						gl.depthMask(true);
						gl.depthFunc(gl.ALWAYS);
						gl.depthRange(1, 1);
						gl.drawArrays(gl.TRIANGLES, 0, 3);
						gl.depthRange(range[0], range[1]);
						gl.clear(gl.STENCIL_BUFFER_BIT);
						gl.disable(gl.STENCIL_TEST);
						gl.colorMask(true, true, true, true);
						gl.useProgram(p);
						gl.depthFunc(gl.LEQUAL);
					}
					gl.depthMask(true);
					cap();
				});
				gl.bindVertexArray(null);
				const err = gl.getError();
				if (err) window.__capError = 'GL ' + err;
			} catch (e) {
				window.__capError = String(e);
			}
		}
	});
};
