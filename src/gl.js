const VS = `attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`
// Push brush: a small firm centre (20%) so what is under the finger follows it, then a long C2-smooth falloff
// (smootherstep) so there is no visible edge or ridge where the brush ends.
const PUSH_HARDNESS = 0.3
// Liquify displacement field: 16-bit fixed point per axis packed in RGBA8 (works on every WebGL1 phone)
const DISP = `vec2 dec(vec4 t){return vec2(t.r*65280.+t.g*255.-32768.,t.b*65280.+t.a*255.-32768.)/65535.;}
vec2 dispAt(sampler2D T,vec2 uv,vec2 sz){vec2 p=uv*sz-.5;vec2 i=floor(p),f=p-i;
  vec2 a=dec(texture2D(T,(i+.5)/sz)),b=dec(texture2D(T,(i+vec2(1.5,.5))/sz)),c=dec(texture2D(T,(i+vec2(.5,1.5))/sz)),d=dec(texture2D(T,(i+1.5)/sz));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
vec4 bsw(float t){float t2=t*t,t3=t2*t;return vec4((1.-t)*(1.-t)*(1.-t),3.*t3-6.*t2+4.,-3.*t3+3.*t2+3.*t+1.,t3)/6.;}
vec2 dispSmooth(sampler2D T,vec2 uv,vec2 sz){vec2 p=uv*sz-.5;vec2 i=floor(p),f=p-i;vec4 wx=bsw(f.x),wy=bsw(f.y);vec2 r=vec2(0.);
  for(int y=0;y<4;y++){float wyv=y==0?wy.x:y==1?wy.y:y==2?wy.z:wy.w;for(int x=0;x<4;x++){float wxv=x==0?wx.x:x==1?wx.y:x==2?wx.z:wx.w;r+=dec(texture2D(T,(i+vec2(float(x)-.5,float(y)-.5))/sz))*wxv*wyv;}}
  return r;}`
