import type * as THREE from 'three/webgpu';
import { Fn, float, texture, textureSize, vec2 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/**
 * How the sun's shadow map is read: a smooth tent three points of the map
 * wide, from four looks at it (Castaño's, from The Witness). Three.js' own
 * way takes five looks turned at random for every pixel, which breaks the
 * edges of the sun on a floor or a stair into a weave of dots.
 */
export const softEdge = (Fn as ShaderNode)(({ depthTexture, shadowCoord }: { depthTexture: THREE.DepthTexture; shadowCoord: ShaderNode }) => {
  const size = vec2(textureSize(texture(depthTexture) as ShaderNode) as ShaderNode) as ShaderNode;
  const at = shadowCoord.xy.mul(size).add(0.5) as ShaderNode;
  const corner = at.floor().toVar() as ShaderNode;
  const s = at.sub(corner).toVar() as ShaderNode;
  const weight = [s.mul(-2).add(3), s.mul(2).add(1)].map((v) => (v as ShaderNode).toVar()) as ShaderNode[];
  const place = [s.negate().add(2).div(weight[0]).sub(1), s.div(weight[1]).add(1)].map((v) => corner.sub(0.5).add(v).div(size).toVar()) as ShaderNode[];
  const sum = float(0).toVar() as ShaderNode;
  for (const i of [0, 1]) {
    for (const j of [0, 1]) sum.addAssign((texture(depthTexture, vec2(place[i].x, place[j].y)) as ShaderNode).compare(shadowCoord.z).mul(weight[i].x).mul(weight[j].y));
  }
  return sum.div(16);
});
