const VS = `attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`
const FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex,uMask,uHair;
uniform vec3 uHairCol;uniform float uHairAmt,uT,uMotAmt;uniform int uMot;
uniform vec2 uCrop,uSrc;
uniform float uRot,uAspect,uCompare;
uniform int uN;
uniform vec4 uOpA[24];
uniform vec2 uOpD[24];
uniform float uSharp,uVig,uFade,uSat,uExp,uCon,uHi,uSh,uWarm,uTint,uVib,uGrain,uSmooth,uTeeth,uEyes;
void main(){
  vec2 q=(vUv-.5)*uCrop;
  float c=cos(uRot),sn=sin(uRot);
  q=vec2(c*q.x-sn*q.y,sn*q.x+c*q.y);
  vec2 s=.5+q/uSrc;
  if(uCompare>.5){gl_FragColor=vec4(texture2D(uTex,s).rgb,1.);return;}
  vec2 c0=vec2(.5);
  if(uMot==1)s=c0+(s-c0)/(1.+uMotAmt*.3*uT);
  else if(uMot==2)s=c0+(s-c0)/(1.+uMotAmt*.3*(1.-uT));
  else if(uMot==3)s=c0+(s-c0)/(1.+uMotAmt*.2)+vec2((uT-.5)*.15*uMotAmt,0.);
  else if(uMot==4)s=c0+(s-c0)/(1.+.05*uMotAmt)+vec2(sin(uT*180.),cos(uT*140.))*.006*uMotAmt;
  else if(uMot==5)s=c0+(s-c0)/(1.+uMotAmt*.06*(1.+sin(uT*25.13)));
  // mesh warp: each op = radial falloff, translate (uOpD) + scale (uOpA.w)
  for(int i=0;i<24;i++){
    if(i>=uN)break;
    vec2 d=s-uOpA[i].xy;d.x*=uAspect;
    float f=1.-smoothstep(0.,uOpA[i].z,length(d));
    s-=uOpD[i]*f+(s-uOpA[i].xy)*uOpA[i].w*f;
  }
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
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true })
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o }
  const pr = gl.createProgram()
  gl.attachShader(pr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS))
  gl.linkProgram(pr); gl.useProgram(pr)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const locs = {}; const U = n => (locs[n] ??= gl.getUniformLocation(pr, n))
  const texs = [gl.createTexture(), gl.createTexture(), gl.createTexture()]
  const upload = (unit, src) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texs[unit])
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  }
  const blank = document.createElement('canvas'); blank.width = blank.height = 1
  blank.getContext('2d').fillRect(0, 0, 1, 1)
  upload(1, blank); upload(2, blank)
  gl.uniform1i(U('uTex'), 0); gl.uniform1i(U('uMask'), 1); gl.uniform1i(U('uHair'), 2)
  let src = { w: 1, h: 1 }, last = null

  return {
    setImage(c) { upload(0, c); src = { w: c.videoWidth || c.width, h: c.videoHeight || c.height } },
    update(c) { upload(0, c) },
    setHair(c) { upload(2, c || blank) },
    setMask(c) { upload(1, c || blank) },
    draw(o) {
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
      gl.uniform3fv(U('uHairCol'), hr.col); gl.uniform1f(U('uHairAmt'), hr.amt)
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
}
