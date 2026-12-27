/** Moves every point of light: a calm sphere, listening ripples, a thinking galaxy or a speaking burst, blended by W. */
export const VERTEX = `attribute vec4 p;uniform highp vec4 W;uniform float t,amp,R,px,boot,F;uniform vec2 res,ctr,tilt;varying float d,s,e;
float n(vec3 q){return sin(q.x*3.1+t*.7)*sin(q.y*3.7-t*.5)*sin(q.z*2.9+t*.6)+.5*sin(q.x*6.3-t)*sin(q.z*5.7+t*.8)*sin(q.y*5.1);}
void main(){vec3 q=p.xyz;s=p.w;e=0.;float k=n(q);float layer=s<.3?.5+.45*s/.3:1.;
vec3 A=q*layer*(1.+.07*k);
float rip=sin(q.y*15.-t*9.)*.5+.5;vec3 B=q*(.78+.1*k+(.06+.2*amp)*rip)*layer;
float rad=.22+1.15*sqrt(s);float an=atan(q.z,q.x);float arm=floor(an/2.0944+.5)*2.0944;an=mix(an,arm,.5)-rad*3.6+t*1.25;vec3 C=vec3(cos(an)*rad,q.y*.1/(rad+.2)+.03*k,sin(an)*rad);
float sp=pow(abs(n(q*1.7+t*.5)),1.4);vec3 E=q*layer*(.92+amp*(.75*sp+.12*sin(q.x*8.+t*6.)));
vec3 o=A*W.x+B*W.y+C*W.z+E*W.w;e=W.w*amp*sp+W.y*amp*rip*.6;
if(s>.93){float g=floor((s-.93)/.0234);float a=atan(q.z,q.x)*1.+t*(.35+.2*g);float rr=1.17+.09*g;vec3 O=vec3(cos(a)*rr,0.,sin(a)*rr);float x=.5+g*1.05;O=vec3(O.x,O.y*cos(x)-O.z*sin(x),O.y*sin(x)+O.z*cos(x));o=mix(O*.93,o,W.z);e+=1.5*pow(max(0.,cos(a-t*(1.+g))),40.);}
o=mix(q*(3.5+6.*s),o,boot);o*=1.-.25*F;
float a=t*.22+tilt.x;o.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*o.xz;float b=.38+tilt.y+.25*W.z;o.yz=mat2(cos(b),-sin(b),sin(b),cos(b))*o.yz;
float z=3.4/max(.6,3.4-o.z);d=o.z*.5+.5;vec2 u=ctr+o.xy*z*R;gl_Position=vec4(u/res*2.-1.,0.,1.);gl_PointSize=min(px*(1.4+1.9*min(d,1.)+2.4*e)*z,px*9.);}`

export const FRAGMENT = `precision highp float;uniform highp vec4 W;uniform vec3 a,b,hot;varying float d,s,e;void main(){float r=length(gl_PointCoord-.5)*2.;float g=exp(-r*r*3.5)*(1.-smoothstep(.8,1.,r));vec3 c=mix(b,a,clamp(d*1.1,0.,1.));c=mix(c,vec3(1.),clamp(d*d*.16+e*.34,0.,.75));if(s>.9&&s<.93)c=mix(c,hot,.85);gl_FragColor=vec4(c,g*(.16+.3*W.z+.6*d*d*(1.-.45*W.z)+e*.5)*1.15);}`
