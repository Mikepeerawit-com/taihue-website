"use client";

import { useEffect, useRef } from "react";

const VERTEX = "attribute vec2 a;varying vec2 q;void main(){q=a;gl_Position=vec4(a,0.,1.);}";

/**
 * Turns the flat warehouse photo into a hall the camera can walk through: a floor, two walls,
 * a sloped roof and one column, measured from hero-warehouse.webp. Another photo needs new numbers.
 * `walk` runs from 0 to 1. At 0 the result is the photo itself, placed like `.scene img` in globals.css.
 */
const FRAGMENT = `precision highp float;
varying vec2 q;
uniform sampler2D photo;
uniform vec2 canvas, size;
uniform float walk;
void main() {
  vec2 c = vec2(q.x * .5 + .5, .5 - q.y * .5), vanish = vec2(.5305, .517);
  float shape = size.x / size.y, screen = canvas.x / canvas.y;
  float zoom = min(1., shape / screen);
  float room = max(0., (1. - screen / shape * zoom) * .5);
  float centre = clamp(screen < 1. ? .765 : vanish.x, .5 - room, .5 + room);
  float begun = smoothstep(0., .15, walk);
  vec2 d = vec2((c.x - .5) * screen * zoom + (centre - vanish.x) * shape, ((c.y - .5) * zoom + .5 - vanish.y) * mix(1., .97, begun));
  float ahead = walk * (screen < 1. ? 4.4 : 2.7);
  float ground = d.y > 1e-4 ? 1. / d.y : 1e4;
  float wall = 19. / max(abs(d.x), 1e-4);
  float slope = -d.y + .125 * abs(d.x);
  float roof = slope > 1e-4 ? 7.45 / slope : 1e4;
  float depth = min(min(ground, wall), min(roof, 110. - ahead));
  vec2 s = d * depth / (depth + ahead);
  float near = 6.2 - ahead;
  vec2 k = d * near / 6.2;
  if (depth > near - .2 && ((k.x > -.066 && k.x < 0. && k.y < .158) || (k.x > -.096 && k.x < .037 && k.y >= .153 && k.y < .207))) s = k;
  s.y += begun * mix(-.015, .0116, smoothstep(-.06, .03, s.y));
  gl_FragColor = vec4(texture2D(photo, vec2(s.x / shape + vanish.x, s.y + vanish.y)).rgb, 1.);
}`;

/** Prepares the drawing; returns functions that draw one frame and clear everything up, or null where WebGL is missing. */
function prepare(canvas: HTMLCanvasElement, photo: HTMLImageElement) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // goes away together with the program
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // One triangle that covers the whole canvas.
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo);
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  gl.uniform2f(gl.getUniformLocation(program, "size"), photo.naturalWidth, photo.naturalHeight);

  const canvasSize = gl.getUniformLocation(program, "canvas");
  const walk = gl.getUniformLocation(program, "walk");
  const draw = (position: number) => {
    const sharpness = Math.min(devicePixelRatio || 1, innerWidth < 768 ? 2 : 1.5);
    const width = Math.round(canvas.clientWidth * sharpness);
    const height = Math.round(canvas.clientHeight * sharpness);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    // Every time, as a new program on a canvas that already has its size does not know it yet.
    gl.viewport(0, 0, width, height);
    gl.uniform2f(canvasSize, width, height);
    gl.uniform1f(walk, position);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const clear = () => {
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  return { draw, clear };
}

/** A few steps into the hall, then slowly on and back. Scrolling walks further in. */
function destination(seconds: number) {
  const arrive = 0.36 * (1 - (1 - Math.min(1, seconds / 3)) ** 3);
  const stroll = 0.34 * (0.5 - 0.5 * Math.cos(Math.max(0, seconds - 2) * 0.25));
  return arrive + stroll + 0.3 * Math.min(1, Math.max(0, scrollY / innerHeight));
}

/** Walks while the canvas is on screen. Returns a function that ends the walk and shows the photo again. */
function startWalk(canvas: HTMLCanvasElement, photo: HTMLImageElement) {
  let scene: ReturnType<typeof prepare> = null;
  let frame = 0;
  let last = 0;
  let seconds = 0;
  let position = 0;

  const tick = (now: number) => {
    const step = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    seconds += step;
    position += (destination(seconds) - position) * (1 - Math.exp(-5 * step));
    scene?.draw(position);
    canvas.style.visibility = "visible";
    frame = requestAnimationFrame(tick);
  };
  const pause = () => {
    cancelAnimationFrame(frame);
    last = 0;
  };
  const watcher = new IntersectionObserver(([entry]) => {
    pause();
    if (entry.isIntersecting) frame = requestAnimationFrame(tick);
  });
  const end = () => {
    watcher.disconnect();
    pause();
    scene?.clear();
    scene = null;
    canvas.style.visibility = "hidden";
    canvas.removeEventListener("webglcontextlost", end);
  };

  let ended = false;
  canvas.addEventListener("webglcontextlost", end);
  photo.decode().then(
    () => {
      if (ended) return;
      scene = prepare(canvas, photo);
      if (scene) watcher.observe(canvas);
    },
    () => {}, // no photo, no walk
  );
  return () => {
    ended = true;
    end();
  };
}

/** The top photo of the home page. Without scripts, WebGL or with reduced motion it stays a still photo. */
export default function HeroScene({ alt }: { alt: string }) {
  const photo = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    let end: (() => void) | undefined;
    const update = () => {
      end?.();
      end = motion.matches && canvas.current && photo.current ? startWalk(canvas.current, photo.current) : undefined;
    };
    update();
    motion.addEventListener("change", update);
    return () => {
      motion.removeEventListener("change", update);
      end?.();
    };
  }, []);
  return (
    <div className="scene absolute inset-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={photo} src="/images/hero-warehouse.webp" alt={alt} width={1707} height={960} fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full" />
      {/* On paper the photo itself is printed: the canvas can come out black there */}
      <canvas ref={canvas} aria-hidden="true" className="print:hidden absolute inset-0 h-full w-full" style={{ visibility: "hidden" }} />
      <div className="shade absolute inset-0" aria-hidden="true" />
    </div>
  );
}
