// Frame pipeline: HDR scene -> ambient occlusion -> air perspective -> bloom -> film grade -> edge smoothing.
import * as T from 'three';
import { SKY, skyUniforms, S } from './sky.js';
const VS = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
const q = (fs, un) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 u;' + fs, uniforms: un, depthTest: false, depthWrite: false });
const v = x => ({ value: x });
export class Post {
  constructor(r) { this.r = r; this.on = { ao: true, bloom: true }; this.flash = 0; this.fade = 0; this.tint = 0; this.scene = new T.Scene(); this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    const rt = (o = {}) => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false, ...o }); this.main = rt({ depthBuffer: true, samples: 4 }); this.main.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType); this.ao = [rt({ type: T.UnsignedByteType }), rt({ type: T.UnsignedByteType })]; this.comp = rt(); this.ldr = rt({ type: T.UnsignedByteType }); this.bl = Array.from({ length: 6 }, () => rt()); this.bu = Array.from({ length: 5 }, () => rt());
    const D = 'uniform sampler2D tD;uniform mat4 iP;vec3 vp(vec2 c){vec2 sz=vec2(textureSize(tD,0));c=(floor(c*sz)+.5)/sz;float d=texture2D(tD,c).r;vec4 p=iP*vec4(vec3(c,d)*2.-1.,1.);return p.xyz/p.w;}';
    this.mAO = q(D + `uniform mat4 pP;uniform vec2 px;float ig(vec2 p){return fract(52.98*fract(.0671*p.x+.00584*p.y));}
      void main(){vec3 p=vp(u);if(-p.z>420.){gl_FragColor=vec4(1.);return;}vec3 a=vp(u+vec2(px.x,0.))-p,a2=p-vp(u-vec2(px.x,0.)),b=vp(u+vec2(0.,px.y))-p,b2=p-vp(u-vec2(0.,px.y));vec3 n=normalize(cross(abs(a.z)<abs(a2.z)?a:a2,abs(b.z)<abs(b2.z)?b:b2));
      float R=clamp(-p.z*.05,.55,3.2),o=0.,an=ig(gl_FragCoord.xy)*6.283;for(int i=0;i<12;i++){float r=(float(i)+.5)/12.;an+=2.4;vec3 d=vec3(cos(an)*sqrt(1.-r*r),sin(an)*sqrt(1.-r*r),r);vec3 t=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):vec3(1.,0.,0.)),bb=cross(n,t);vec3 s=p+(t*d.x+bb*d.y+n*d.z)*R*(.12+r*r*.88)+n*.03*R;vec4 c=pP*vec4(s,1.);vec2 k=c.xy/c.w*.5+.5;float z=vp(k).z;float g=z-s.z;o+=step(.03*R-p.z*.0012,g)*smoothstep(R*2.2,R*.4,g);}
      gl_FragColor=vec4(vec3(pow(1.-o/12.,2.1)),1.);}`, { tD: v(0), iP: v(new T.Matrix4()), pP: v(new T.Matrix4()), px: v(new T.Vector2()) });
    this.mB = q('uniform sampler2D tA,tD;uniform vec2 d;uniform float zn,zf;float z(vec2 c){float a=texture2D(tD,c).r;return zn*zf/(zf-a*(zf-zn));}void main(){float c=z(u),w=0.,s=0.;for(int i=-3;i<=3;i++){vec2 k=u+d*float(i);float g=exp(-abs(z(k)-c)/(c*.02+.1))*(1.-abs(float(i))*.18);s+=texture2D(tA,k).r*g;w+=g;}gl_FragColor=vec4(vec3(s/w),1.);}', { tA: v(0), tD: v(0), d: v(new T.Vector2()), zn: v(.1), zf: v(1) });
    this.mC = q(SKY + D + `uniform sampler2D tC,tA;uniform mat4 iV;uniform vec3 cp;uniform float fog,aoOn;
      void main(){float d=texture2D(tD,u).r;vec3 vpv=vp(u);vec3 w=(iV*vec4(vpv,1.)).xyz;vec2 k=u;vec3 c;
      
      c=texture2D(tC,u).rgb;if(any(isnan(c))||any(isinf(c)))c=vec3(.02);
      if(d<.99999){float ao=mix(1.,texture2D(tA,u).r,aoOn);c*=mix(vec3(1.),mix(vec3(.10,.075,.06),vec3(1.),ao),smoothstep(420.,200.,-vpv.z));
      vec3 dir=w-cp;float L=length(dir);dir/=L;float ho=exp(-max(cp.y,0.)/420.);float f=1.-exp(-L*fog*(ho*.7+.3));vec3 h=dir;h.y=max(h.y*.35,.015);c=mix(c,skyBase(normalize(h)),clamp(f,0.,1.));}
      gl_FragColor=vec4(c,1.);}`, { ...skyUniforms(), tD: v(0), tC: v(0), tA: v(0), iP: v(new T.Matrix4()), iV: v(new T.Matrix4()), cp: v(new T.Vector3()), fog: v(6e-5), aoOn: v(1) });
    this.mD = q('uniform sampler2D t;uniform vec2 p;uniform float th;void main(){vec3 c=vec3(0.);c+=texture2D(t,u).rgb*4.;c+=texture2D(t,u+p*vec2(-1,-1)).rgb*2.+texture2D(t,u+p*vec2(1,-1)).rgb*2.+texture2D(t,u+p*vec2(-1,1)).rgb*2.+texture2D(t,u+p).rgb*2.;c+=texture2D(t,u+p*vec2(2,0)).rgb+texture2D(t,u-p*vec2(2,0)).rgb+texture2D(t,u+p*vec2(0,2)).rgb+texture2D(t,u-p*vec2(0,2)).rgb;c/=16.;if(th>0.){c=min(c,vec3(24.));float b=max(c.r,max(c.g,c.b));c*=max(b-th,0.)/max(b,1e-4);}gl_FragColor=vec4(c,1.);}', { t: v(0), p: v(new T.Vector2()), th: v(0) });
    this.mU = q('uniform sampler2D t,b;uniform vec2 p;void main(){vec3 c=texture2D(t,u+p*vec2(-1,-1)).rgb+texture2D(t,u+p*vec2(1,-1)).rgb+texture2D(t,u+p*vec2(-1,1)).rgb+texture2D(t,u+p).rgb+2.*(texture2D(t,u+p*vec2(1,0)).rgb+texture2D(t,u-p*vec2(1,0)).rgb+texture2D(t,u+p*vec2(0,1)).rgb+texture2D(t,u-p*vec2(0,1)).rgb)+4.*texture2D(t,u).rgb;gl_FragColor=vec4(texture2D(b,u).rgb+c/16.*.85,1.);}', { t: v(0), b: v(0), p: v(new T.Vector2()) });
    this.mF = q(`uniform sampler2D t,b;uniform float bs,ex,fl,fd,tm,wash;uniform vec2 sc;uniform vec3 sunc;
      vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
      void main(){vec2 c=u-.5;float r2=dot(c,c);vec3 k=texture2D(t,u).rgb;
      k+=texture2D(b,u).rgb*bs;k*=ex;k=mix(k,k*vec3(1.25,.88,.62)+vec3(.05,.025,.0),wash);
      k=aces(k*.82);k=pow(k,vec3(1./2.2));float l=dot(k,vec3(.3,.59,.11));k=mix(vec3(l),k,1.1);k=mix(k,k*k*(3.-2.*k),.3);k*=mix(vec3(.96,.99,1.05),vec3(1.05,1.,.94),smoothstep(.15,.75,l));
      k*=1.-r2*.34;k+=(fract(sin(dot(gl_FragCoord.xy+tm,vec2(12.9898,78.233)))*43758.5)-.5)*.018;k=mix(k,vec3(1.),fl);k*=1.-fd;gl_FragColor=vec4(k,1.);}`, { t: v(0), b: v(0), bs: v(.1), ex: v(1), fl: v(0), fd: v(0), tm: v(0), wash: v(0), sc: v(new T.Vector2()), sunc: v(new T.Vector3()) });
    this.mA = q('uniform sampler2D t;uniform vec2 p;float l(vec3 c){return dot(c,vec3(.299,.587,.114));}void main(){vec3 m=texture2D(t,u).rgb;float a=l(texture2D(t,u+p*vec2(-1,-1)).rgb),b=l(texture2D(t,u+p*vec2(1,-1)).rgb),c=l(texture2D(t,u+p*vec2(-1,1)).rgb),d=l(texture2D(t,u+p).rgb),e=l(m);float mn=min(e,min(min(a,b),min(c,d))),mx=max(e,max(max(a,b),max(c,d)));vec2 g=vec2(-((a+b)-(c+d)),(a+c)-(b+d));float r=max((a+b+c+d)*.03125,.0078);g=clamp(g/(min(abs(g.x),abs(g.y))+r),-8.,8.)*p;vec3 A=.5*(texture2D(t,u+g*(1./3.-.5)).rgb+texture2D(t,u+g*(2./3.-.5)).rgb),B=A*.5+.25*(texture2D(t,u-g*.5).rgb+texture2D(t,u+g*.5).rgb);float L=l(B);gl_FragColor=vec4(L<mn||L>mx?A:B,1.);}', { t: v(0), p: v(new T.Vector2()) });
  }
  size(w, h) { this.w = w; this.h = h; this.main.setSize(w, h); const a = w >> 1, b = h >> 1; this.ao.forEach(t => t.setSize(a, b)); this.comp.setSize(w, h); this.ldr.setSize(w, h); let x = a, y = b; this.bl.forEach((t, i) => { t.setSize(Math.max(2, x), Math.max(2, y)); this.bu[i]?.setSize(Math.max(2, x), Math.max(2, y)); x >>= 1; y >>= 1; }); }
  samples(n) { if (this.main.samples !== n) { this.main.samples = n; this.main.dispose(); } }
  pass(m, t) { this.quad.material = m; this.r.setRenderTarget(t); this.r.render(this.scene, this.cam); }
  render(scene, cam, dt) {
    const r = this.r, { mAO, mB, mC, mD, mU, mF, mA } = this; r.setRenderTarget(this.main); r.render(scene, cam); const D = this.main.depthTexture, ip = cam.projectionMatrixInverse;
    if (this.on.ao) { let n = mAO.uniforms; n.tD.value = D; n.iP.value.copy(ip); n.pP.value.copy(cam.projectionMatrix); n.px.value.set(1 / this.w, 1 / this.h); this.pass(mAO, this.ao[0]); n = mB.uniforms; n.tD.value = D; n.zn.value = cam.near; n.zf.value = cam.far; for (const [a, b, x, y] of [[0, 1, 2 / this.w, 0], [1, 0, 0, 2 / this.h]]) { n.tA.value = this.ao[a].texture; n.d.value.set(x, y); this.pass(mB, this.ao[b]); } }
    let n = mC.uniforms; n.tC.value = this.main.texture; n.tD.value = D; n.tA.value = this.ao[0].texture; n.aoOn.value = this.on.ao ? 1 : 0; n.iP.value.copy(ip); n.iV.value.copy(cam.matrixWorld); n.cp.value.copy(cam.position); n.fog.value = 5.5e-5 + S.haze.value * 5.5e-4 + S.rain.value * 5e-4; this.pass(mC, this.comp);
    if (this.on.bloom) { let s = this.comp; this.bl.forEach((t, i) => { n = mD.uniforms; n.t.value = s.texture; n.p.value.set(1 / s.width, 1 / s.height); n.th.value = i ? 0 : .95; this.pass(mD, t); s = t; }); for (let i = 4; i >= 0; i--) { n = mU.uniforms; n.t.value = (i === 4 ? this.bl[5] : this.bu[i + 1]).texture; n.b.value = this.bl[i].texture; n.p.value.set(.5 / this.bl[i].width, .5 / this.bl[i].height); this.pass(mU, this.bu[i]); } }
    n = mF.uniforms; n.t.value = this.comp.texture; n.b.value = this.bu[0].texture; n.bs.value = this.on.bloom ? .16 : 0; n.fl.value = this.flash; n.fd.value = this.fade; n.wash.value = this.tint; n.tm.value = performance.now() % 1000; n.ex.value = .92 + S.night.value * .55; this.pass(mF, this.ldr); n = mA.uniforms; n.t.value = this.ldr.texture; n.p.value.set(1 / this.w, 1 / this.h); this.pass(mA, null);
  }
}
