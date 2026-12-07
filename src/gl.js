const VS = `attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`
// Push brush core: the inner 40% of the brush moves rigidly with the finger, the outer 60% blends.
// (>= 0.3 keeps shapes intact; <= 0.5 guarantees the warp never folds over with 0.3r segments.)
const PUSH_HARDNESS = 0.4
// Liquify displacement field: 16-bit fixed point per axis packed in RGBA8 (works on every WebGL1 phone)
const DISP = `vec2 dec(vec4 t){return vec2(t.r*65280.+t.g*255.-32768.,t.b*65280.+t.a*255.-32768.)/65535.;}
vec2 dispAt(sampler2D T,vec2 uv,vec2 sz){vec2 p=uv*sz-.5;vec2 i=floor(p),f=p-i;
  vec2 a=dec(texture2D(T,(i+.5)/sz)),b=dec(texture2D(T,(i+vec2(1.5,.5))/sz)),c=dec(texture2D(T,(i+vec2(.5,1.5))/sz)),d=dec(texture2D(T,(i+1.5)/sz));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}`
const FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex,uMask,uHair,uOrig;uniform float uHasOrig;
uniform vec3 uHairCol;uniform float uHairAmt,uT,uMotAmt,uProtect;uniform int uMot;
uniform sampler2D uDisp;uniform vec2 uDispSz;uniform float uLiq;
uniform vec2 uCrop,uSrc;
uniform float uRot,uAspect,uCompare;
uniform int uN;
uniform vec4 uOpA[24];
uniform vec2 uOpD[24];
uniform float uSharp,uVig,uFade,uSat,uExp,uCon,uHi,uSh,uWarm,uTint,uVib,uGrain,uSmooth,uTeeth,uEyes;
${DISP}
void main(){
  vec2 q=(vUv-.5)*uCrop;
  float c=cos(uRot),sn=sin(uRot);
  q=vec2(c*q.x-sn*q.y,sn*q.x+c*q.y);
  vec2 s=.5+q/uSrc;
  if(uCompare>.5){gl_FragColor=vec4(uHasOrig>.5?texture2D(uOrig,s).rgb:texture2D(uTex,s).rgb,1.);return;} // compare = the untouched original
  vec2 c0=vec2(.5);
  if(uMot==1)s=c0+(s-c0)/(1.+uMotAmt*.3*uT);
  else if(uMot==2)s=c0+(s-c0)/(1.+uMotAmt*.3*(1.-uT));
  else if(uMot==3)s=c0+(s-c0)/(1.+uMotAmt*.2)+vec2((uT-.5)*.15*uMotAmt,0.);
  else if(uMot==4)s=c0+(s-c0)/(1.+.05*uMotAmt)+vec2(sin(uT*180.),cos(uT*140.))*.006*uMotAmt;
  else if(uMot==5)s=c0+(s-c0)/(1.+uMotAmt*.06*(1.+sin(uT*25.13)));
  vec2 s0=s; // protect background: warps only move the person (mask G channel), the background stays straight
  if(uLiq>.5)s-=dispAt(uDisp,s,uDispSz); // liquify sits on top of reshape, so both stay aligned
  // mesh warp: each op = radial falloff, translate (uOpD) + scale (uOpA.w)
  for(int i=0;i<24;i++){
    if(i>=uN)break;
    vec2 d=s-uOpA[i].xy;d.x*=uAspect;
    float f=1.-smoothstep(0.,uOpA[i].z,length(d));
    s-=uOpD[i]*f+(s-uOpA[i].xy)*uOpA[i].w*f;
  }
  if(uProtect>.5)s=mix(s0,s,texture2D(uHair,s0).g);
  vec3 col=texture2D(uTex,s).rgb;
  if(uMot==6){vec2 go=vec2(sin(uT*90.)*.012*uMotAmt*step(.75,fract(uT*9.)),0.);col.r=texture2D(uTex,s+go).r;col.b=texture2D(uTex,s-go).b;}
  vec3 m=texture2D(uMask,s).rgb; // r=skin, g=teeth, b=eyes
  if(uSmooth>0.){
    vec2 tx=(1./uSrc)*3.*max(1.,uSrc.x/1200.);
    vec3 b=vec3(0.);float w=0.;
    for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
      vec3 t=texture2D(uTex,s+vec2(float(i),float(j))*tx).rgb;
      vec3 dc=t-col;
      float wt=exp(-dot(dc,dc)*40.)*exp(-float(i*i+j*j)*.15);
      b+=t*wt;w+=wt;
    }
    col=mix(col,b/w,clamp(uSmooth*m.r*.9,0.,1.));
  }
  if(uSharp>0.){vec2 t=1.5/uSrc;vec3 bl=(texture2D(uTex,s+vec2(t.x,0.)).rgb+texture2D(uTex,s-vec2(t.x,0.)).rgb+texture2D(uTex,s+vec2(0.,t.y)).rgb+texture2D(uTex,s-vec2(0.,t.y)).rgb)/4.;col+=(col-bl)*uSharp*1.5*(1.-.7*m.r*uSmooth);}
  float hm=texture2D(uHair,s).r;
  if(uHairAmt>0.&&hm>.01){float lh=dot(col,vec3(.299,.587,.114));col=mix(col,clamp(uHairCol*(.25+1.5*lh)+lh*lh*.2,0.,1.),hm*uHairAmt);}
  float l=dot(col,vec3(.299,.587,.114));
  col=mix(col,vec3(l),.6*uTeeth*m.g);
  col*=1.+.25*uTeeth*m.g+.25*uEyes*m.b;
  col*=pow(2.,uExp);
  col=(col-.5)*(1.+uCon)+.5;
  l=dot(col,vec3(.299,.587,.114));
  col+=uHi*smoothstep(.5,1.,l)*.3;
  col+=uSh*(1.-smoothstep(0.,.5,l))*.3;
  col.r+=uWarm*.1;col.b-=uWarm*.1;
  col.g-=uTint*.06;col.rb+=uTint*.03;
  float sat=max(col.r,max(col.g,col.b))-min(col.r,min(col.g,col.b));
  l=dot(col,vec3(.299,.587,.114));
  col=mix(vec3(l),col,1.+uVib*(1.-sat));
  l=dot(col,vec3(.299,.587,.114));col=mix(vec3(l),col,1.+uSat);
  col=col*(1.-uFade*.25)+uFade*.12;
  col*=1.-uVig*smoothstep(.3,.8,length(vUv-.5));
  float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
  col+=n*uGrain*.25;
  gl_FragColor=vec4(clamp(col,0.,1.),1.);
}`
const UMAP = { exposure:'uExp', contrast:'uCon', highlights:'uHi', shadows:'uSh', warmth:'uWarm', tint:'uTint', vibrance:'uVib', grain:'uGrain', sharpen:'uSharp', vignette:'uVig', fade:'uFade', saturation:'uSat', smooth:'uSmooth', teeth:'uTeeth', eyesBright:'uEyes' }

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, powerPreference: 'default' })
  if (!gl) throw new Error('WebGL is not available')
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o }
  const pr = gl.createProgram()
  gl.attachShader(pr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS))
  gl.linkProgram(pr); gl.useProgram(pr)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const locs = {}; const U = n => (locs[n] ??= gl.getUniformLocation(pr, n))
  const DAB = `precision highp float;varying vec2 vUv;uniform sampler2D uPrev;uniform vec2 uSz,uC,uD;uniform float uAsp,uR,uK,uHard;uniform int uMode;