const FS = extra => `#extension GL_OES_standard_derivatives : enable
#define EXTRA ${extra ? 1 : 0}
precision highp float;
varying vec2 vUv;
const vec3 LW=vec3(.299,.587,.114);
uniform float uWhites,uBlacks,uDehaze,uShine,uUnderEye,uVasc,uVeinTone,uDef,uTexProt,uRelight,uRim,uSplitX,uFlip,uHslOn,uSplitBal;
uniform vec2 uLight;uniform vec3 uHsl[8];uniform vec3 uSplitHi,uSplitSh;
#if EXTRA
// 9: blurred luminance at 3 scales (r medium, g large, b extra large), 10: vascularity brush, 11: tone-curve LUT, 12: under-eye mask
uniform sampler2D uBand,uVm,uLut,uAux;uniform float uHasBand,uVmOn,uLutOn,uHasAux,uShowVm;uniform vec2 uBandSz;
#endif
vec3 rgb2hsl(vec3 c){float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)),l=(mx+mn)*.5,d=mx-mn;if(d<1e-5)return vec3(0.,0.,l);
  float s=l>.5?d/(2.-mx-mn):d/(mx+mn);float h=c.r==mx?(c.g-c.b)/d+(c.g<c.b?6.:0.):c.g==mx?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.;return vec3(h/6.,s,l);}
float h2c(float p,float q,float t){t=fract(t);if(t<1./6.)return p+(q-p)*6.*t;if(t<.5)return q;if(t<2./3.)return p+(q-p)*(2./3.-t)*6.;return p;}
vec3 hsl2rgb(vec3 h){if(h.y<1e-5)return vec3(h.z);float q=h.z<.5?h.z*(1.+h.y):h.z+h.y-h.z*h.y,p=2.*h.z-q;return vec3(h2c(p,q,h.x+1./3.),h2c(p,q,h.x),h2c(p,q,h.x-1./3.));}
// textures: 0 photo, 1 face mask (r skin, g teeth, b eyes), 2 person seg (r hair, g person, b body skin), 3 liquify field,
// 4 original (compare), 5 protect brush mask, 6 smoothed skin layer, 7 hair-removed layer
uniform sampler2D uTex,uMask,uSeg,uDisp,uOrig,uFrz,uLow,uClean;
uniform float uHasOrig,uHasSeg,uHasLow,uHasClean,uLiq,uFrzOn,uShowFrz,uProtect;
uniform vec3 uHairCol;uniform float uHairAmt,uT,uMotAmt;uniform int uMot;
uniform vec2 uDispSz,uCrop,uSrc;
uniform float uRot,uAspect,uCompare;
uniform sampler2D uShape;uniform vec2 uShapeSz;uniform float uHasShape;   // face + body reshape: one smooth, pre-blurred displacement field
uniform float uSharp,uVig,uFade,uSat,uExp,uCon,uHi,uSh,uWarm,uTint,uVib,uGrain,uSmooth,uSmoothBody,uTeeth,uEyes,uHairRm,uBgBlur,uBgBW,uBgDim,uNoise;
// Catmull-Rom (bicubic) photo sampling in 9 bilinear taps: sharper than bilinear where the photo is enlarged
vec3 texCubic(sampler2D T,vec2 uv,vec2 sz){vec2 p=uv*sz,tc=floor(p-.5)+.5,f=p-tc;
  vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,o12=w2/w12;
  vec2 t0=(tc-1.)/sz,t3=(tc+2.)/sz,t12=(tc+o12)/sz;
  vec3 r=texture2D(T,vec2(t0.x,t0.y)).rgb*w0.x*w0.y+texture2D(T,vec2(t12.x,t0.y)).rgb*w12.x*w0.y+texture2D(T,vec2(t3.x,t0.y)).rgb*w3.x*w0.y
   +texture2D(T,vec2(t0.x,t12.y)).rgb*w0.x*w12.y+texture2D(T,vec2(t12.x,t12.y)).rgb*w12.x*w12.y+texture2D(T,vec2(t3.x,t12.y)).rgb*w3.x*w12.y
   +texture2D(T,vec2(t0.x,t3.y)).rgb*w0.x*w3.y+texture2D(T,vec2(t12.x,t3.y)).rgb*w12.x*w3.y+texture2D(T,vec2(t3.x,t3.y)).rgb*w3.x*w3.y;
  return clamp(r,0.,1.);}
float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
${DISP}
float sstep(float a,float b,float x){return smoothstep(a,b,x);}
void main(){
  vec2 q=(vUv-.5)*uCrop;vec2 qpx=q;   // full-resolution output pixel position (used for grain)
  if(uFlip>.5)q.x=-q.x;
  float c=cos(uRot),sn=sin(uRot);
  q=vec2(c*q.x-sn*q.y,sn*q.x+c*q.y);
  vec2 s=.5+q/uSrc;
  if(uCompare>.5||vUv.x<uSplitX){gl_FragColor=vec4(uHasOrig>.5?texture2D(uOrig,s).rgb:texture2D(uTex,s).rgb,1.);return;}
  vec2 c0=vec2(.5);
  if(uMot==1)s=c0+(s-c0)/(1.+uMotAmt*.3*uT);
  else if(uMot==2)s=c0+(s-c0)/(1.+uMotAmt*.3*(1.-uT));
  else if(uMot==3)s=c0+(s-c0)/(1.+uMotAmt*.2)+vec2((uT-.5)*.15*uMotAmt,0.);
  else if(uMot==4)s=c0+(s-c0)/(1.+.05*uMotAmt)+vec2(sin(uT*180.),cos(uT*140.))*.006*uMotAmt;
  else if(uMot==5)s=c0+(s-c0)/(1.+uMotAmt*.06*(1.+sin(uT*25.13)));
  vec2 s0=s;
  if(uLiq>.5)s-=dispSmooth(uDisp,s,uDispSz);
  if(uHasShape>.5)s-=dispSmooth(uShape,s,uShapeSz);
  if(uFrzOn>.5)s=mix(s,s0,texture2D(uFrz,s0).r);
  // how much this spot is being enlarged by the warps (1 = not at all)
  float mag=1.;
#ifdef GL_OES_standard_derivatives
  vec2 ax=dFdx(s0)*uSrc,ay=dFdy(s0)*uSrc,bx=dFdx(s)*uSrc,by=dFdy(s)*uSrc;
  mag=sqrt(abs(ax.x*ay.y-ax.y*ay.x)/max(abs(bx.x*by.y-bx.y*by.x),1e-9));
#endif
  float grow=clamp((mag-1.04)*2.5,0.,1.);
  vec3 col=texture2D(uTex,s).rgb;
  if(grow>0.){ // enlarged: sharper resampling, and the magnified grain is cleaned so fresh grain can replace it
    vec2 g1=vec2(.9,.0)/uSrc,g2=vec2(0.,.9)/uSrc;
    vec3 cl=(texCubic(uTex,s,uSrc)*2.+texture2D(uTex,s+g1).rgb+texture2D(uTex,s-g1).rgb+texture2D(uTex,s+g2).rgb+texture2D(uTex,s-g2).rgb)/6.;
    col=mix(col,mix(texCubic(uTex,s,uSrc),cl,clamp(mag-1.,0.,.85)),grow);
  }
  if(uProtect>.5&&uHasSeg>.5){                           // layered: the person is warped over an untouched background
    float a=smoothstep(.3,.7,max(texture2D(uSeg,s).g,texture2D(uSeg,s0).g)); // narrow edge = no double image next to the body
    col=mix(texture2D(uTex,s0).rgb,col,a);grow*=a;           // protected background did not move: no grain fix needed there
  }
  if(uMot==6){vec2 go=vec2(sin(uT*90.)*.012*uMotAmt*step(.75,fract(uT*9.)),0.);col.r=texture2D(uTex,s+go).r;col.b=texture2D(uTex,s-go).b;}
  vec3 m=texture2D(uMask,s).rgb;
  vec3 sg=uHasSeg>.5?texture2D(uSeg,s).rgb:vec3(0.);
  float skin=clamp(max(m.r,sg.b),0.,1.);                 // faces (all of them) + arms, chest, legs
  float smoothW=clamp(uSmooth*m.r+uSmoothBody*sg.b,0.,1.); // face and body skin are smoothed separately
  float edited=grow;                                     // how much of the photo's natural grain this pixel lost
  vec2 px=1./uSrc;
  float hairness=0.;
  if(uHairRm>0.&&uHasClean>.5){
    vec3 cl=texture2D(uClean,s).rgb;
    hairness=smoothstep(.015,.075,dot(cl-col,vec3(.299,.587,.114)))*clamp(skin*1.2,0.,1.); // strands are darker than the skin around them
    float hk=clamp(hairness*(.35+uHairRm*.9),0.,1.);col=mix(col,cl,hk);edited=max(edited,hk*.8);
  }
  if(smoothW>0.&&uHasLow>.5){
    vec3 t0=texture2D(uTex,s).rgb,bl=(texture2D(uTex,s+vec2(px.x*1.5,0.)).rgb+texture2D(uTex,s-vec2(px.x*1.5,0.)).rgb+texture2D(uTex,s+vec2(0.,px.y*1.5)).rgb+texture2D(uTex,s-vec2(0.,px.y*1.5)).rgb)*.25;
    vec3 detail=(t0-bl)*(1.-hairness);  // keep pores, drop removed hair
    vec3 sm=texture2D(uLow,s).rgb+detail*.38;
    col=mix(col,sm,smoothW);edited=max(edited,smoothW*.7);
  }
  if(uSharp>0.){vec2 t=1.5*px;vec3 bl=(texture2D(uTex,s+vec2(t.x,0.)).rgb+texture2D(uTex,s-vec2(t.x,0.)).rgb+texture2D(uTex,s+vec2(0.,t.y)).rgb+texture2D(uTex,s-vec2(0.,t.y)).rgb)/4.;col+=(texture2D(uTex,s).rgb-bl)*uSharp*1.5*(1.-.8*smoothW);}
  if(uShine>0.&&uHasLow>.5){                              // shine / oil: pull bright specular spots on facial skin toward the even skin tone
    vec3 lo=texture2D(uLow,s).rgb;float lc=dot(col,LW),ex=lc-dot(lo,LW);
    float k=uShine*m.r*clamp(smoothstep(.01,.08,ex)+smoothstep(.62,.92,lc)*.5,0.,1.);col=mix(col,lo*.98+(col-lo)*.25,k);
  }
#if EXTRA
  if(uUnderEye>0.&&uHasAux>.5){float ue=texture2D(uAux,s).r;col+=(col*.15+vec3(.012,.008,0.))*uUnderEye*ue;}
  if((uVasc>0.||uDef>0.)&&uHasBand>.5){                  // vascularity & definition: frequency-separated local contrast on skin only
    float w=uVmOn>.5?texture2D(uVm,s0).r:sg.b*(1.-m.r);
    if(w>.001){
      float lp=dot(texture2D(uTex,s).rgb,LW);
      float lf=(lp*4.+dot(texture2D(uTex,s+vec2(px.x,0.)).rgb,LW)+dot(texture2D(uTex,s-vec2(px.x,0.)).rgb,LW)+dot(texture2D(uTex,s+vec2(0.,px.y)).rgb,LW)+dot(texture2D(uTex,s-vec2(0.,px.y)).rgb,LW))/8.;
      vec3 bd=texture2D(uBand,s).rgb;
      float v=mix(lp,lf,uTexProt)-bd.r;                   // fine-medium band: veins and striations (negative = a groove)
      float th=uNoise*(.8+2.2*uTexProt)+.002;v=sign(v)*max(abs(v)-th,0.);   // texture protection: grain and pores stay as they are
      float d=clamp(bd.r-bd.g,-.15,.15);                  // medium-large band: muscle shading
      v=clamp(v,-.09,.06)*(1.-smoothstep(.07,.17,abs(d))); // no halos along strong outlines
      float L0=max(lp,.04);
      float dl=(min(v,0.)*(1.9+1.5*uVeinTone)+max(v,0.)*.8)*uVasc+d*1.5*uDef;
      col*=1.+clamp(dl/L0,-.45,.45)*w;
      col=mix(col,col*vec3(.94,.975,1.025),clamp(-v*16.,0.,1.)*uVeinTone*uVasc*w); // cooler, deeper vein shadows; skin around keeps its warmth
    }
  }
  if((uRelight>0.||uRim>0.)&&uHasSeg>.5){                 // relight: the person's outline gives a rounded body shape; light it from one side + rim light
    float pm=smoothstep(.25,.7,sg.g);
    float gx=0.,gy=0.;
    for(int k=1;k<=3;k++){float r=.011*float(k);vec2 ex=vec2(r/uAspect,0.),ey=vec2(0.,r);
      gx+=texture2D(uSeg,s+ex).g-texture2D(uSeg,s-ex).g;gy+=texture2D(uSeg,s+ey).g-texture2D(uSeg,s-ey).g;}
    vec3 nr=normalize(vec3(-gx,-gy,1.1));vec3 L3=normalize(vec3(uLight*.8,.6));
    float lam=clamp(dot(nr,L3)-L3.z,-.6,.5),ramp=clamp(dot(vec2((s.x-.5)*uAspect,s.y-.5),uLight)*1.3,-.5,.5);
    col*=1.+uRelight*pm*(lam*.85+ramp*.4);
    col*=1.-uRelight*.18*(1.-pm);                        // background falls off a little: more depth
    vec2 off=vec2(uLight.x/uAspect,uLight.y)*.012;
    float rim=pm*(1.-smoothstep(.25,.65,texture2D(uSeg,s+off).g));
    col+=uRim*rim*vec3(1.,.97,.93)*(.25+.55*dot(col,LW));
  }
#endif
  float hm=sg.r;
  if(uHairAmt>0.&&hm>.01){float lh=dot(col,vec3(.299,.587,.114));col=mix(col,clamp(uHairCol*(.25+1.5*lh)+lh*lh*.2,0.,1.),hm*uHairAmt);}
  if(uHasSeg>.5&&(uBgBlur>0.||uBgBW>0.||uBgDim>0.)){     // background tools: everything that is not a person
    float bg=1.-sg.g;
    if(uBgBlur>0.&&bg>.01){
      vec3 acc=vec3(0.);float ws=0.;float rr=uBgBlur*.018;
      for(int i=0;i<24;i++){float fi=float(i);float ang=fi*2.39996;float rad=rr*sqrt((fi+.5)/24.);
        vec2 o=vec2(cos(ang)*rad/uAspect,sin(ang)*rad);float w=1.-texture2D(uSeg,s+o).g;acc+=texture2D(uTex,s+o).rgb*w;ws+=w;}
      if(ws>.01){float bw=bg*sstep(0.,.15,uBgBlur);col=mix(col,acc/ws,bw);edited=max(edited,bw*.9);}
    }
    float lb=dot(col,vec3(.299,.587,.114));col=mix(col,vec3(lb),uBgBW*bg);col*=1.-uBgDim*.65*bg;
  }
  if(edited>0.&&uNoise>0.){float gn=(hash(floor(qpx)+.37)+hash(floor(qpx)*1.31+7.1)-1.);col+=gn*uNoise*1.6*edited;}
  float l=dot(col,vec3(.299,.587,.114));
  col=mix(col,vec3(l),.6*uTeeth*m.g);
  col*=1.+.25*uTeeth*m.g+.25*uEyes*sstep(.5,.9,m.b);
  col*=pow(2.,uExp);
  col=(col-.5)*(1.+uCon)+.5;
  if(uDehaze!=0.){l=dot(col,LW);
    if(uDehaze>0.){float a=uDehaze*.1;col=(col-a)/(1.-a);col=mix(vec3(dot(col,LW)),col,1.+uDehaze*.18);}
    else col=mix(col,vec3(.78,.8,.82)*(.6+.4*l),-uDehaze*.35);}
  l=dot(col,vec3(.299,.587,.114));
  col+=uHi*smoothstep(.5,1.,l)*.3;
  col+=uSh*(1.-smoothstep(0.,.5,l))*.3;
  l=dot(col,LW);
  col+=uWhites*smoothstep(.6,1.,l)*.22;
  col+=uBlacks*(1.-smoothstep(0.,.32,l))*.14;
  col.r+=uWarm*.1;col.b-=uWarm*.1;
  col.g-=uTint*.06;col.rb+=uTint*.03;
  float sat=max(col.r,max(col.g,col.b))-min(col.r,min(col.g,col.b));
  l=dot(col,vec3(.299,.587,.114));
  col=mix(vec3(l),col,1.+uVib*(1.-sat));
  l=dot(col,vec3(.299,.587,.114));col=mix(vec3(l),col,1.+uSat);
  if(uHslOn>.5){                                          // HSL mixer: 8 colour bands with soft overlaps
    vec3 h=rgb2hsl(clamp(col,0.,1.));float hd=h.x*360.,ws=0.,dh=0.,ds=0.,dl=0.;
    for(int i=0;i<8;i++){float ce=i==0?0.:i==1?30.:i==2?60.:i==3?120.:i==4?180.:i==5?225.:i==6?270.:315.;
      float dd=abs(mod(hd-ce+180.,360.)-180.),w=1.-smoothstep(0.,i<3?32.:50.,dd);dh+=uHsl[i].x*w;ds+=uHsl[i].y*w;dl+=uHsl[i].z*w;ws+=w;}
    if(ws>0.){dh/=max(ws,1.);ds/=max(ws,1.);dl/=max(ws,1.);
      vec3 o=hsl2rgb(vec3(h.x+dh*30./360.,clamp(h.y*(1.+ds),0.,1.),h.z));
      o*=1.+dl*.35*smoothstep(0.,.25,h.y);col=mix(col,o,smoothstep(0.,.06,h.y));}
  }
  l=dot(col,LW);
  {float pv=.5+uSplitBal*.25,wh=smoothstep(pv-.3,pv+.3,l);col+=uSplitHi*wh+uSplitSh*(1.-wh);}
#if EXTRA
  if(uLutOn>.5){vec3 cc=clamp(col,0.,1.)*(255./256.)+.5/256.;col=vec3(texture2D(uLut,vec2(cc.r,.5)).r,texture2D(uLut,vec2(cc.g,.5)).g,texture2D(uLut,vec2(cc.b,.5)).b);}
#endif
  col=col*(1.-uFade*.25)+uFade*.12;
  col*=1.-uVig*smoothstep(.3,.8,length(vUv-.5));
  float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
  col+=n*uGrain*.25;
  if(uShowFrz>.5){float f=texture2D(uFrz,s0).r;col=mix(col,vec3(1.,.25,.3),f*.45);}
#if EXTRA
  if(uShowVm>.5){float f=texture2D(uVm,s0).r;col=mix(col,vec3(.35,.55,1.),f*.42);}
#endif
  gl_FragColor=vec4(clamp(col,0.,1.),1.);
}`
// prepass shaders: hair removal (grey closing = brightest then darkest nearby sample) and edge-aware skin blur
const PRE_CLOSE = `precision highp float;varying vec2 vUv;uniform sampler2D uS;uniform vec2 uPx;uniform float uR,uMax;
float L(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){vec3 best=texture2D(uS,vUv).rgb;float bl=L(best);
  for(int i=0;i<16;i++){float fi=float(i);float a=fi*.7854+(fi>7.5?.3927:0.);float r=fi>7.5?uR*.55:uR;
    vec3 c=texture2D(uS,vUv+vec2(cos(a),sin(a))*r*uPx).rgb;float lc=L(c);
    if(uMax>.5?lc>bl:lc<bl){best=c;bl=lc;}}
  gl_FragColor=vec4(best,1.);}`
