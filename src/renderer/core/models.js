// 3D models people bring in (GLB, OBJ, STL). Kept in the project as data, turned into plain geometry once.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetOf } from './pictures.js';

const ready = new Map(), waiting = new Set();
let changed = () => {};
export const onModelLoaded = f => { changed = f; };

export function modelGeometry(id) {
  if (ready.has(id)) return ready.get(id);
  const a = assetOf(id);
  if (a?.data && !waiting.has(id)) { waiting.add(id); parseModel(a.data, a.name).then(g => { ready.set(id, g); changed(); }).catch(() => {}); }
  return null;
}
const bytes = url => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0)).buffer;

export async function parseModel(dataURL, name) {
  const buf = bytes(dataURL), ext = name.toLowerCase().split('.').pop(); let root;
  if (ext === 'stl') root = new THREE.Mesh(new STLLoader().parse(buf).rotateX(-Math.PI / 2));
  else if (ext === 'obj') root = new OBJLoader().parse(new TextDecoder().decode(buf));
  else if (ext === 'glb' || ext === 'gltf') root = (await new GLTFLoader().parseAsync(ext === 'gltf' ? new TextDecoder().decode(buf) : buf, '')).scene;
  else throw new Error('Use a .glb, .obj or .stl file.');
  root.updateMatrixWorld(true); const list = []; let tris = 0;
  root.traverse(o => { if (!o.isMesh) return; let g = o.geometry.clone(); if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); g.morphAttributes = {}; g.applyMatrix4(o.matrixWorld); if (!g.attributes.normal) g.computeVertexNormals(); g.clearGroups(); tris += g.attributes.position.count / 3; list.push(g); });
  if (!list.length) throw new Error('No 3D shapes were found in that file.');
  if (tris > 600000) throw new Error('That model is too detailed (over 600,000 triangles). Try a simpler version.');
  const g = list.length > 1 ? mergeGeometries(list, false) : list[0]; g.computeBoundingBox(); return g;
}
export const modelSize = g => g.boundingBox.getSize(new THREE.Vector3());
