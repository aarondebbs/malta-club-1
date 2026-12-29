// Sun, sky, clouds, sea and the time of day.
import * as T from 'three';
import { U } from './world.js';
import { M } from './data.js';
export const S = { sun: { value: new T.Vector3(0, 1, 0) }, haze: { value: 0 }, cloud: { value: .35 }, time: U.time, night: U.night, rain: { value: 0 } };
export const SKY = `uniform vec3 sSun;uniform float sHaze,sCloud,sTime,sNight,sRain;
float sh(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float sn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sh(i),sh(i+vec2(1,0)),f.x),mix(sh(i+vec2(0,1)),sh(i+vec2(1,1)),f.x),f.y);}
float sf(vec2 p){float a=.5,r=0.;for(int i=0;i<5;i++){r+=a*sn(p);p=p*2.03+17.;a*=.5;}return r;}
vec3 skyBase(vec3 d){float y=max(d.y,0.),e=sSun.y,day=smoothstep(-.12,.22,e),gold=smoothstep(-.2,.02,e)*smoothstep(.42,.05,e),c=max(dot(d,sSun),0.);
 vec3 z=mix(vec3(.008,.014,.036),vec3(.075,.21,.56),day),h=mix(vec3(.030,.040,.075),vec3(.52,.68,.86),day);
 h=mix(h,vec3(1.05,.46,.17),gold*(.32+.68*pow(c,2.5)));z=mix(z,vec3(.20,.17,.36),gold*.5);
 vec3 r=mix(h,z,1.-exp(-y*mix(4.6,3.,gold)));
 r+=vec3(1.,.72,.42)*(pow(c,8.)*.16+pow(c,60.)*.35)*smoothstep(-.14,.08,e)*(1.-sRain*.8);
 vec3 dust=mix(vec3(.035,.026,.022),vec3(.80,.60,.38),day);r=mix(r,dust,sHaze*exp(-y*2.2)*.86);
 r=mix(r,vec3(.32,.36,.41)*(.06+day*.94),sRain*.82);
 r+=vec3(.12,.055,.02)*sNight*exp(-y*9.)*.7;return r;}`;
const SKYF = SKY + `vec3 skyFull(vec3 d){vec3 r=skyBase(d);float e=sSun.y,day=smoothstep(-.12,.22,e),c=max(dot(d,sSun),0.);
 r+=vec3(1.,.86,.66)*smoothstep(.99985,.99993,dot(d,sSun))*26.*smoothstep(-.05,.02,e)*(1.-sRain);
 if(d.y>.0){vec2 g=d.xz/(d.y+.09);vec3 sd=floor(d*210.);float s=fract(sin(dot(sd,vec3(12.9,78.2,37.7)))*43758.5);r+=vec3(.9,.95,1.)*step(.9975,s)*sNight*(.5+.5*sin(sTime*2.+s*900.))*smoothstep(0.,.25,d.y)*.7;
  vec3 mo=normalize(vec3(-.45,.52,-.6));float md=dot(d,mo);r+=vec3(.95,.93,.85)*smoothstep(.99955,.9997,md)*sNight*1.6+vec3(.2,.25,.4)*pow(max(md,0.),90.)*sNight*.4;
  float n=sf(g*.75+sTime*.004),cv=mix(.62,.18,sCloud),k=smoothstep(cv,cv+.34,n);float n2=sf(g*.75+sTime*.004+sSun.xz*.14);float li=clamp((n-n2)*2.4+.55,0.,1.);
  vec3 cc=mix(vec3(.02,.024,.036),mix(vec3(.55,.60,.68),vec3(1.05,1.0,.95),li),day);cc=mix(cc,vec3(1.25,.56,.30)*(.35+li*.8),smoothstep(-.2,.02,e)*smoothstep(.35,.04,e)*.85);cc*=1.-sRain*.55;
  r=mix(r,cc,k*smoothstep(.02,.2,d.y)*.9);} return r;}`;