const PRE_BLUR3 = `precision highp float;varying vec2 vUv;uniform sampler2D uS;uniform vec2 uPx;
void main(){vec3 a=vec3(0.);for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)a+=texture2D(uS,vUv+vec2(float(i),float(j))*uPx).rgb*(i==0&&j==0?4.:(i==0||j==0?2.:1.));gl_FragColor=vec4(a/16.,1.);}`
const PRE_BIL = `precision highp float;varying vec2 vUv;uniform sampler2D uS;uniform vec2 uDir;
void main(){vec3 c0=texture2D(uS,vUv).rgb;vec3 acc=vec3(0.);float ws=0.;
  for(int i=-8;i<=8;i++){float fi=float(i);vec3 c=texture2D(uS,vUv+uDir*fi).rgb;vec3 d=c-c0;float w=exp(-fi*fi/32.)*exp(-dot(d,d)*55.);acc+=c*w;ws+=w;}
  gl_FragColor=vec4(acc/ws,1.);}`
// three blurs of the luminance at once (r medium, g large, b extra large); uK = step per channel in source pixels
const PRE_G3 = `precision highp float;varying vec2 vUv;uniform sampler2D uS;uniform vec2 uD;uniform vec3 uK;uniform float uLum;
void main(){vec3 acc=vec3(0.);float ws=0.;const vec3 LW=vec3(.299,.587,.114);
  for(int i=-6;i<=6;i++){float fi=float(i),w=exp(-fi*fi/18.);
    vec3 a=texture2D(uS,vUv+uD*fi*uK.x).rgb,b=texture2D(uS,vUv+uD*fi*uK.y).rgb,c=texture2D(uS,vUv+uD*fi*uK.z).rgb;
    acc+=(uLum>.5?vec3(dot(a,LW),dot(b,LW),dot(c,LW)):vec3(a.r,b.g,c.b))*w;ws+=w;}
  gl_FragColor=vec4(acc/ws,1.);}`
