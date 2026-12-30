import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** Soft contact shadows where surfaces meet, worked out from the depth buffer. */
class ContactPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera; this.quad = new FullScreenQuad(); this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.ao = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: vert, uniforms: { tDepth: { value: null }, inv: { value: new THREE.Matrix4() }, proj: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() } }, fragmentShader: `
      varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 inv, proj; uniform vec2 px;
      vec3 at(vec2 uv){ vec4 p = inv * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2. - 1., 1.); return p.xyz / p.w; }
      void main(){
        float d = texture2D(tDepth, vUv).x; if (d >= .99999) { gl_FragColor = vec4(1., 1e3, 0., 1.); return; }
        vec3 p = at(vUv);
        vec3 r = at(vUv + vec2(px.x, 0.)) - p, l = p - at(vUv - vec2(px.x, 0.)), u = at(vUv + vec2(0., px.y)) - p, b = p - at(vUv - vec2(0., px.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
        vec2 q = mod(gl_FragCoord.xy, 4.); float a0 = (q.x + q.y * 4.) / 16. * 6.2832, o = 0.;
        float R = .34, s = clamp(R * proj[1][1] / -p.z * .5, 0., .2);
        for (int i = 0; i < 14; i++) { float t = (float(i) + .5) / 14., a = a0 + float(i) * 2.4; vec2 k = vec2(cos(a), sin(a)) * s * sqrt(t); k.x *= px.x / px.y; vec3 v = at(vUv + k) - p; float L = dot(v, v); o += max(0., dot(v, n) - .012) / (L + .01) * smoothstep(R * R, 0., L); }
        gl_FragColor = vec4(clamp(1. - o * .085, 0., 1.), -p.z, 0., 1.);
      }` });
    this.mix = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: vert, uniforms: { tDiffuse: { value: null }, tAO: { value: null }, px: { value: new THREE.Vector2() } }, fragmentShader: `
      varying vec2 vUv; uniform sampler2D tDiffuse, tAO; uniform vec2 px;
      void main(){ vec2 c = texture2D(tAO, vUv).xy; float s = 0., w = 0.; for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 a = texture2D(tAO, vUv + (vec2(x, y) + .5) * px).xy; float k = step(abs(a.y - c.y), .05 + c.y * .02); s += a.x * k; w += k; }
        vec4 col = texture2D(tDiffuse, vUv); float ao = w > 0. ? s / w : c.x; float lum = dot(col.rgb, vec3(.3, .6, .1)); gl_FragColor = vec4(col.rgb * mix(ao, 1., smoothstep(1., 2.5, lum)), col.a); }` });
  }
  setSize(w, h) { this.target.setSize(w, h); this.ao.uniforms.px.value.set(1 / w, 1 / h); this.mix.uniforms.px.value.set(1 / w, 1 / h); }
  render(renderer, write, read) {
    const u = this.ao.uniforms; u.tDepth.value = read.depthTexture; u.inv.value.copy(this.camera.projectionMatrixInverse); u.proj.value.copy(this.camera.projectionMatrix);
    this.quad.material = this.ao; renderer.setRenderTarget(this.target); this.quad.render(renderer);
    this.mix.uniforms.tDiffuse.value = read.texture; this.mix.uniforms.tAO.value = this.target.texture;
    this.quad.material = this.mix; renderer.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(renderer);
  }
  dispose() { this.target.dispose(); this.ao.dispose(); this.mix.dispose(); this.quad.dispose(); }
}

/** Low draws straight to the screen. Medium adds glow. High adds contact shadows too. */
export function makeComposer(renderer, scene, camera, quality, w, h) {
  if (quality === 'low') return null;
  const pr = renderer.getPixelRatio(), rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 4 });
  if (quality === 'high') rt.depthTexture = new THREE.DepthTexture(w * pr, h * pr, THREE.UnsignedIntType);
  const c = new EffectComposer(renderer, rt);
  c.setPixelRatio(pr); c.setSize(w, h);
  c.addPass(new RenderPass(scene, camera));
  if (quality === 'high') c.addPass(new ContactPass(camera));
  c.addPass(new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.22, 0.45, 1.15));
  c.addPass(new OutputPass());
  return c;
}
