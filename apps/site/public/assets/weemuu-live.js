(function(){var e={idle:`idle`,think:`thinking`,read:`reading`,write:`writing`,happy:`happy`,surprised:`surprised`,needs:`needs-you`,asleep:`asleep`},t={weemuu:{id:`weemuu`,color:`#FFD60A`,eyes:[1.04,1],tuft:{len:.36,spread:.62,bend:-1.6,thick:.095},flop:[0,0],teeth:{rest:0,slot:0,row:1},coat:{seed:3.1,amt:.55,scale:1.6,shade:`#F0A500`,tint:`#FFF27A`},brow:[.45,.45,.04,.04],lid:[1.1,1.1],lidTilt:0,energy:1,calm:1,mouthW:1},duuni:{id:`duuni`,color:`#2E4FA3`,eyes:[1.1,.94],tuft:{len:.32,spread:.55,bend:-1.3,thick:.09},flop:[0,0],teeth:{rest:0,slot:0,row:1},coat:{seed:11.7,amt:.8,scale:1.8,shade:`#1E2F7A`,tint:`#5A86D6`},brow:[.3,.3,.05,.05],lid:[.98,1],lidTilt:0,energy:.55,calm:1.7,mouthW:.95},feeni:{id:`feeni`,color:`#8E3A86`,eyes:[.98,1.06],tuft:{len:.48,spread:.75,bend:-1.9,thick:.09},flop:[0,0],teeth:{rest:1,slot:0,row:2},coat:{seed:23.3,amt:1,scale:2.6,shade:`#5F1F66`,tint:`#C266A8`},brow:[.6,.5,.02,0],lid:[1.15,1.15],lidTilt:-.04,energy:1.35,calm:.7,mouthW:1.08},formi:{id:`formi`,color:`#A0522D`,eyes:[1,1],tuft:{len:.13,spread:.55,bend:0,thick:.1},flop:[0,0],teeth:{rest:0,slot:0,row:3},coat:{seed:37.9,amt:.7,scale:1.5,shade:`#73351A`,tint:`#CB8650`},brow:[.05,.05,.06,.06],lid:[.74,.74],lidTilt:.03,energy:.4,calm:1.4,mouthW:.88},kooti:{id:`kooti`,color:`#4F6B2E`,eyes:[1,1.02],tuft:{len:.34,spread:.55,bend:-1.3,thick:.09},flop:[0,.75],teeth:{rest:2,slot:0,row:1},coat:{seed:51.2,amt:.95,scale:2.4,shade:`#34491C`,tint:`#8AA84E`},brow:[.05,.85,.22,-.04],lid:[1.05,.62],lidTilt:0,energy:.75,calm:1,mouthW:.92}},n={tuft:`duuni`,long:`feeni`,nub:`formi`,flop:`kooti`},r=e=>{let t=parseInt(e.replace(`#`,``).slice(0,6),16)||0;return[(t>>16&255)/255,(t>>8&255)/255,(t&255)/255]},i=e=>`#${e.map(e=>Math.round(Math.min(1,Math.max(0,e))*255).toString(16).padStart(2,`0`)).join(``).toUpperCase()}`,a=(e,t,n)=>e.map((e,r)=>e+(t[r]-e)*n),o=e=>e.map(e=>e<=.04045?e/12.92:((e+.055)/1.055)**2.4);function s(e){let o=t[e.key]??t[n[e.ears]],s=t[n[e.ears]],c=e.colour.toUpperCase()===o.color.toUpperCase(),l=r(e.colour),u=o.coat.seed;if(!t[e.key])for(let t of e.seed??e.colour)u=(u*31+t.charCodeAt(0))%97;return{...o,id:e.key||`other`,color:e.colour,tuft:e.key&&t[e.key]&&n[e.ears]===e.key?o.tuft:s.tuft,flop:s.flop,coat:c?o.coat:{...o.coat,seed:u,shade:i(a(l,[0,0,0],.32)),tint:i(a(l,[1,1,1],.3))}}}function c(e){let t=r(e.color),n=a(t,[1,1,.97],.55),i=a(a(t,[1,.42,.45],.38),[1,1,1],.12);return{base:o(t),belly:o(n),cheek:o(i),coatA:o(r(e.coat.shade)),coatB:o(r(e.coat.tint))}}var l=class{x;v=0;t;constructor(e=0){this.x=e,this.t=e}step(e,t,n){let r=2*n*Math.sqrt(t),i=t*(this.t-this.x)-r*this.v;this.v+=i*e,this.x+=this.v*e}},u=(e,t,n)=>Math.min(n,Math.max(t,e)),d=(e,t,n)=>e+(t-e)*n,f=(e,t,n)=>{let r=u((n-e)/(t-e),0,1);return r*r*(3-2*r)};function p(e,t,n,r){let i=Math.hypot(e/r[0],t/r[1],n/r[2]),a=Math.hypot(e/(r[0]*r[0]),t/(r[1]*r[1]),n/(r[2]*r[2]));return i*(i-1)/Math.max(a,1e-5)}function m(e,t,n){let r=Math.max(n-Math.abs(e-t),0)/n;return Math.min(e,t)-r*r*n*.25}var h=(e,t,n,r)=>m(p(e,t-.54,n,[d(.57,.66,r),.55,d(.52,.58,r)]),p(e,t-1.03,n-.02,[d(.45,.55,r),.5,d(.44,.48,r)]),d(.2,.45,r));function g(e,t,n){let r=1.3;for(let i=0;i<40;i++){let i=h(e,t,r,n);if(r-=i,Math.abs(i)<1e-5)break}return r}function _(e,t,n,r,i,a,o){let s=1+.3*r,c=t*s,l=n*s,u=1.03+.02*r,d=-c*.86,f=l*.86,p=[d,u,g(d*.75,u,e)-c*.36,c],m=[f,u,g(f*.75,u,e)-l*.36,l],h=u-Math.max(c,l)*.88,_=[0,h,g(0,h,e)+.006,0],v=h-.072,y=g(0,v-.05,e),b=y-(.045+.13*i[3]),[,x,S]=i,[C,w]=a,T=Math.min(Math.min(C-x+S,w),C+x),E=(e,t,n,r)=>{let i=e[3],a=.4-.16*t,o=r*.12,s=Math.cos(a),c=Math.sin(a),l=Math.hypot(o,s,c);return[e[0]+o/l*i*1.09,e[1]+s/l*i*1.09,e[2]-i*.28+c/l*i*1.09,-n*r]};return[p,m,_,[v,b,T,y],E(p,o[0],o[2],-1),E(m,o[1],o[3],1)]}var v={round:.5,eye:1,stiff:1,fuzz:.6,coat:.6},y=class{def;pal;rand;sy=new l(1);shx=new l(0);shz=new l(0);tilt=new l(0);yaw=new l(0);tL=new l(0);tR=new l(0);aL=new l(0);aR=new l(0);fL=new l(0);fR=new l(0);mw=new l(.24);mh=new l(.075);mo=new l(.034);mopen=new l(0);mcy=new l(0);mcut=new l(0);mk=new l(1.25);chk=new l(.35);llip=new l(1);bL;bR;btL;btR;lidT;lidT2;lidB=new l(1.15);pup=new l(.3);spark=new l(0);look=[0,1.2,5];lookT=[0,1.2,5];nextGlance=0;saccadeRate=26;blinkT;blinkDur=0;doubleBlink=!1;lidClose=0;lift=0;liftV=0;hop=null;state=`idle`;stateTime=0;pointer=null;pointerT=-99;time=0;constructor(e,t=Math.random){this.def=e,this.pal=c(e),this.rand=t,this.bL=new l(e.brow[0]),this.bR=new l(e.brow[1]),this.btL=new l(e.brow[2]),this.btR=new l(e.brow[3]),this.lidT=new l(e.lid[0]),this.lidT2=new l(e.lid[1]),this.blinkT=this.between(1,3)}between(e,t){return e+this.rand()*(t-e)}setState(e){(e!==this.state||e===`needs-you`)&&(this.state=e,this.stateTime=0,this.nextGlance=0,this.hop=e===`needs-you`?{phase:`antic`,t:0}:null,this.sy.v-=1.6)}poke(e=0){this.sy.v-=3.2*(.7+.3*this.rand()),this.shx.v+=(e||this.between(-1,1))*2.2,this.shz.v-=1.2,this.tL.v+=this.between(6,10),this.tR.v-=this.between(6,10)}update(e,t){this.time=t,this.stateTime+=e;let n=this.def,r=n.energy,i=this.state,a=this.stateTime,o=1+.014*Math.sin(t*2.1/n.calm),s=0,c=0,l=0,p=0,m=0,h=0,g=0,_=0,y=.22*n.mouthW,b=.07,x=.034,S=0,C=0,w=0,T=1.25,E=.35,D=1,[O,k,A,j]=n.brow,M=n.lid[0],N=n.lid[1],P=1.15,F=.37,I=0,L=null,R=[0,1.4,5];if(i===`idle`){L=()=>this.rand()<.6?R.slice():[this.between(-1.8,1.8)*r,this.between(1,2.4),4];let e=t*3.3*(.75+.25*r)/Math.sqrt(n.calm);o=1+.022*Math.sin(e)*(.6+.4*r),l=.03*Math.sin(e*.5),s=.012*Math.sin(e*.5+.6),n.id===`kooti`&&(N=.38)}else if(i===`asleep`)M=-.6,N=-.6,P=.3,o=1+.02*Math.sin(t*1.1),l=.06,y=.15,b=.04,E=.2,O=0,k=0,this.lookT=[0,.6,5];else if(i===`thinking`){let e=n.id===`duuni`?-1:1;this.lookT=[e*(1.8+.3*Math.sin(t*.5)),3.6+.3*Math.sin(t*.8),3.2],l=e*(.1+.04*Math.sin(t*.6)),p=e*.16,M=Math.max(.55,n.lid[0]-.05),N=Math.max(.55,n.lid[1]-.05),P=.82,y=.15,b=.035,x=.022,T=.7,E=.1,e>0?[k,A,O]=[.85,.18,-.15]:[O,j,k]=[.85,.18,-.15],e>0?m=.35+.12*Math.sin(t*3.2):h=.35+.12*Math.sin(t*3.2),c=-.02,o=1+.01*Math.sin(t*1.4)}else if(i===`reading`){let e=1.9/(.85+r*.25),t=a%e/e,i=t<.85?d(-1.1,1.1,t/.85):d(1.1,-1.1,(t-.85)/.15),o=Math.floor(a/e)%5;this.lookT=[i,-.2-o*.12,3.2],p=i*.06,M=Math.min(n.lid[0],.5),N=Math.min(n.lid[1],.5),c=.03,[m,h,g,_]=[.25,.25,.5,.5],[y,b,x,T,E]=[.2,.05,.026,1.1,.2],O=O*.5-.15,k=k*.5-.15,A=.1,j=.1}else if(i===`writing`)[M,N,P]=[.38,.38,.42],c=.07*(Math.max(0,Math.sin(t*5.5))*+(Math.sin(t*.9)>-.2))+.02,l=-.05,this.lookT=[.4+.25*Math.sin(t*2.3),-1.2,3],h=.15+.15*Math.sin(t*11),_=.7,[y,b,x,T,E]=[.18,.05,.026,.8,.25],[O,k,A,j]=[-.4,-.4,.35,.35];else if(i===`happy`){[M,N,P,F,I]=[1.2,1.2,.62,.4,1],[y,b,x,S,T,E]=[.27*n.mouthW,.19,.9,1,1.3,1],[O,k,A,j]=[.85,.85,.06,.06];let e=Math.max(0,1-a/1.2),i=t*8.5*(.8+.2*r);o=1+.07*Math.sin(i)*e,s=.035*Math.sin(i*.5)*e,l=.06*Math.sin(i*.5)*e,m=1.25+.35*Math.sin(i)*e,h=1.25+.35*Math.sin(i+.4)*e,L=()=>[this.between(-.6,.6),this.between(.9,1.6),5]}else if(i===`surprised`)[M,N,P,F,I]=[1.25,1.25,1.25,.24,.4],[y,b,x,C,w,S]=[.065,.075,.9,-.075,.5,.6],[O,k,A,j,T,E,D]=[1.2,1.2,-.05,-.05,0,0,0],o=1.05+.01*Math.sin(t*3),m=.55,h=.55,c=-.03,L=()=>[this.between(-.7,.7),this.between(1,1.7),5];else if(i===`needs-you`){this.lookT=R.slice(),[M,N,F]=[1,1,.31],[y,b,x,T,E,O,k,A,j]=[.24,.08,.036,1.7,.5,.65,.65,0,0];let n=this.hop;n&&(n.t+=e,n.phase===`antic`?([o,c,m,h,M,N]=[.74,.04,-.25,-.25,.6,.6],this.lookT=[0,1.6,5],n.t>.34&&(n.phase=`air`,n.t=0,this.liftV=2.7,this.sy.v+=3.2)):n.phase===`air`?([o,m,h,S,y,b,x,C,w,T,E,D,O,k]=[1.07,.9,.9,.4,.07,.08,.9,-.07,.5,0,0,0,.9,.9],this.lift<=0&&this.liftV<0&&n.t>.05&&(this.lift=0,this.liftV=0,this.sy.v-=6.5,this.tL.v-=8,this.tR.v-=8,n.phase=`land`,n.t=0)):n.phase===`land`?n.t>.25&&(n.phase=`wave`,n.t=0):n.phase===`wave`?(h=1.6+.45*Math.sin(n.t*13),_=.25,l=-.05,[y,b,x,T,E,P]=[.26,.1,.05,1.6,.85,.85],n.t>2.2&&(n.phase=`attend`,n.t=0)):n.phase===`attend`&&(l=.04*Math.sin(t*1.1),n.t>8&&(n.phase=`antic`,n.t=0)))}this.pointer&&t-this.pointerT<2.5&&i!==`needs-you`&&i!==`asleep`&&this.pointer?(this.lookT=[this.pointer[0]*3.2,1+this.pointer[1]*3.2,4],this.saccadeRate=16):L?t>this.nextGlance&&(this.lookT=L(),this.nextGlance=t+this.between(.9,3.2)*n.calm,this.saccadeRate=28,this.rand()<.25&&(this.blinkT=Math.min(this.blinkT,.05))):this.saccadeRate=i===`reading`?40:9;let z=Math.max(1,Math.ceil(e/(1/240))),B=e/z,V=170*v.stiff*(.7+.3*r),H=.2+.06/v.stiff;this.sy.t=o,this.shx.t=s,this.shz.t=c,this.tilt.t=l,this.yaw.t=p,this.aL.t=m,this.aR.t=h,this.fL.t=g,this.fR.t=_,this.mw.t=y,this.mh.t=b,this.mo.t=x,this.mopen.t=S,this.mcy.t=C,this.mcut.t=w,this.mk.t=T,this.chk.t=E,this.llip.t=D,this.bL.t=O,this.bR.t=k,this.btL.t=A,this.btR.t=j,this.lidB.t=P,this.pup.t=F,this.spark.t=I;let U=u((this.look[1]-1.07)/Math.max(1,this.look[2]),-.6,.6);this.lidT.t=Math.min(1.2,M+(i===`asleep`?0:U*.7)),this.lidT2.t=Math.min(1.2,N+(i===`asleep`?0:U*.7));for(let e=0;e<z;e++){this.sy.step(B,V,H),this.shx.step(B,V*.8,H+.05),this.shz.step(B,V*.8,H+.05),this.tilt.step(B,60,.45),this.yaw.step(B,40,.7),this.aL.step(B,140,.35),this.aR.step(B,140,.35),this.fL.step(B,80,.6),this.fR.step(B,80,.6);for(let e of[this.mw,this.mh])e.step(B,220,.75);for(let e of[this.mo,this.mopen,this.mcy])e.step(B,220,.8);this.mcut.step(B,220,.9),this.mk.step(B,200,.8),this.chk.step(B,150,.7),this.llip.step(B,200,.9),this.bL.step(B,180,.5),this.bR.step(B,180,.5),this.btL.step(B,180,.6),this.btR.step(B,180,.6),this.lidT.step(B,500,.9),this.lidT2.step(B,500,.9),this.lidB.step(B,300,.9),this.pup.step(B,60,.9),this.spark.step(B,40,1),(this.liftV!==0||this.lift>0)&&(this.liftV-=15*B,this.lift+=this.liftV*B,this.lift<0&&!(this.hop&&this.hop.phase===`air`)&&(this.lift=0,this.liftV=0));let e=-(this.sy.v*.1+this.liftV*.05)-this.shx.v*.6-this.tilt.v*.4;this.tL.t=e,this.tR.t=-e,this.tL.step(B,150,.12),this.tR.step(B,120,.12)}let W=1-Math.exp(-e*this.saccadeRate);for(let e=0;e<3;e++)this.look[e]+=(this.lookT[e]-this.look[e])*W;this.blinkT-=e,this.blinkT<=0&&this.blinkDur<=0&&i!==`writing`&&i!==`asleep`&&(this.blinkDur=.19,this.doubleBlink=this.rand()<.2,this.blinkT=this.between(2,5)*n.calm);let G=0;if(this.blinkDur>0){this.blinkDur-=e;let t=1-this.blinkDur/.19;G=t<.4?f(0,.4,t):1-f(.4,1,t),this.blinkDur<=0&&this.doubleBlink&&(this.doubleBlink=!1,this.blinkDur=.19)}this.lidClose=G}staticPose(){this.hop=this.state===`needs-you`?{phase:`wave`,t:.06}:null;for(let e=0;e<60;e++)this.update(1/60,1.2);this.lift=0,this.liftV=0,this.sy.x=this.state===`happy`?1:this.sy.t,this.sy.v=0,this.shx.x=0,this.shz.x=this.shz.t,this.tL.x=0,this.tR.x=0,(this.state===`idle`||this.state===`happy`)&&(this.lookT=[0,1.4,5]),this.lidClose=0,this.blinkDur=0,this.look=this.lookT.slice(),this.state===`needs-you`&&(this.aR.x=1.6),this.state===`happy`&&(this.aL.x=1.25,this.aR.x=1.25)}uniforms(e={}){let t=this.def,n=e.small??0,r=this.sy.x,i=1/Math.sqrt(r),a=.2*v.eye,o=this.lidClose,s=d(this.lidT.x,-.6,o),c=d(this.lidT2.x,-.6,o),l=Math.min(this.lidB.x,d(1.2,.3,o)),f=this.state===`asleep`,p=u(this.mopen.x,0,1),m={time:this.time,pal:this.pal,body:[i,r,this.shx.x,this.shz.x],pose:[this.lift,this.tilt.x,this.yaw.x,v.round],look:this.look,eye:[a*t.eyes[0],a*t.eyes[1],this.pup.x,this.spark.x],lid:[n&&!f?Math.max(s,.85):s,n&&!f?Math.max(c,.85):c,n&&!f?1.2:l,n&&!f?1.2:l],lidTilt:t.lidTilt,mouth:[this.mw.x*(1-.08*n),this.mh.x*(1+.3*n),this.mo.x+.03*n,p],mouth2:[this.mcy.x,this.mcut.x,p*(1-u(this.mcut.x*3,0,1)),0],teeth:[n>.5?0:t.teeth.rest,t.teeth.slot,t.teeth.row,t.coat.seed],brow:[this.bL.x,this.bR.x,this.btL.x,this.btR.x],face:[this.mk.x,this.chk.x,this.llip.x*(1-n),0],coat:[v.coat*t.coat.amt,t.coat.seed,t.coat.scale,0],tuft:[t.tuft.len,t.tuft.spread,t.tuft.bend,t.tuft.thick],tuftA:[this.tL.x,this.tR.x,-t.flop[0],t.flop[1]],arm:[this.aL.x,this.aR.x,this.fL.x,this.fR.x],fx:[v.fuzz,n,e.shadow??1,this.spark.x],frame:e.frame??[1.1,1.36,6,1]};return{...m,g:_(v.round,m.eye[0],m.eye[1],n,m.mouth,m.mouth2,m.brow)}}},b=`#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1.,0.,1.); }`,x=`#version 300 es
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
}`,S=`uG0.uG1.uG2.uG3.uRes.uOff.uTime.uCol.uBelly.uCheek.uCoatA.uCoatB.uCoat.uBody.uPose.uLook.uEye.uLid.uLidTilt.uBrL.uBrR.uMouth.uMouth2.uFace.uTeeth.uTuft.uTuftA.uArm.uFx.uFrame`.split(`.`),C;function w(){if(C!==void 0)return C;C=null;try{let e=document.createElement(`canvas`),t=e.getContext(`webgl2`,{antialias:!1,alpha:!0,premultipliedAlpha:!0,preserveDrawingBuffer:!1});if(!t)return C;let n=t.getExtension(`WEBGL_debug_renderer_info`),r=String(t.getParameter(n?n.UNMASKED_RENDERER_WEBGL:t.RENDERER)),i=!1;try{i=localStorage.getItem(`weemuu.creature`)===`on`||/[?&]creature=on/.test(location.search)}catch{}if(/swiftshader|llvmpipe|softpipe|software|basic render/i.test(r)&&!i)return C;let a=(e,n)=>{let r=t.createShader(e);if(t.shaderSource(r,n),t.compileShader(r),!t.getShaderParameter(r,t.COMPILE_STATUS))throw Error(t.getShaderInfoLog(r)??`shader`);return r},o=t.createProgram();if(t.attachShader(o,a(t.VERTEX_SHADER,b)),t.attachShader(o,a(t.FRAGMENT_SHADER,x)),t.linkProgram(o),!t.getProgramParameter(o,t.LINK_STATUS))throw Error(`link`);t.useProgram(o),t.bindVertexArray(t.createVertexArray()),C={canvas:e,gl:t,U:Object.fromEntries(S.map(e=>[e,t.getUniformLocation(o,e)]))}}catch{C=null}return C}function T(e,t,n){let r=C,{gl:i,U:a}=r;(r.canvas.width<t||r.canvas.height<t)&&(r.canvas.width=Math.max(r.canvas.width,t),r.canvas.height=Math.max(r.canvas.height,t)),i.viewport(0,0,r.canvas.width,r.canvas.height),i.clearColor(0,0,0,0),i.clear(i.COLOR_BUFFER_BIT),i.viewport(0,0,t,t);let o=i.uniform4fv.bind(i),s=i.uniform3fv.bind(i);i.uniform2f(a.uRes,t,t),i.uniform2f(a.uOff,0,0),i.uniform1f(a.uTime,e.time),s(a.uCol,e.pal.base),s(a.uBelly,e.pal.belly),s(a.uCheek,e.pal.cheek),o(a.uBody,e.body),o(a.uPose,e.pose),s(a.uLook,e.look),o(a.uEye,e.eye),o(a.uLid,e.lid),i.uniform1f(a.uLidTilt,e.lidTilt),o(a.uMouth,e.mouth),o(a.uMouth2,e.mouth2),o(a.uFace,e.face),o(a.uTeeth,e.teeth),o(a.uBrL,e.g[4]),o(a.uBrR,e.g[5]),s(a.uCoatA,e.pal.coatA),s(a.uCoatB,e.pal.coatB),o(a.uCoat,e.coat),o(a.uTuft,e.tuft),o(a.uTuftA,e.tuftA),o(a.uArm,e.arm),o(a.uFx,e.fx),o(a.uFrame,e.frame),o(a.uG0,e.g[0]),o(a.uG1,e.g[1]),o(a.uG2,e.g[2]),o(a.uG3,e.g[3]),i.drawArrays(i.TRIANGLES,0,3),n.clearRect(0,0,t,t),n.drawImage(r.canvas,0,r.canvas.height-t,t,t,0,0,t,t)}var E={weemuu:{key:`weemuu`,colour:`#FFD60A`,ears:`tuft`},duuni:{key:`duuni`,colour:`#2E4FA3`,ears:`tuft`},feeni:{key:`feeni`,colour:`#8E3A86`,ears:`long`},formi:{key:`formi`,colour:`#A0522D`,ears:`nub`},kooti:{key:`kooti`,colour:`#4F6B2E`,ears:`flop`},tellu:{key:``,colour:`#3B6E80`,ears:`tuft`,seed:`Tellu`},ordo:{key:``,colour:`#6A4CB0`,ears:`tuft`,seed:`Ordo`},vakki:{key:``,colour:`#5D6478`,ears:`tuft`,seed:`Vakki`},ropi:{key:``,colour:`#7E5C3A`,ears:`tuft`,seed:`Ropi`}},D=e=>{let t=E[e]??E.duuni;return s({key:t.key,colour:t.colour,ears:t.ears,seed:t.seed})};function O(e){return e<=16?1:e<=24?.7:e<=32?.45:e<48?.2:0}function k(e){let t=O(e);return e>=48?[1.08,1.3,6,1]:[.92+.1*t,1-.14*t,6,1]}var A=new Map,j=()=>matchMedia(`(prefers-reduced-motion: reduce)`).matches,M=0,N=0,P=null,F=-99,I=new IntersectionObserver(e=>{for(let t of e){let e=A.get(t.target);e&&(e.on=t.isIntersecting)}L()});addEventListener(`pointermove`,e=>{P=[e.clientX,e.clientY],F=performance.now()/1e3,L()},{passive:!0}),matchMedia(`(prefers-reduced-motion: reduce)`).addEventListener(`change`,()=>{for(let e of A.values())e.drawnStill=``;L()});var L=()=>{M||=requestAnimationFrame(U)};function R(t){return t?t.split(`,`).map(e=>e.trim().split(`:`)).map(([e,t])=>[Number(e),t]).filter(([t,n])=>Number.isFinite(t)&&n in e).sort((e,t)=>e[0]-t[0]):[]}function z(t,n){n in e&&(t.state=n,t.cr.setState(e[n]))}function B(e){let t=A.get(e);if(!t)return;let n=e.dataset.run??null;if(t.timeline=R(e.dataset.timeline),n!==t.run&&(t.run=n,t.timeline.length&&(t.tlStart=performance.now()/1e3,t.tlNext=0)),!t.timeline.length){let n=e.dataset.state||`idle`;n!==t.state&&z(t,n)}t.drawnStill=``,L()}function V(e){if(A.has(e)||!w())return;let t=e.getContext(`2d`);if(!t)return;let n=Number(e.dataset.size)||e.clientWidth||200,r={el:e,c2:t,cr:new y(D(e.dataset.weemuu??`duuni`)),size:n,on:!1,state:`idle`,run:null,timeline:[],tlStart:0,tlNext:0,drawnStill:``};A.set(e,r),e.classList.add(`is-live`),I.observe(e),new MutationObserver(()=>B(e)).observe(e,{attributes:!0,attributeFilter:[`data-state`,`data-run`,`data-timeline`]}),e.addEventListener(`pointerdown`,()=>{j()||(r.cr.poke(),L())}),B(e)}function H(){for(let e of document.querySelectorAll(`canvas[data-weemuu]`))V(e);for(let e of[...A.keys()])e.isConnected||(I.unobserve(e),A.delete(e))}function U(t){if(M=0,!C||document.hidden)return;let n=t/1e3,r=Math.min(.05,N?(t-N)/1e3:1/60);N=t;let i=Math.min(2,Math.max(1,devicePixelRatio||1)),a=j(),o=[...A.values()].filter(e=>e.on&&e.el.isConnected),s=a?[]:o.slice().sort((e,t)=>t.size-e.size).slice(0,3),c=!1;for(let t of o){let o=Math.round(t.size*i);if(t.el.width!==o&&(t.el.width=o,t.el.height=o,t.drawnStill=``),t.timeline.length&&t.run!==null){let e=n-t.tlStart;if(a){let e=t.el.dataset.still??t.timeline[t.timeline.length-1][1];t.state!==e&&z(t,e)}else for(;t.tlNext<t.timeline.length&&t.timeline[t.tlNext][0]<=e;)z(t,t.timeline[t.tlNext][1]),t.tlNext++;t.tlNext<t.timeline.length&&(c=!0)}if(s.includes(t)){if(P&&n-F<2.5){let e=t.el.getBoundingClientRect();t.cr.pointer=[(P[0]-(e.left+e.width/2))/(e.height*1.1),-(P[1]-(e.top+e.height*.42))/(e.height*1.1)],t.cr.pointerT=F}t.cr.update(r,n),T(t.cr.uniforms({frame:k(t.size)}),o,t.c2),t.drawnStill=``,c=!0}else{let n=`${t.state}|${o}`;if(t.drawnStill!==n){let r=new y(t.cr.def,()=>.5);r.setState(e[t.state]),r.staticPose(),T(r.uniforms({frame:k(t.size)}),o,t.c2),t.drawnStill=n}}t.el.classList.add(`is-drawn`)}c?L():N=0}function W(){H(),new MutationObserver(H).observe(document.documentElement,{childList:!0,subtree:!0}),document.addEventListener(`visibilitychange`,L)}document.readyState===`loading`?document.addEventListener(`DOMContentLoaded`,W):W()})();