const UMAP = { exposure:'uExp', contrast:'uCon', highlights:'uHi', shadows:'uSh', warmth:'uWarm', tint:'uTint', vibrance:'uVib', grain:'uGrain', sharpen:'uSharp', vignette:'uVig', fade:'uFade', saturation:'uSat', smooth:'uSmooth', smoothBody:'uSmoothBody', teeth:'uTeeth', eyesBright:'uEyes', hairRemove:'uHairRm', bgBlur:'uBgBlur', bgBW:'uBgBW', bgDim:'uBgDim', whites:'uWhites', blacks:'uBlacks', dehaze:'uDehaze', shine:'uShine', underEye:'uUnderEye', vasc:'uVasc', veinTone:'uVeinTone', definition:'uDef', texProt:'uTexProt', relight:'uRelight', rim:'uRim' }

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, powerPreference: 'default' })
  if (!gl) throw new Error('WebGL is not available')
  gl.getExtension('OES_standard_derivatives') // lets the shader measure how much each spot is enlarged
  let noise = 0
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o }
  const units = gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), EXTRA = units >= 13 // vascularity, relight, curves and under-eye need 13 texture units (every current phone has 16)
  const pr = gl.createProgram()
  gl.attachShader(pr, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS(EXTRA)))
  gl.linkProgram(pr); gl.useProgram(pr)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const locs = {}; const U = n => (locs[n] ??= gl.getUniformLocation(pr, n))
  const DAB = `precision highp float;varying vec2 vUv;uniform sampler2D uPrev;uniform vec2 uSz,uC,uD;uniform float uAsp,uR,uK,uHard;uniform int uMode;uniform vec4 uBox;
${DISP}
vec2 enc(float v){float q=clamp(floor(v*65535.+32768.5),0.,65535.);float hi=floor(q/256.);return vec2(hi,q-hi*256.)/255.;}
void main(){
  vec2 uv=vUv,q=(uv-uC)*vec2(uAsp,1.);float t=clamp((1.-length(q)/uR)/(1.-uHard),0.,1.),f=t*t*t*(t*(t*6.-15.)+10.);vec2 nd;
  if(uMode==5){float st=max(1.,floor(uR*uSz.y*.16+.5));vec2 a=vec2(0.);float ws=0.;   // relax: irons out ripples (scale tied to the brush size)
    for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){float w=exp(-float(i*i+j*j)*.35);a+=dec(texture2D(uPrev,(floor(uv*uSz)+.5+vec2(float(i),float(j))*st)/uSz))*w;ws+=w;}
    vec2 tc=floor(uv*uSz)+.5;float e=min(min(tc.x-uBox.x,uBox.z-tc.x),min(tc.y-uBox.y,uBox.w-tc.y));
    vec2 c=dec(texture2D(uPrev,tc/uSz));nd=mix(c,a/ws,uK*smoothstep(0.,2.*st,e));} // fades to 0 at the box edge: no seams
  else if(uMode==4)nd=dispAt(uPrev,uv,uSz)*(1.-f*uK); // restore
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
  const texs = [gl.createTexture(), gl.createTexture(), gl.createTexture(), null, gl.createTexture(), gl.createTexture()] // 0 photo, 1 face mask, 2 person seg, 3 liquify (own), 4 original, 5 protect brush
  let hasOrig = false, hasSeg = false, frzUsed = false, frzH = 1
  // ---- prepass layers (computed once per photo, so sliders stay instant) ----
  const mkProg = fs => { const pg = gl.createProgram(); gl.attachShader(pg, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(pg, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pg); if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pg)); const L = {}; return { pg, U: n => (L[n] ??= gl.getUniformLocation(pg, n)) } }
  const closeP = mkProg(PRE_CLOSE), bilP = mkProg(PRE_BIL), blurP = mkProg(PRE_BLUR3), g3P = mkProg(PRE_G3)
  const shapeTex = units > 8 ? gl.createTexture() : null
  // extra layers: 9 band (blurred luminance), 10 vascularity brush, 11 curves LUT, 12 under-eye mask
  const xt = { vm: gl.createTexture(), lut: gl.createTexture(), aux: gl.createTexture() }
  let hasBand = false, vmOn = false, vmH = 1, lutOn = false, hasAux = false
  let hasShape = false, shapeSz = [1, 1]
  const layer = () => ({ t: gl.createTexture(), f: gl.createFramebuffer(), w: 0, h: 0 })
  const L = { cA: layer(), cB: layer(), lA: layer(), lB: layer(), bA: layer(), bB: layer() }
  let hasLow = false, hasClean = false
  const sizeLayer = (o, w, h) => {
    if (o.w === w && o.h === h) return
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, o.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    for (const [pn, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, pn, v)
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    o.w = w; o.h = h
  }
  const runPass = (P, srcTex, dst, set) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); gl.useProgram(P.pg); attr(P.pg)
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, srcTex); gl.uniform1i(P.U('uS'), 7); set(P.U)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  const upload = (unit, src) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texs[unit])
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  }
  const upX = (unit, tex, srcOrW, h, data) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !data)
    if (data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, srcOrW, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcOrW)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  }
  const blank = document.createElement('canvas'); blank.width = blank.height = 1
  blank.getContext('2d').fillRect(0, 0, 1, 1)
  upload(1, blank); upload(2, blank); upload(4, blank); upload(5, blank)
  if (EXTRA) { upX(10, xt.vm, blank); upX(11, xt.lut, blank); upX(12, xt.aux, blank) }
  gl.useProgram(pr)
  ;[['uTex', 0], ['uMask', 1], ['uSeg', 2], ['uDisp', 3], ['uOrig', 4], ['uFrz', 5], ['uLow', 6], ['uClean', 7], ['uShape', units > 8 ? 8 : 0], ...(EXTRA ? [['uBand', 9], ['uVm', 10], ['uLut', 11], ['uAux', 12]] : [])].forEach(([n, u]) => gl.uniform1i(U(n), u))
  let src = { w: 1, h: 1 }, last = null, flip = false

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
    setNoise: v => { noise = v },
    srcSize: () => [src.w, src.h],
    setHair(c) { upload(2, c || blank); hasSeg = !!c },
    // painted protect mask (a canvas, red channel). patchFreeze updates just the painted box.
    setFreeze(c) { upload(5, c || blank); frzUsed = !!c; frzH = c ? c.height : 1 },
    patchFreeze(img, x, y) { gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, texs[5]); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, frzH - y - img.height, gl.RGBA, gl.UNSIGNED_BYTE, img); frzUsed = true },
    // build the smoothed-skin layer (and the hair-removed layer when asked) from the current photo
    prepass({ hair = false, hairPx = 3, smoothPx = 12 } = {}) {
      const W = src.w, H = src.h
      let from = texs[0]
      hasClean = false
      if (hair) {
        sizeLayer(L.cA, W, H); sizeLayer(L.cB, W, H)
        runPass(closeP, texs[0], L.cA, u => { gl.uniform2f(u('uPx'), 1 / W, 1 / H); gl.uniform1f(u('uR'), hairPx); gl.uniform1f(u('uMax'), 1) })
        runPass(closeP, L.cA.t, L.cB, u => { gl.uniform2f(u('uPx'), 1 / W, 1 / H); gl.uniform1f(u('uR'), hairPx); gl.uniform1f(u('uMax'), 0) })
        runPass(blurP, L.cB.t, L.cA, u => gl.uniform2f(u('uPx'), 1 / W, 1 / H))
        runPass(blurP, L.cA.t, L.cB, u => gl.uniform2f(u('uPx'), 1 / W, 1 / H))
        from = L.cB.t; hasClean = true
      }
      const lw = Math.max(1, Math.ceil(W / 2)), lh = Math.max(1, Math.ceil(H / 2)), step = Math.max(1, smoothPx / 6)
      sizeLayer(L.lA, lw, lh); sizeLayer(L.lB, lw, lh)
      runPass(bilP, from, L.lA, u => gl.uniform2f(u('uDir'), step / W, 0))
      runPass(bilP, L.lA.t, L.lB, u => gl.uniform2f(u('uDir'), 0, step / H))
      runPass(bilP, L.lB.t, L.lA, u => gl.uniform2f(u('uDir'), step * .6 / W, 0))   // second, finer round = smooth without blotches
      runPass(bilP, L.lA.t, L.lB, u => gl.uniform2f(u('uDir'), 0, step * .6 / H))
      hasLow = true
    },
    // face/body reshape field: { w, h, bytes } 16-bit packed offsets, rows bottom-up
    setShape(f) {
      if (!shapeTex) { hasShape = false; return }
      if (!f) { hasShape = false; return }
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, shapeTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      if (shapeSz[0] !== f.w || shapeSz[1] !== f.h) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, f.w, f.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, f.bytes)
        for (const [pn, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, pn, v)
        shapeSz = [f.w, f.h]
      } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, f.w, f.h, gl.RGBA, gl.UNSIGNED_BYTE, f.bytes)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); hasShape = true
    },
    shapeSupported: () => !!shapeTex,
    extra: EXTRA,
    // luminance blurred at three scales (half resolution): used by vascularity, muscle definition and relight
    bandPass() {
      if (!EXTRA) return
      const W = src.w, H = src.h, lw = Math.max(1, Math.ceil(W / 2)), lh = Math.max(1, Math.ceil(H / 2)), M = Math.max(W, H)
      const k = [Math.max(.9, M * .0007), M * .0024, M * .0068] // sigma = 3 steps: ~4px, ~15px, ~40px on a 2048px photo
      sizeLayer(L.bA, lw, lh); sizeLayer(L.bB, lw, lh)
      runPass(g3P, texs[0], L.bA, u => { gl.uniform2f(u('uD'), 1 / W, 0); gl.uniform3f(u('uK'), ...k); gl.uniform1f(u('uLum'), 1) })
      runPass(g3P, L.bA.t, L.bB, u => { gl.uniform2f(u('uD'), 0, 1 / H); gl.uniform3f(u('uK'), ...k); gl.uniform1f(u('uLum'), 0) })
      hasBand = true
    },
    // vascularity brush mask (canvas, red channel; same size as the liquify field)
    setVmask(c) { if (!EXTRA) return; upX(10, xt.vm, c || blank); vmH = c ? c.height : 1 },
    patchVmask(img, x, y) { if (!EXTRA) return; gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, xt.vm); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, vmH - y - img.height, gl.RGBA, gl.UNSIGNED_BYTE, img) },
    // tone curve: 256 x RGBA bytes (null = straight line)
    setLut(bytes) { if (!EXTRA) return; lutOn = !!bytes; if (bytes) upX(11, xt.lut, 256, 1, bytes) },
    setAux(c) { if (!EXTRA) return; upX(12, xt.aux, c || blank); hasAux = !!c },
    // irons out small ripples in the liquify field inside a box (called when a stroke ends)
    liqRelax(bx, rPx, iters = 2, k = .6) {
      if (!bx) return
      const st = Math.max(1, Math.floor(rPx / src.h * dsz[1] * .16 + .5)), m = 3 * st
      const b = [Math.max(0, bx[0] - m), Math.max(0, bx[1] - m), Math.min(dsz[0], bx[2] + m), Math.min(dsz[1], bx[3] + m)]
      gl.useProgram(dabPr); gl.uniform4f(D('uBox'), b[0], b[1], b[2], b[3])
      for (let i = 0; i < iters; i++) this._pass(5, 0, 0, 0, rPx, k, 0, 0, b)
    },
    setOriginal(c) { if (c) upload(4, c); else upload(4, blank); hasOrig = !!c },
    setMask(c) { upload(1, c || blank) },
    draw(o) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(pr); attr(pr)
      ;[[0, texs[0]], [1, texs[1]], [2, texs[2]], [3, dt[0]], [4, texs[4]], [5, texs[5]], [6, L.lB.t], [7, L.cB.t], ...(shapeTex ? [[8, shapeTex]] : []), ...(EXTRA ? [[9, L.bB.t], [10, xt.vm], [11, xt.lut], [12, xt.aux]] : [])].forEach(([u, t]) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t) })
      gl.uniform1f(U('uHasShape'), hasShape ? 1 : 0); gl.uniform2f(U('uShapeSz'), shapeSz[0], shapeSz[1])
      gl.uniform2f(U('uDispSz'), dsz[0], dsz[1]); gl.uniform1f(U('uLiq'), liqUsed ? 1 : 0)
      gl.uniform1f(U('uHasSeg'), hasSeg ? 1 : 0); gl.uniform1f(U('uHasLow'), hasLow && L.lB.w ? 1 : 0); gl.uniform1f(U('uHasClean'), hasClean && L.cB.w ? 1 : 0)
      gl.uniform1f(U('uFrzOn'), frzUsed ? 1 : 0); gl.uniform1f(U('uShowFrz'), o.showFreeze ? 1 : 0)
      if (EXTRA) { gl.uniform1f(U('uHasBand'), hasBand && L.bB.w ? 1 : 0); gl.uniform2f(U('uBandSz'), L.bB.w || 1, L.bB.h || 1); gl.uniform1f(U('uVmOn'), o.vmask ? 1 : 0); gl.uniform1f(U('uLutOn'), lutOn ? 1 : 0); gl.uniform1f(U('uHasAux'), hasAux ? 1 : 0); gl.uniform1f(U('uShowVm'), o.showVm ? 1 : 0) }
      gl.uniform1f(U('uSplitX'), o.splitX ?? -1); gl.uniform1f(U('uFlip'), o.flip ? 1 : 0); flip = !!o.flip
      const la = ((o.lightAng ?? 90) * Math.PI) / 180; gl.uniform2f(U('uLight'), Math.cos(la), Math.sin(la))
      gl.uniform1f(U('uHslOn'), o.hsl ? 1 : 0); if (o.hsl) gl.uniform3fv(U('uHsl[0]'), o.hsl)
      const sp = o.split || { hi: [0, 0, 0], sh: [0, 0, 0], bal: 0 }; gl.uniform3fv(U('uSplitHi'), sp.hi); gl.uniform3fv(U('uSplitSh'), sp.sh); gl.uniform1f(U('uSplitBal'), sp.bal)

      const { w: sw, h: sh } = src
      const r = (o.rot * Math.PI) / 180
      let [cw, ch] = this.cropOf(o.aspect, o.rot)
      const sc = Math.min(1, o.scale || 1) // the preview is drawn at screen resolution; exports at full size
      const W = Math.max(1, Math.round(cw * sc)), H = Math.max(1, Math.round(ch * sc))
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
      gl.viewport(0, 0, canvas.width, canvas.height)
      last = { cw, ch, r, sw, sh }
      gl.uniform2f(U('uCrop'), cw, ch); gl.uniform2f(U('uSrc'), sw, sh)
      gl.uniform1f(U('uRot'), r); gl.uniform1f(U('uAspect'), sw / sh)
      gl.uniform1f(U('uCompare'), o.compare ? 1 : 0)

      for (const key in UMAP) gl.uniform1f(U(UMAP[key]), o.adj[key] || 0)
      const hr = o.hair || { col: [0, 0, 0], amt: 0 }, mo = o.mot || { id: 0, amt: 0, t: 0 }
      gl.uniform3fv(U('uHairCol'), hr.col); gl.uniform1f(U('uHairAmt'), hr.amt); gl.uniform1f(U('uProtect'), o.protect ? 1 : 0); gl.uniform1f(U('uNoise'), noise); gl.uniform1f(U('uHasOrig'), hasOrig ? 1 : 0)
      gl.uniform1i(U('uMot'), mo.id); gl.uniform1f(U('uMotAmt'), mo.amt); gl.uniform1f(U('uT'), mo.t)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    // crop size (full resolution) for a ratio + straighten angle, without drawing
    cropOf(aspect, rotDeg) {
      const { w: sw, h: sh } = src, A = aspect || sw / sh
      const r = (rotDeg * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
      const ch = Math.min(sw / (A * c + s), sh / (A * s + c))
      return [ch * A, ch]
    },
    lastCrop: () => (last ? [last.cw, last.ch] : [src.w, src.h]),
    // display position (0..1, top-left origin) -> source pixel (ignores reshape warp)
    mapPoint(nx, ny) {
      const { cw, ch, r, sw, sh } = last
      if (flip) nx = 1 - nx
      const qx = (nx - .5) * cw, qy = (.5 - ny) * ch
      const x = Math.cos(r) * qx - Math.sin(r) * qy, y = Math.sin(r) * qx + Math.cos(r) * qy
      return [sw / 2 + x, sh - (sh / 2 + y)]
    },
    // source pixel (y down) -> display position 0..1 (inverse of mapPoint)
    unmapPoint(x, y) {
      if (!last) return [.5, .5]
      const { cw, ch, r, sw, sh } = last, a = x - sw / 2, b = sh / 2 - y
      const qx = Math.cos(r) * a + Math.sin(r) * b, qy = -Math.sin(r) * a + Math.cos(r) * b
      const nx = qx / cw + .5; return [flip ? 1 - nx : nx, .5 - qy / ch]
    },
  }
  api.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE)
  api.dispose = () => { for (const o of Object.values(L)) { gl.deleteTexture(o.t); gl.deleteFramebuffer(o.f) } gl.getExtension('WEBGL_lose_context')?.loseContext() } // free GPU memory of throwaway renderers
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