${DISP}
vec2 enc(float v){float q=clamp(floor(v*65535.+32768.5),0.,65535.);float hi=floor(q/256.);return vec2(hi,q-hi*256.)/255.;}
void main(){
  vec2 uv=vUv,q=(uv-uC)*vec2(uAsp,1.);float t=clamp((1.-length(q)/uR)/(1.-uHard),0.,1.),f=t*t*(3.-2.*t);vec2 nd;
  if(uMode==4)nd=dispAt(uPrev,uv,uSz)*(1.-f*uK); // restore
  else{
    vec2 dl;
    if(uMode==0)dl=uD*f;                          // push: uD = strength * (finger - segment start), falloff around the finger
    else if(uMode==1)dl=(uv-uC)*f*uK;             // bloat
    else if(uMode==2)dl=-(uv-uC)*f*uK;            // pucker
    else{float a=f*uK,c=cos(a),s=sin(a);dl=(vec2(c*q.x-s*q.y,s*q.x+c*q.y)-q)/vec2(uAsp,1.);} // twirl
    nd=dispAt(uPrev,uv-dl,uSz)+dl;                // compose: already-moved pixels travel with the brush
  }
  nd=clamp(nd,-.49,.49);gl_FragColor=vec4(enc(nd.x),enc(nd.y));
}`
  const dabPr = gl.createProgram()
  gl.attachShader(dabPr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(dabPr, mk(gl.FRAGMENT_SHADER, DAB)); gl.linkProgram(dabPr)
  if (!gl.getProgramParameter(dabPr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(dabPr))
  const dlocs = {}; const D = n => (dlocs[n] ??= gl.getUniformLocation(dabPr, n))
  // field[0] is the live field shown on screen; field[1] is scratch. Each dab renders only the brush box into scratch, then copies it back.
  const dt = [gl.createTexture(), gl.createTexture(), gl.createTexture()], fbo = [gl.createFramebuffer(), gl.createFramebuffer(), gl.createFramebuffer()]
  let dsz = [2, 2], liqUsed = false, box = null, seg = null
  const attr = prog => { const l = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0) }
  const clearDisp = () => { for (let i = 0; i < 2; i++) { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[i]); gl.clearColor(128 / 255, 0, 128 / 255, 0); gl.clear(gl.COLOR_BUFFER_BIT) } gl.bindFramebuffer(gl.FRAMEBUFFER, null) }
  const texs = [gl.createTexture(), gl.createTexture(), gl.createTexture(), null, gl.createTexture()] // 0 photo, 1 face mask, 2 hair/person, 3 = liquify (own textures), 4 original for compare
  let hasOrig = false
  const upload = (unit, src) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texs[unit])
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  }
  const blank = document.createElement('canvas'); blank.width = blank.height = 1
  blank.getContext('2d').fillRect(0, 0, 1, 1)
  upload(1, blank); upload(2, blank)
  gl.uniform1i(U('uTex'), 0); gl.uniform1i(U('uMask'), 1); gl.uniform1i(U('uHair'), 2); gl.uniform1i(U('uOrig'), 4); upload(4, blank)
  let src = { w: 1, h: 1 }, last = null

  const api = {
    setImage(c) { upload(0, c); src = { w: c.videoWidth || c.width, h: c.videoHeight || c.height } },
    update(c) { upload(0, c) },
    patchImage(img, x, y) { // partial texture update for the heal brush (no full re-upload)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texs[0]); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, src.h - y - img.height, gl.RGBA, gl.UNSIGNED_BYTE, img)
    },
    liqInit() { // the field is <=1024px whatever the photo size, so memory and speed stay flat
      const k = Math.min(1, 1024 / Math.max(src.w, src.h)); dsz = [Math.max(2, Math.round(src.w * k)), Math.max(2, Math.round(src.h * k))]
      gl.activeTexture(gl.TEXTURE3)
      for (let i = 0; i < 3; i++) {
        gl.bindTexture(gl.TEXTURE_2D, dt[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, dsz[0], dsz[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
        for (const [pn, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, pn, v)
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[i]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dt[i], 0)
      }
      clearDisp(); liqUsed = false
    },
    liqReset() { clearDisp(); liqUsed = false },
    // one GPU pass over a field-texel box: scratch = f(prev), then copy the box back into the live field
    _pass(mode, prevTex, cx, cy, r, k, dx, dy, bx) {
      const { w, h } = src
      const x0 = Math.max(0, Math.floor(bx[0])), y0 = Math.max(0, Math.floor(bx[1])), x1 = Math.min(dsz[0], Math.ceil(bx[2])), y1 = Math.min(dsz[1], Math.ceil(bx[3]))
      if (x1 - x0 < 1 || y1 - y0 < 1) return
      box = box ? [Math.min(box[0], x0), Math.min(box[1], y0), Math.max(box[2], x1), Math.max(box[3], y1)] : [x0, y0, x1, y1]
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[1]); gl.viewport(0, 0, dsz[0], dsz[1]); gl.useProgram(dabPr); attr(dabPr)
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, y0, x1 - x0, y1 - y0)
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dt[prevTex])
      gl.uniform1i(D('uPrev'), 3); gl.uniform2f(D('uSz'), dsz[0], dsz[1]); gl.uniform2f(D('uC'), cx / w, 1 - cy / h); gl.uniform2f(D('uD'), dx / w, -dy / h)
      gl.uniform1f(D('uAsp'), w / h); gl.uniform1f(D('uR'), r / h); gl.uniform1f(D('uK'), k); gl.uniform1f(D('uHard'), mode === 0 ? PUSH_HARDNESS : 0); gl.uniform1i(D('uMode'), mode)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindTexture(gl.TEXTURE_2D, dt[0]); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x0, y0, x1 - x0, y1 - y0) // scratch box -> live field
      gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); liqUsed = true
    },
    _circle(cx, cy, rr) { const { w, h } = src, fx = cx / w * dsz[0], fy = (1 - cy / h) * dsz[1], fr = rr / h * dsz[1] + 3; return [fx - fr, fy - fr, fx + fr, fy + fr] },
    // mode 1 bloat, 2 pucker, 3 twirl, 4 restore. cx, cy, r are photo pixels (y down)
    liqDab(mode, cx, cy, r, k) { this._pass(mode, 0, cx, cy, r, k, 0, 0, this._circle(cx, cy, r)) },
    // Sticky push: the pixel under the finger at touch-down stays exactly under the finger.
    // A stroke is cut into short segments (max 0.3 x radius) so the warp can never fold over itself.
    pushBegin(x, y) { seg = { sx: x, sy: y, px: x, py: y } ; this._segStart() },
    _segStart() { // copy the live field around the segment start into the segment texture
      const { sx, sy, r } = seg; if (!r) return
      const b = this._circle(sx, sy, r * 1.7), x0 = Math.max(0, Math.floor(b[0])), y0 = Math.max(0, Math.floor(b[1])), x1 = Math.min(dsz[0], Math.ceil(b[2])), y1 = Math.min(dsz[1], Math.ceil(b[3]))
      if (x1 - x0 < 1 || y1 - y0 < 1) return
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[0]); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dt[2])
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x0, y0, x1 - x0, y1 - y0); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },
    pushTo(x, y, r, k) {
      if (!seg) return
      if (seg.r !== r) { seg.r = r; this._segStart() }
      const lim = .3 * r
      for (let guard = 0; guard < 400; guard++) {
        let tx = x, ty = y, ddx = x - seg.sx, ddy = y - seg.sy, d = Math.hypot(ddx, ddy), roll = d > lim
        if (roll) { tx = seg.sx + ddx / d * lim; ty = seg.sy + ddy / d * lim }
        const a = this._circle(seg.px, seg.py, r), b = this._circle(tx, ty, r) // restore where the brush was, draw where it is
        this._pass(0, 2, tx, ty, r, 1, k * (tx - seg.sx), k * (ty - seg.sy), [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])])
        seg.px = tx; seg.py = ty
        if (!roll) return
        seg.sx = tx; seg.sy = ty; this._segStart() // commit this segment and continue from here
      }
    },
    pushEnd() { seg = null },
    liqSize: () => dsz,
    liqBox() { const b = box; box = null; return b }, // field region touched since the last call
    // snapshots are { r: [x0, y0, x1, y1], b: Uint8Array } in field texels, rows bottom-up
    liqSnapshot(r = [0, 0, dsz[0], dsz[1]]) {
      const w = r[2] - r[0], h = r[3] - r[1], b = new Uint8Array(w * h * 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[0]); gl.readPixels(r[0], r[1], w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      return { r, b }
    },
    liqRestore({ r, b }) {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dt[0]); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, r[0], r[1], r[2] - r[0], r[3] - r[1], gl.RGBA, gl.UNSIGNED_BYTE, b); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); liqUsed = true
    },
    lost: () => gl.isContextLost(),
    setHair(c) { upload(2, c || blank) },
    setOriginal(c) { if (c) upload(4, c); else upload(4, blank); hasOrig = !!c },
    setMask(c) { upload(1, c || blank) },
    draw(o) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(pr); attr(pr)
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dt[0])
      gl.uniform1i(U('uDisp'), 3); gl.uniform2f(U('uDispSz'), dsz[0], dsz[1]); gl.uniform1f(U('uLiq'), liqUsed ? 1 : 0)
      const { w: sw, h: sh } = src
      const A = o.aspect || sw / sh
      let cw, ch
      if (sw / sh > A) { ch = sh; cw = ch * A } else { cw = sw; ch = cw / A }
      const r = (o.rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
      const k = Math.min(1, sw / (cw * c + ch * s), sh / (cw * s + ch * c))
      cw *= k; ch *= k
      const W = Math.max(1, Math.round(cw)), H = Math.max(1, Math.round(ch))
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
      gl.viewport(0, 0, canvas.width, canvas.height)
      last = { cw, ch, r, sw, sh }
      gl.uniform2f(U('uCrop'), cw, ch); gl.uniform2f(U('uSrc'), sw, sh)
      gl.uniform1f(U('uRot'), r); gl.uniform1f(U('uAspect'), sw / sh)
      gl.uniform1f(U('uCompare'), o.compare ? 1 : 0)
      gl.uniform1i(U('uN'), o.ops.n)
      gl.uniform4fv(U('uOpA'), o.ops.A); gl.uniform2fv(U('uOpD'), o.ops.D)
      for (const key in UMAP) gl.uniform1f(U(UMAP[key]), o.adj[key] || 0)
      const hr = o.hair || { col: [0, 0, 0], amt: 0 }, mo = o.mot || { id: 0, amt: 0, t: 0 }
      gl.uniform3fv(U('uHairCol'), hr.col); gl.uniform1f(U('uHairAmt'), hr.amt); gl.uniform1f(U('uProtect'), o.protect ? 1 : 0); gl.uniform1f(U('uHasOrig'), hasOrig ? 1 : 0)
      gl.uniform1i(U('uMot'), mo.id); gl.uniform1f(U('uMotAmt'), mo.amt); gl.uniform1f(U('uT'), mo.t)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    // display position (0..1, top-left origin) -> source pixel (ignores reshape warp)
    mapPoint(nx, ny) {
      const { cw, ch, r, sw, sh } = last
      const qx = (nx - .5) * cw, qy = (.5 - ny) * ch
      const x = Math.cos(r) * qx - Math.sin(r) * qy, y = Math.sin(r) * qx + Math.cos(r) * qy
      return [sw / 2 + x, sh - (sh / 2 + y)]
    },
  }
  api.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE)
  api.dispose = () => gl.getExtension('WEBGL_lose_context')?.loseContext() // free GPU memory of throwaway renderers
  api.liqInit() // give the field storage up front so nothing ever samples an empty texture
  return api
}


// ---- CPU helpers for liquify snapshots (the app keeps a CPU mirror of the field) ----
export const zeroField = (w, h) => { const b = new Uint8Array(w * h * 4); for (let i = 0; i < b.length; i += 4) { b[i] = 128; b[i + 2] = 128 } return { r: [0, 0, w, h], b } }
export function cropSnap(full, r) {
  const W = full.r[2], w = r[2] - r[0], h = r[3] - r[1], b = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) b.set(full.b.subarray(((r[1] + y) * W + r[0]) * 4, ((r[1] + y) * W + r[2]) * 4), y * w * 4)
  return { r, b }
}
export function pasteSnap(full, s) {
  const W = full.r[2], w = s.r[2] - s.r[0]
  for (let y = 0; y < s.r[3] - s.r[1]; y++) full.b.set(s.b.subarray(y * w * 4, (y + 1) * w * 4), ((s.r[1] + y) * W + s.r[0]) * 4)
}
// displacement (in source pixels) stored in the mirror at a source pixel; used to aim the heal brush after liquify
export function dispPx(full, x, y, sw, sh) {
  const W = full.r[2], H = full.r[3], fx = Math.min(W - 1, Math.max(0, Math.floor(x / sw * W))), fy = Math.min(H - 1, Math.max(0, Math.floor((1 - y / sh) * H))), i = (fy * W + fx) * 4, b = full.b
  return [((b[i] * 256 + b[i + 1]) - 32768) / 65535 * sw, -((b[i + 2] * 256 + b[i + 3]) - 32768) / 65535 * sh]
}