const un = () => ({ sSun: S.sun, sHaze: S.haze, sCloud: S.cloud, sTime: S.time, sNight: S.night, sRain: S.rain });
export const skyUniforms = un;
export class Sky {
  constructor(scene, renderer) {
    this.scene = scene; this.hour = 18.2; this.weather = 'clear'; this.rate = 1 / 75; // game hours per second
    const mk = () => { const m = new T.Mesh(new T.SphereGeometry(1, 32, 16), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, depthTest: false, uniforms: un(), vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position*100.,1.);gl_Position=p;}', fragmentShader: SKYF + 'varying vec3 d;void main(){gl_FragColor=vec4(skyFull(normalize(d)),1.);}' })); m.frustumCulled = false; m.renderOrder = -10; return m; };
    this.dome = mk(); scene.add(this.dome); this.es = new T.Scene(); this.es.add(mk()); this.pm = new T.PMREMGenerator(renderer); this.last = -9;
    this.sun = new T.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; const c = this.sun.shadow; c.mapSize.set(2048, 2048); c.camera.near = 10; c.camera.far = 900; c.bias = -.0006; c.normalBias = .06; scene.add(this.sun, this.sun.target); this.hemi = new T.HemisphereLight(0xbfd4ff, 0x8a7450, .5); scene.add(this.hemi); this.span = 130;
    // sea
    const R = [0, 20, 60, 140, 300, 700, 1600, 4000, 9000, 24000], P = [], I = [], n = 64; for (const r of R) for (let i = 0; i <= n; i++) P.push(Math.cos(i / n * 6.2832) * r, 0, Math.sin(i / n * 6.2832) * r); for (let r = 0; r < R.length - 1; r++) for (let i = 0; i < n; i++) { const k = r * (n + 1) + i; I.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I);
    this.sea = new T.Mesh(g, new T.ShaderMaterial({ uniforms: { ...un(), uSdf: U.sdf, uN: U.noise, uWd: { value: new T.Vector4(M.x0, M.z0, M.nx * M.cs, M.nz * M.cs) } }, vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}', fragmentShader: SKY + `uniform sampler2D uSdf,uN;uniform vec4 uWd;varying vec3 w;
      vec2 wv(vec2 p,float t){vec2 a=texture2D(uN,p*.013+vec2(t*.006,t*.004)).rg+texture2D(uN,p*.041-vec2(t*.011,-t*.008)).gr*.6+texture2D(uN,p*.0031+t*.0016).ga*.9;return a-1.25;}
      void main(){vec3 v=cameraPosition-w;float dist=length(v);v/=dist;vec2 n2=wv(w.xz,sTime)*mix(.34,.10,smoothstep(150.,3000.,dist));vec3 n=normalize(vec3(n2.x,1.,n2.y));
      float s=(texture2D(uSdf,(w.xz-uWd.xy)/uWd.zw).r*255.-128.)*4.;vec2 mt=(w.xz-uWd.xy)/uWd.zw;if(mt.x<0.||mt.y<0.||mt.x>1.||mt.y>1.)s=-500.;float shal=exp(min(s,0.)/38.),mid=exp(min(s,0.)/170.);
      float day=smoothstep(-.12,.25,sSun.y);vec3 deep=vec3(.004,.028,.075),tq=vec3(.02,.20,.27),sa=vec3(.16,.47,.44);vec3 b=mix(mix(deep,tq,mid),sa,shal)*(.05+.95*day)*(1.-sRain*.45);
      float fr=.02+.98*pow(1.-max(dot(n,v),0.),5.);vec3 r=reflect(-v,n);r.y=abs(r.y);vec3 rf=skyBase(r);float sp=pow(max(dot(r,sSun),0.),mix(420.,90.,smoothstep(200.,4000.,dist)));vec3 c=mix(b,rf,fr)+vec3(1.,.82,.58)*sp*4.*smoothstep(-.03,.1,sSun.y)*(1.-sRain);
      float fo=smoothstep(-6.,-1.,s)*.8*smoothstep(.45,.75,texture2D(uN,w.xz*.06+sTime*.012).g+.22*sin(s*.8+sTime*1.4));c=mix(c,vec3(.85,.9,.9)*(.08+.92*day),fo*.75);gl_FragColor=vec4(c,1.);}` })); this.sea.frustumCulled = false; scene.add(this.sea);
  }
  set(w) { this.weather = w; }
  update(dt, cam, focus, fwd) {
    this.hour = (this.hour + dt * this.rate) % 24; const a = (this.hour - 6.3) / 12.6 * Math.PI, sun = S.sun.value; sun.set(Math.cos(a) * .86, Math.sin(a) * .92 , .38).normalize(); U.sun.value.copy(sun); S.time.value += dt;
    const tg = { clear: [0, .3, 0], cloudy: [.12, .8, 0], xlokk: [1, .55, 0], }[this.weather], k = Math.min(1, dt * .5); S.haze.value += (tg[0] - S.haze.value) * k; S.cloud.value += (tg[1] - S.cloud.value) * k; S.rain.value += (tg[2] - S.rain.value) * k; U.wet.value += ((S.rain.value > .4 ? 1 : 0) - U.wet.value) * Math.min(1, dt * .15);
    const e = sun.y, day = T.MathUtils.smoothstep(e, -.06, .2), nt = 1 - T.MathUtils.smoothstep(e, -.08, .1); U.night.value = Math.max(nt, S.rain.value * .25); const gold = T.MathUtils.smoothstep(e, -.05, .06) * (1 - T.MathUtils.smoothstep(e, .1, .5));
    const L = this.sun; if (e > -.03) { L.color.setRGB(1, .93 - gold * .30, .82 - gold * .50); L.intensity = 3.7 * T.MathUtils.smoothstep(e, -.03, .16) * (1 - S.rain.value * .86) * (1 - S.haze.value * .35) + .02; this.ld = sun; } else { L.color.setRGB(.45, .58, 1); L.intensity = .32 * (1 - S.rain.value * .7) * T.MathUtils.smoothstep(-e, .03, .12); this.ld = this.moon ||= new T.Vector3(-.45, .52, -.6).normalize(); }
    this.hemi.intensity = .16 + day * 1.15; this.hemi.color.setRGB(.55 + day * .45, .65 + day * .22, 1 - day * .27); this.hemi.groundColor.setRGB(.62, .47, .30); 
    const sp = this.span, px = sp * 2 / L.shadow.mapSize.x, c = focus.clone().addScaledVector(fwd, sp * .55), q = L.shadow.camera; if (q.right !== sp) { q.left = q.bottom = -sp; q.right = q.top = sp; q.updateProjectionMatrix(); }
    const up = new T.Vector3(0, 1, 0), rx = new T.Vector3().crossVectors(up, this.ld).normalize(), ry = new T.Vector3().crossVectors(this.ld, rx); const u = c.dot(rx), v = c.dot(ry); c.addScaledVector(rx, Math.round(u / px) * px - u).addScaledVector(ry, Math.round(v / px) * px - v); L.target.position.copy(c); L.position.copy(c).addScaledVector(this.ld, 420);
    this.dome.position.copy(cam); this.sea.position.set(cam.x, 0, cam.z);
    if (Math.abs(this.hour - this.last) > .12 || (this.lw !== this.weather && (this.lt = (this.lt || 0) + dt) > .7)) { if (this.lt > 5) { this.lw = this.weather; } if (this.lt > 5 || Math.abs(this.hour - this.last) > .12 || !this.lt) this.lt = 0; this.last = this.hour; const old = this.rt; this.rt = this.pm.fromScene(this.es, 0, .1, 200); this.scene.environment = this.rt.texture; old?.dispose(); }
    this.scene.environmentIntensity = .34 + nt * .5;
  }
}
