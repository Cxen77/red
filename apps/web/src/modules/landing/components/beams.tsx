"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

type RGB = [number, number, number];
const hex = (h: string): RGB => [
  Number.parseInt(h.slice(1, 3), 16) / 255,
  Number.parseInt(h.slice(3, 5), 16) / 255,
  Number.parseInt(h.slice(5, 7), 16) / 255,
];

/* Two 7-step ramps, darkest first; the shader blends from the left ramp to the right one. */
const RAMPS = {
  night: {
    left: ["#0a0a0a", "#07130e", "#0a281c", "#0e4430", "#147350", "#22b07a", "#5fe6b0"],
    right: ["#0a0a0a", "#071512", "#0a2e24", "#0d4d3c", "#13806a", "#2cc79a", "#7cf0c8"],
  },
  dawn: {
    left: ["#0a0a0a", "#07130e", "#0a281c", "#0e4430", "#147350", "#22b07a", "#5fe6b0"],
    right: ["#0a0a0a", "#170b05", "#2d1208", "#4d1f0c", "#9a3412", "#f97316", "#fed7aa"],
  },
} as const;

const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

/* Soft diagonal light beams, colored along a 7-step ramp and blended from a left ramp to a right
   one. Drawn at half resolution and scaled up smoothly. */
const FRAG = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_mode;
uniform vec3 u_a[7];
uniform vec3 u_b[7];
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
vec3 pick(vec3 r[7], float k){
  vec3 c=r[0];
  for(int j=1;j<7;j++){if(float(j)<=k)c=r[j];}
  return c;
}
void main(){
  vec2 uv=gl_FragCoord.xy/u_res;
  float asp=u_res.x/u_res.y;
  vec2 p=vec2(uv.x*asp,uv.y);
  float t=u_time;
  // Coordinate across the beams (steep diagonal) and along them.
  float a=1.13;
  float across=p.x*sin(a)+p.y*cos(a);
  float along=p.x*cos(a)-p.y*sin(a);
  float wob=noise(vec2(along*1.6,t*.05))*.35;
  float v;
  if(u_mode<.5){
    // Hero: ribbed green glass rising off the top of the product window, in CSS pixels (drawn at
    // full size). Narrow curved strips, each with a lit edge, over one soft field of color.
    vec2 q=gl_FragCoord.xy;
    float W=56.;
    // The window's top edge sits 18px above the canvas bottom, with an 18px rounded corner.
    // Below that edge nothing is drawn, except in the corner where the panes follow the curve.
    // The grid is anchored so the last lit edge meets the corner at its 45deg point, and nothing
    // is drawn right of it.
    float R=18.;
    vec2 cc=vec2(u_res.x-R,0.);
    if(q.y<R&&(q.x<cc.x||length(q-cc)<R)){gl_FragColor=vec4(0.,0.,0.,1.);return;}
    // A gentle bend: the panes lean further the higher they rise.
    float k=.0003;
    float yc=R*.7071;
    float corner=u_res.x-R+yc+yc*.34+yc*yc*k;
    float xr=q.x+q.y*.34+q.y*q.y*k;
    if(xr>corner+1.5){gl_FragColor=vec4(0.,0.,0.,1.);return;}
    float xs=(xr-corner)/W+64.;
    float fx=fract(xs);
    float yy=max(q.y-R,0.)/(u_res.y-R);
    // Ribbed glass: one soft field of color behind the strips, each strip showing it shifted, so
    // the swath breaks into steps. sn runs 0..1 across the canvas along the strips.
    float sn=(xr+(fx-.5)*W*1.4)/corner;
    sn+=.015*sin(t*.2+yy*3.);
    vec3 deep=vec3(.035,.25,.17);
    vec3 mint=vec3(.243,.922,.639);
    vec3 teal=vec3(.17,.78,.6);
    vec3 pale=vec3(.82,.98,.9);
    vec3 c=mix(deep,mint,smoothstep(.5,.66,sn));
    c=mix(c,teal,smoothstep(.72,.8,sn));
    c=mix(c,pale,smoothstep(.9,1.,sn)*.6);
    float inten=smoothstep(.44,.6,sn)*mix(1.,.7,smoothstep(.88,1.,sn));
    // The swath fades upward, its top rising toward the right like a wedge.
    float top=.38+.55*smoothstep(.45,1.,sn);
    float vf=smoothstep(top,top-.5,yy+.06*(fx-.5));
    float shade=mix(.7,1.08,smoothstep(0.,1.,fx));
    float grain=.94+.12*noise(q*.9);
    vec3 col=c*inten*vf*shade*grain*.85;
    float ex=fx*W*.95;
    float edge=exp(-pow(ex/1.1,2.))+exp(-pow((W-ex)/1.1,2.))*.3;
    col+=pale*edge*(.06+.5*inten*vf)*smoothstep(1.,.4,yy);
    gl_FragColor=vec4(col,1.);
    return;
  }else{
    // Dawn: the hero's 55deg beams again, rising from the bottom edge across the full width.
    float ah=.96;
    float ac=p.x*sin(ah)+p.y*cos(ah);
    float al=p.x*cos(ah)-p.y*sin(ah);
    float w2=noise(vec2(al*1.2,t*.04))*.08;
    // Seven beams with uneven spacing and brightness, each with a thin core.
    float ph=(ac+w2)*6.3+t*.08+.35*sin(ac*2.3+1.7);
    float id=floor((ph+1.5708)/6.2832);
    float m7=mod(id,7.);
    float lum=m7<1.?1.:m7<2.?.38:m7<3.?.62:m7<4.?.28:m7<5.?.72:m7<6.?.42:.55;
    float s=pow(.5+.5*sin(ph),6.)*lum;
    s+=pow(.5+.5*sin(ph),60.)*.45*lum;
    s*=.7+.3*noise(vec2(al*3.,t*.05));
    float m=smoothstep(1.,.0,uv.y);
    v=clamp((s*m+m*m*.35)*1.05,0.,.95);
  }
  // Smooth: interpolate along the ramp instead of stepping it, with a whisper of grain so the
  // long gradients don't band.
  float x=clamp(v,0.,1.)*6.;
  float k=floor(x);
  float f=fract(x);
  vec3 a0=mix(pick(u_a,k),pick(u_a,k+1.),f);
  vec3 b0=mix(pick(u_b,k),pick(u_b,k+1.),f);
  float side=clamp(uv.x+(noise(vec2(uv.y*3.,t*.03))-.5)*.4,0.,1.);
  vec3 col=mix(a0,b0,smoothstep(.2,.8,side));
  col+=(h(gl_FragCoord.xy+fract(t))-.5)/255.*1.5;
  gl_FragColor=vec4(col,1.);
}`;

/**
 * Soft light beams in WebGL, drawn at half the CSS size and scaled up smoothly.
 * Capped at 30fps, paused off screen and in hidden tabs, one still frame with reduced motion,
 * and the CSS background from `className` stands in if WebGL is unavailable.
 */
export function Beams({
  variant,
  className,
  scale = 2,
  still = false,
}: {
  variant: keyof typeof RAMPS;
  className?: string;
  scale?: number;
  /** Draw one frame and never animate. */
  still?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      depth: false,
      powerPreference: "low-power",
    });
    if (!gl) return;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        console.warn("beams shader:", gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const ramp = RAMPS[variant];
    gl.uniform3fv(u("u_a"), new Float32Array(ramp.left.flatMap(hex)));
    gl.uniform3fv(u("u_b"), new Float32Array(ramp.right.flatMap(hex)));
    gl.uniform1f(u("u_mode"), variant === "night" ? 0 : 1);
    const uRes = u("u_res");
    const uTime = u("u_time");
    // Start somewhere in the loop so the first frame is already composed.
    const t0 = performance.now() - 40_000;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width / scale));
      canvas.height = Math.max(1, Math.round(r.height / scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    };
    const draw = (now: number) => {
      gl.uniform1f(uTime, (now - t0) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    resize();
    draw(performance.now());
    canvas.dataset.ready = "";

    const frozen = still || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = 0;
    let visible = false;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / 30) return;
      last = now;
      draw(now);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (!frozen && visible && !document.hidden) raf = requestAnimationFrame(loop);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      run();
    });
    io.observe(canvas);
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(canvas);
    document.addEventListener("visibilitychange", run);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", run);
    };
  }, [variant, scale, still]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn(
        "pointer-events-none block size-full opacity-0 transition-opacity duration-700 data-ready:opacity-100",
        className,
      )}
    />
  );
}
