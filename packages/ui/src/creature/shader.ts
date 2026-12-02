// The Weemuu creature's shaders (pass 3, approved 26 Nov; scratchpad creature/weemuu-creature.html).
// One full-screen triangle; the fragment shader ray-marches the squashy body, tufts, arms, eyes,
// lids, brows, nose and mouth from the uniforms brain.ts computes each frame. Written for Weemuu.
export const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1.,0.,1.); }`;

export const FS = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uRes; uniform vec2 uOff; uniform float uTime;
uniform vec3 uCol, uBelly, uCheek, uCoatA, uCoatB;
uniform vec4 uCoat;   // pattern amount, seed, scale, fur length
uniform vec4 uBody;   // sx, sy, shearX, shearZ
uniform vec4 uPose;   // lift, tilt, yaw, roundness
uniform vec3 uLook;   // gaze target, creature local space
uniform vec4 uEye;    // rL, rR, pupil, sparkle
uniform vec4 uLid;    // topL, topR, botL, botR (fractions of radius)
uniform float uLidTilt;
uniform vec4 uBrL, uBrR; // brow centre (xyz) and tilt, left and right
uniform vec4 uMouth;  // half width (arc), height, crescent offset, open
uniform vec4 uMouth2; // centre y, top cut, teeth row reveal, -
uniform vec4 uFace;   // smile curve (corners up), cheek raise, lower lip, -
uniform vec4 uTeeth;  // rest teeth (0 none, 1 single, 2 crooked pair), rest slot, row kind (0 none, 1 uneven, 2 gap, 3 neat), seed
uniform vec4 uTuft;   // length, spread, bend, thickness
uniform vec4 uTuftA;  // jiggle L, jiggle R, flop L, flop R
uniform vec4 uArm;    // raise L, raise R, forward L, forward R
uniform vec4 uFx;     // fuzz, small, shadow, cheek glow
uniform vec4 uFrame;  // centerY, halfHeight, camDist, -
uniform vec4 uG0,uG1,uG2,uG3; // eye L (xyz,r), eye R (xyz,r), nose (xyz,-), (mouth top y, cavity back radius, lip top, mouth surface radius)

float sdEll(vec3 p, vec3 r){ float k0=length(p/r); float k1=length(p/(r*r)); return k0*(k0-1.)/max(k1,1e-5); }
float sdSphere(vec3 p, float r){ return length(p)-r; }
float sdE2(vec2 p, vec2 r){ float k0=length(p/r); float k1=length(p/(r*r)); return k0*(k0-1.)/max(k1,1e-5); }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }

// per-pixel constants
vec3 gUc,gUr,gLc,gLr; float gK;
vec3 gEL,gER; float gRL,gRR;
vec3 gNose; float gMt,gRb,gLip,gMs;
float gScale;
mat2 gBrL,gBrR;

void setup(){
  float rn=uPose.w;
  gLc=vec3(0.,.54,0.);  gLr=vec3(mix(.57,.66,rn),.55,mix(.52,.58,rn));
  gUc=vec3(0.,1.03,.02); gUr=vec3(mix(.45,.55,rn),.5,mix(.44,.48,rn));
  gK=mix(.2,.45,rn);
  gEL=uG0.xyz; gRL=uG0.w; gER=uG1.xyz; gRR=uG1.w;
  gNose=uG2.xyz;
  gMt=uG3.x; gRb=uG3.y; gLip=uG3.z; gMs=uG3.w;
  gScale=min(uBody.x,uBody.y)*.9;
  gBrL=rot(uBrL.w); gBrR=rot(uBrR.w);
}
vec3 toLocal(vec3 p){
  p.y-=uPose.x;
  p.xy=rot(uPose.y)*p.xy;
  p.y/=uBody.y; p.xz/=uBody.x;
  float yy=p.y*p.y;
  p.x-=uBody.z*yy; p.z-=uBody.w*yy;
  p.xz=rot(uPose.z*smoothstep(.45,1.3,p.y))*p.xz;
  return p;
}
float arm(vec3 q, float side, float raise, float fwd){
  vec3 a=q-vec3(side*.52,.74,.07);
  a.x*=side;
  a.yz=rot(fwd)*a.yz;
  a.xy=rot(-(.72+raise))*a.xy;
  return sdEll(a-vec3(0.,-.16,0.),vec3(.092,.175,.088));
}
float tuft(vec3 q, float side, float jig, float flop){
  float L=uTuft.x*(side>0.?.86:1.);
  vec3 t=q-vec3(side*.05,1.44,-.02);
  t.x*=side;
  t.xy=rot(uTuft.y+jig+flop*.8)*t.xy;
  float h=clamp(t.y/L,0.,1.);
  t.xy=rot((mix(uTuft.z,2.6,clamp(flop,0.,1.))+jig*1.5)*h*L)*t.xy;
  float th=uTuft.w*(1.+.5*uFx.y);
  float tp=1.-.32*clamp(t.y/(L+.04),0.,1.);              // flame taper: wide base, round narrow tip
  return sdEll(vec3(t.x/tp,t.y,t.z/tp)-vec3(0.,L*.48,0.),vec3(th*1.15,L*.48+.045,th*.75))*tp;
}
// eyelids: a shell around the eye, cut by a tilted plane, with a rounded (not knife) edge
float lidD(vec3 q, vec3 c, float r, float top, float bot, float side){
  vec3 lp=q-c;
  float sph=length(lp)-r*1.075;
  float yt=lp.y+.4*lp.z-uLidTilt*side*lp.x;
  float yb=lp.y-.3*lp.z;
  return min(smax(sph,(top+.3)*r-yt,.045*r/.2), smax(sph,yb+(bot+.2)*r,.035*r/.2));
}
// a soft fur ridge above each eye that can raise and tilt (placed on the CPU: uBrL/uBrR)
float browD(vec3 q){
  vec3 p=q-uBrL.xyz; p.xy=gBrL*p.xy; p.y+=1.6*p.x*p.x/gRL;     // a gentle arch
  vec3 p2=q-uBrR.xyz; p2.xy=gBrR*p2.xy; p2.y+=1.6*p2.x*p2.x/gRR;
  return min(sdEll(p,vec3(gRL*.46,gRL*.085,gRL*.11)),sdEll(p2,vec3(gRR*.46,gRR*.085,gRR*.11)));
}
// mouth space: arc length around the body axis, height from the mouth top, radius from the axis
// the whole mouth space is bent so the corners curl up: the crescent, lips, teeth and cheeks all follow
vec3 mouthUV(vec3 q){ float u=atan(q.x,q.z)*gMs; return vec3(u, q.y-gMt-uFace.x*u*u, length(q.xz)); }
float mouth2D(vec2 m){
  float w=uMouth.x, h=uMouth.y, off=uMouth.z, cy=uMouth2.x;
  float e1=sdE2(m-vec2(0.,cy),vec2(w,h));
  float e2=sdE2(m-vec2(0.,cy+off),vec2(w*1.07,h));
  return max(max(e1,-e2),m.y-uMouth2.y);
}
// a row of small, slightly uneven teeth hanging from the upper gum; slides forward as the mouth opens
float teethRow(vec3 mu){
  float kind=uTeeth.z;
  if(kind<.5) return 1e5;
  float s=.046;
  float id=floor(mu.x/s);
  float cx=(id+.5)*s;
  if(abs(cx)>uMouth.x*.8) return 1e5;
  if(uTeeth.x>1.5 && (id==-1.||id==0.)) return 1e5;      // the crooked pair lives here
  if(uTeeth.x>.5 && uTeeth.x<1.5 && id==uTeeth.y) return 1e5;
  if(kind>1.5 && kind<2.5 && id==-1.) return 1e5;         // the gap
  float j=kind>2.5?0.:1.;
  float h1=hash(vec3(id,uTeeth.w,1.)), h2=hash(vec3(id,uTeeth.w,2.));
  float len=.027+.013*h1*j-.005*abs(cx)/.1;
  vec3 p=mu-vec3(cx,uMouth2.y-len+.008,gMs-.022-.09*(1.-uMouth2.z));
  p.xy=rot((h2-.5)*.3*j)*p.xy;
  return sdEll(p,vec3(.019,len,.013));
}
// one or two characterful teeth that show even with the mouth closed, tucked behind the lip
float teethRest(vec3 mu){
  if(uTeeth.x<.5) return 1e5;
  float top=gLip+.012;
  if(uTeeth.x<1.5){
    vec3 p=mu-vec3((uTeeth.y+.5)*.046,top-.04,gMs-.017);
    return sdEll(p,vec3(.025,.045,.017));
  }
  vec3 p=mu-vec3(-.03,top-.036,gMs-.016); p.xy=rot(.34)*p.xy;
  vec3 p2=mu-vec3(.026,top-.046,gMs-.019); p2.xy=rot(-.14)*p2.xy;
  return min(sdEll(p,vec3(.024,.04,.017)),sdEll(p2,vec3(.025,.05,.018)));
}
float tongueD(vec3 mu){
  return sdEll(mu-vec3(0.,uMouth2.x-uMouth.y*.8,gRb-.1+.13*uMouth.w),vec3(uMouth.x*.5,.05,.07));
}
float mapLocal(vec3 q){
  float d=smin(sdEll(q-gLc,gLr),sdEll(q-gUc,gUr),gK);
  vec3 qf=vec3(abs(q.x),q.y,q.z);
  d=smin(d,sdEll(qf-vec3(.25,.075,.24),vec3(.16,.09,.18)),.09);
  // arms and tufts only where their bounding spheres say they can matter
  vec3 aq=vec3(abs(q.x),q.y,q.z)-vec3(.52,.74,.07);
  if(length(aq)-.4<d+.06) d=smin(d,min(arm(q,-1.,uArm.x,uArm.z),arm(q,1.,uArm.y,uArm.w)),.06);
  if(length(q-vec3(0.,1.45,0.))-(uTuft.x+.22)<d+.075) d=smin(d,min(tuft(q,-1.,uTuftA.x,uTuftA.z),tuft(q,1.,uTuftA.y,uTuftA.w)),.075);
  vec3 fc=q-vec3(0.,.95,.32);
  if(length(fc)-.7<d+.1){              // face details only where they can matter (conservative bound)
    float bl=sdSphere(q-gEL+vec3(0.,0.,gRL*.28),gRL*1.13);
    d=smin(d,smin(bl,sdSphere(q-gER+vec3(0.,0.,gRR*.28),gRR*1.13),.08),.1);
    if(min(length(q-uBrL.xyz)-gRL*.52,length(q-uBrR.xyz)-gRR*.52)<d+.08) d=smin(d,browD(q),.08);
    if(min(length(q-gEL)-gRL*1.08,length(q-gER)-gRR*1.08)<d+.03) d=smin(d,min(lidD(q,gEL,gRL,uLid.x,uLid.z,-1.),lidD(q,gER,gRR,uLid.y,uLid.w,1.)),.03);
    d=smin(d,sdEll(q-gNose,vec3(.034,.024,.028)*(1.+.3*uFx.y)),.035);
    if(q.z>.1 && q.y>gMt-.36 && q.y<gMt+.28){
      vec3 mu=mouthUV(q);
      float cav=max(mouth2D(mu.xy),gRb-mu.z);
      d=smax(d,-cav,.04);                                  // soft lips: the body folds into the mouth
      // round cheeks beside the corners (they rise and push up on a real smile) and a soft lower lip
      d=smin(d,length(vec3(abs(mu.x)-uMouth.x-.07,mu.y-uMouth2.x-.02-.03*uFace.y,mu.z-gMs+.075-.035*uFace.y))-.085,.07);
      d=smin(d,sdEll(mu-vec3(0.,uMouth2.x-uMouth.y+uMouth.z*.25-.03,gMs-.03),vec3(uMouth.x*.6,.022,.03)),.035*uFace.z+.001);
      d=min(d,min(teethRow(mu),teethRest(mu)));
      d=smin(d,tongueD(mu),.01);
    }
    d=min(d,min(sdSphere(q-gEL,gRL),sdSphere(q-gER,gRR)));
  }
  return d;
}
float map(vec3 p){ return mapLocal(toLocal(p))*gScale; }
vec3 calcNormal(vec3 p, float t){
  float e=.0008*t;
  vec2 k=vec2(1,-1);
  return normalize(k.xyy*map(p+k.xyy*e)+k.yyx*map(p+k.yyx*e)+k.yxy*map(p+k.yxy*e)+k.xxx*map(p+k.xxx*e));
}
float calcAO(vec3 p, vec3 n){
  float o=0., s=1.;
  for(int i=1;i<=3;i++){ float h=.03+.09*float(i); o+=(h-map(p+n*h))*s; s*=.6; }
  return clamp(1.-1.7*o,0.,1.);
}
float softShadow(vec3 ro, vec3 rd){
  float r=1., t=.035;
  for(int i=0;i<8;i++){ float h=map(ro+rd*t); r=min(r,8.*h/t); t+=clamp(h,.05,.28); if(r<.01||t>1.6) break; }
  r=clamp(r,0.,1.); return r*r*(3.-2.*r);
}

// material: 0 body (mouth interior blended in by weight), 1 eye, 3 nose, 4 tooth, 5 tongue
float gMouthW;
float material(vec3 q, out vec3 eyeC, out float eyeR){
  eyeC=gEL; eyeR=gRL; gMouthW=0.;
  vec3 fc=q-vec3(0.,.95,.32);
  if(length(fc)>.75) return 0.;
  float el=sdSphere(q-gEL,gRL), er=sdSphere(q-gER,gRR);
  float lid=min(lidD(q,gEL,gRL,uLid.x,uLid.z,-1.),lidD(q,gER,gRR,uLid.y,uLid.w,1.));
  if(er<el){ eyeC=gER; eyeR=gRR; }
  float ed=min(el,er);
  if(ed<.007 && lid>ed+.003) return 1.;
  if(q.z>.1 && q.y>gMt-.36 && q.y<gMt+.28){
    vec3 mu=mouthUV(q);
    if(min(teethRow(mu),teethRest(mu))<.006) return 4.;
    if(tongueD(mu)<.008) return 5.;
    gMouthW=smoothstep(.016,-.002,mouth2D(mu.xy));
  }
  if(sdEll(q-gNose,vec3(.034,.024,.028)*(1.+.3*uFx.y))<.008) return 3.;
  return 0.;
}

vec3 L1=normalize(vec3(-.62,.72,.58));
vec3 LR=normalize(vec3(.75,.45,-.6));

// soft coat patches: one warped low-frequency noise in object space, so the pattern moves with the body
vec3 coat(vec3 q, vec3 alb, float amt){
  vec3 w=q*uCoat.z+uCoat.y;
  float n1=noise(w+1.3*noise(w*1.3+3.1));
  vec3 c=mix(alb,uCoatA,smoothstep(.3,.8,n1)*amt*.55);
  return mix(c,uCoatB,smoothstep(.62,.2,n1)*amt*.45);
}

// plush lighting: warm key with a warm penumbra, cool sky fill, warm bounce from the page below,
// a dim back light, and a fresnel "glow" that stands in for light scattering in the fuzz
vec3 shadePlush(vec3 n, vec3 nn, vec3 rd, vec3 alb, float ao, float sh, float fuzz){
  float ndl=dot(nn,L1);
  float dif=clamp(ndl,0.,1.);
  float wr=clamp((ndl+.45)/1.45,0.,1.);
  vec3 shc=vec3(sh,mix(sh,sh*sh,.4),sh*sh);                            // shadows edge into warm, not grey
  float fre=clamp(1.+dot(n,rd),0.,1.);
  float sky=sqrt(clamp(.5+.5*nn.y,0.,1.));
  float bou=sqrt(clamp(.15-.85*nn.y,0.,1.));
  float bac=clamp(.2+.8*dot(nn,normalize(vec3(-L1.x,0.,-L1.z))),0.,1.);
  float sss=fre*sky*(.3+.7*dif*sh);
  vec3 lin=vec3(0.);
  lin+=dif*vec3(2.05,1.8,1.5)*shc;                                     // key (warm)
  lin+=max(wr-dif,0.)*vec3(.55,.38,.26)*mix(.5,1.,sh);                   // wrap: soft, warm terminator
  lin+=sky*vec3(.34,.37,.46)*ao;                                        // sky fill (cool)
  lin+=bou*vec3(.42,.36,.28)*ao;                                        // page bounce (warm)
  lin+=bac*vec3(.16,.13,.11)*ao;                                        // back
  lin+=sss*vec3(1.1,.85,.7)*ao*(.6+.4*fuzz);                            // fuzz glow at grazing angles
  vec3 col=alb*lin;
  float rim=pow(fre,3.)*clamp(dot(n,LR)+.5,0.,1.);
  col+=mix(vec3(1.,.97,.92),alb,.3)*rim*.55*ao;                           // rim from behind-right
  col+=mix(alb,vec3(1.),.5)*pow(fre,2.)*.18*fuzz*ao;                     // velvet sheen
  return col;
}

void main(){
  setup();
  vec2 fc=gl_FragCoord.xy-uOff;
  vec2 uv=(fc-.5*uRes)/(.5*uRes.y);
  float cy=uFrame.x, hh=uFrame.y, dist=uFrame.z;
  vec3 ro=vec3(0.,cy+dist*.09,dist);
  vec3 ta=vec3(0.,cy,0.);
  vec3 fw=normalize(ta-ro), rt=normalize(cross(fw,vec3(0,1,0))), up=cross(rt,fw);
  float th=hh/dist;
  vec3 rd=normalize(fw+th*(uv.x*rt+uv.y*up));
  float pixK=th*2./uRes.y;
  float fuzz=uFx.x*(1.-uFx.y);

  // early out: a tight box around the creature (pose aware)
  float bsx=uBody.x, bsy=uBody.y;
  float pad=.12+abs(uPose.y)*1.3+abs(uBody.z)*2.5+abs(uBody.w)*2.5;
  vec3 bmin=vec3(-.92*bsx-pad, uPose.x-.1, -.75*bsx-pad);
  vec3 bmax=vec3( .92*bsx+pad, uPose.x+(1.56+uTuft.x*1.05)*bsy+pad, .82*bsx+pad);
  vec3 inv=1./rd, t0=(bmin-ro)*inv, t1=(bmax-ro)*inv, tmn=min(t0,t1), tmx=max(t0,t1);
  float tN=max(max(tmn.x,tmn.y),tmn.z), tF=min(min(tmx.x,tmx.y),tmx.z);
  float alpha=0.; vec3 col=vec3(0.);
  if(tF>max(tN,0.)){
    float t=max(tN,0.), tE=tF;
    float mPx=1e9, mT=t; bool hit=false;
    for(int i=0;i<64;i++){
      vec3 p=ro+rd*t;
      float d=map(p);
      float px=d/(pixK*t);
      if(px<mPx){ mPx=px; mT=t; }
      if(d<.0007*t){ hit=true; t+=d; t+=map(ro+rd*t); break; }   // two refinement steps for clean material edges
      t+=d;
      if(t>tE) break;
    }
    float tt=hit?t:mT;
    vec3 p=ro+rd*tt;
    vec3 q=toLocal(p);
    vec3 n=vec3(0.,0.,1.);
    if(hit){ alpha=1.; n=calcNormal(p,tt); }
    else if(mPx<1.){ alpha=1.-mPx; n=calcNormal(p,tt); }        // crisp, anti-aliased silhouette
    if(alpha>0.){
      vec3 eC; float eR;
      float mat=material(q,eC,eR);
      float ao=calcAO(p,n);
      float sh=softShadow(p+n*.01,L1);
      if(mat==1.){
        // eye: glossy white ball with a pupil that looks at uLook
        vec3 dp=normalize(q-eC);
        float pr=uEye.z*(1.+.55*uFx.y);
        bool isL=eC.x<0.;
        float top=isL?uLid.x:uLid.y, bot=isL?uLid.z:uLid.w;
        // gaze, kept where the pupil can always be seen: inside a cone around the eye's
        // resting direction (never behind the socket) and inside the lid opening
        vec3 f0=normalize(vec3(eC.x*1.1,.02,1.));
        vec3 g=normalize(uLook-eC);
        float cg=dot(g,f0), ma=.62;
        if(cg<cos(ma)){ vec3 pp=normalize(g-f0*cg+vec3(1e-5)); g=f0*cos(ma)+pp*sin(ma); }
        float hi=(top+.3)-.4*g.z-pr*1.05-.08, lo=-(bot+.2)+.3*g.z+pr*1.05+.06;
        float gy=lo>hi? .5*(lo+hi) : clamp(g.y,lo,hi);
        g=vec3(normalize(g.xz+vec2(0.,1e-4))*sqrt(max(1.-gy*gy,0.)),gy).xzy;
        float ca=dot(dp,g);
        float edge=pixK*tt/(eR*gScale)*.6+.004;   // one pixel in eye angle (no derivatives: we are in a branch)
        vec3 side=normalize(cross(g,vec3(0,1,0)));
        float sx=dot(dp-g*ca,side);
        float pd=acos(clamp(ca,-1.,1.));
        float pupil=1.-smoothstep(pr-edge,pr+edge,pd*(1.+.18*abs(sx)/max(pd,.001)));
        vec3 white=vec3(.93,.93,.92);
        float ndv=clamp(dot(n,-rd),0.,1.);
        white=mix(white,vec3(.66,.70,.80),pow(1.-ndv,2.2)*.8);
        white*=mix(.62,1.,smoothstep(.1,.7,dp.z));
        vec3 alb=mix(white,vec3(.008,.01,.009),pupil);
        float dif=clamp(dot(n,L1)*.6+.4,0.,1.)*mix(.55,1.,sh);
        col=alb*(vec3(1.,.98,.95)*1.5*dif+vec3(.45,.5,.6)*.55)*mix(.35,1.,ao);
        vec3 rf=reflect(rd,n);
        float sp=pow(max(dot(rf,normalize(L1+vec3(.1,.05,.2))),0.),160.)*7.;
        sp+=pow(max(dot(rf,normalize(vec3(.6,.25,.75))),0.),900.)*5.*(.4+uEye.w);
        sp+=uEye.w*pow(max(dot(rf,normalize(vec3(-.25,-.35,.9))),0.),500.)*5.;
        col+=vec3(1.,.99,.97)*sp*mix(.25,1.,ao);
        col+=vec3(.7,.8,1.)*pow(1.-ndv,4.)*.25;
      } else if(mat==4.){
        // ivory teeth: soft wrap light, warmer and darker toward the gum
        vec3 mu=mouthUV(q);
        float gum=smoothstep(-.03,.005,mu.y-gLip);
        vec3 iv=mix(vec3(.93,.88,.74),vec3(.7,.45,.42),gum*.5);
        col=iv*(clamp(dot(n,L1)*.45+.55,0.,1.)*1.25*mix(.6,1.,sh)+vec3(.25,.22,.2))*mix(.35,1.,ao);
        col+=pow(max(dot(reflect(rd,n),L1),0.),40.)*.35*ao;
      } else if(mat==5.){
        vec3 alb=vec3(.62,.16,.2);
        col=alb*(.25+.9*ao)*(.45+.55*clamp(dot(n,L1)+.5,0.,1.));
        col+=pow(max(dot(reflect(rd,n),L1),0.),30.)*.15*ao;
      } else {
        float front=smoothstep(-.05,.25,q.z);
        float amt=uCoat.x*(1.-.7*uFx.y);
        vec3 alb=coat(q,uCol,amt);
        float fn=noise(q*vec3(22.,9.,22.));
        // belly patch (keeps a whisper of the coat)
        float be=length((q.xy-vec2(0.,.44))/vec2(.37,.31));
        float belly=(1.-smoothstep(.72,1.,be+(fn-.5)*.14*fuzz))*front;
        alb=mix(alb,mix(uBelly,alb,.12*amt),belly);
        alb=mix(alb,uBelly,smoothstep(.12,.05,q.y)*.75*front);
        vec2 cq=vec2(abs(q.x),q.y)-vec2(.37,.86);
        float ch=1.-smoothstep(.0,1.,length(cq/vec2(.12,.08)));
        alb=mix(alb,uCheek,ch*front*(.65+.35*uFx.w));
        // brows are a slightly deeper shade of the coat
        float bw=browD(q);
        alb=mix(alb,alb*alb*1.1,(1.-smoothstep(-.01,.025,bw))*.75);
        if(mat==3.) alb=mix(uCol,vec3(0.),.62);
        // fine felt: tiny isotropic jitter of the normal and a little albedo variation
        float fd=noise(q*vec3(60.,24.,60.));
        alb*=1.-fuzz*.08*fd;
        vec3 nn=n;
        if(fuzz>0.){
          vec3 jn=vec3(fd,noise(q*70.),fn)-.5;
          nn=normalize(n+jn*fuzz*.2);
        }
        col=shadePlush(n,nn,rd,alb,ao,sh,fuzz);
        // mouth interior: deep and warm, blended in so the lips fold softly
        if(gMouthW>0.){
          vec3 mu=mouthUV(q);
          float gum=smoothstep(-.05,.0,mu.y-gLip)*uMouth.w;
          vec3 inside=mix(uCol*.06+vec3(.05,.008,.015),vec3(.32,.07,.09),gum*.6);
          col=mix(col,inside*(.35+.9*ao),gMouthW);
        }
      }
    }
  }
  // tone + gamma
  col*=vec3(1.05,1.,.95);                                     // warm grade
  col=1.06*col/(1.+col*.2);                                    // soft highlight compression
  col=pow(max(col,0.),vec3(1./2.2));
  col=clamp(col,0.,1.); col=mix(col,col*col*(3.-2.*col),.22);  // gentle S-curve

  // ground contact shadow (sRGB, composited under the creature)
  float sa=0.;
  if(rd.y<0. && alpha<1.){
    float tg=-ro.y/rd.y;
    vec3 gp=ro+rd*tg;
    float lift=uPose.x;
    vec2 g2=gp.xz-vec2(.14+lift*.2,-.05);
    float R=.66*uBody.x*(1.+lift*.9);
    float blob=exp(-dot(g2/vec2(R,R*.62),g2/vec2(R,R*.62))*2.2)/(1.+lift*2.5);
    vec2 g3=gp.xz-vec2(0.,.08);
    float tight=exp(-dot(g3/vec2(.55*uBody.x,.3),g3/vec2(.55*uBody.x,.3))*3.)/(1.+lift*8.);
    float occ=0.;
    if(dot(g3,g3)<.8){ float dd=map(gp+vec3(0.,.07,0.)); occ=clamp(1.-dd/.09,0.,1.)/(1.+lift*10.); }
    sa=(blob*.16+tight*.16+occ*.22)*uFx.z;
  }
  vec3 ink=vec3(21.,26.,22.)/255.;
  vec3 outc=col*alpha+ink*sa*(1.-alpha);
  float outa=alpha+sa*(1.-alpha);
  outColor=vec4(outc,outa);
}`;
