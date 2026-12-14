import * as THREE from 'three';

interface DebrisChunk {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rotSpeedX: number;
  rotSpeedZ: number;
}

export interface ShockwaveOptions {
  innerColor?: number;
  outerColor?: number;
  rockColor?: number;
  emberColor?: number;
  duration?: number;
}

export class EarthquakeShockwaveFX {
  public readonly root: THREE.Group;
  private readonly shaderMat: THREE.ShaderMaterial;
  private readonly ringPlane: THREE.Mesh;
  private readonly rockGeo: THREE.BufferGeometry;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly emberMat: THREE.MeshStandardMaterial;
  private readonly debris: DebrisChunk[] = [];
  private elapsed = 0;
  private readonly duration: number;

  constructor(x: number, z: number, radius: number, options?: ShockwaveOptions) {
    this.duration = options?.duration ?? 0.85;
    this.root = new THREE.Group();
    this.root.position.set(x, 0.08, z);

    // 1. Custom GLSL Expanding Ground-Ring Shockwave Shader
    this.shaderMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 0.0 },
        uInnerColor: { value: new THREE.Color(options?.innerColor ?? 0xfde047) },
        uOuterColor: { value: new THREE.Color(options?.outerColor ?? 0xea580c) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform vec3 uInnerColor;
        uniform vec3 uOuterColor;
        varying vec2 vUv;

        void main() {
          vec2 centered = (vUv - 0.5) * 2.0;
          float dist = length(centered);
          if (dist > 1.0) discard;

          float waveFront = clamp(uProgress * 1.12, 0.0, 1.0);
          float ringWidth = 0.22 * (1.0 - uProgress * 0.45);
          float ringMask = smoothstep(waveFront - ringWidth, waveFront - ringWidth * 0.35, dist)
                         * (1.0 - smoothstep(waveFront - 0.04, waveFront + 0.03, dist));

          // Secondary inner stone fracture ripple
          float innerWave = clamp(uProgress * 0.78, 0.0, 1.0);
          float innerMask = smoothstep(innerWave - 0.09, innerWave - 0.02, dist)
                          * (1.0 - smoothstep(innerWave, innerWave + 0.03, dist)) * 0.65;

          float angle = atan(centered.y, centered.x);
          float crackNoise = 0.75 + 0.25 * sin(angle * 14.0 + dist * 10.0);

          float intensity = (ringMask + innerMask) * crackNoise;
          float fadeOut = 1.0 - smoothstep(0.55, 1.0, uProgress);
          vec3 col = mix(uOuterColor, uInnerColor, ringMask * 0.8 + 0.2);

          gl_FragColor = vec4(col, intensity * fadeOut * 0.92);
        }
      `,
    });

    this.ringPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2.05, radius * 2.05),
      this.shaderMat
    );
    this.ringPlane.rotation.x = -Math.PI / 2;
    this.root.add(this.ringPlane);

    // 2. Point-Based Stone Debris Explosion Chunks
    this.rockGeo = new THREE.DodecahedronGeometry(0.24, 0);
    this.rockMat = new THREE.MeshStandardMaterial({
      color: options?.rockColor ?? 0x6b5c4d,
      roughness: 0.9,
      metalness: 0.08,
    });
    this.emberMat = new THREE.MeshStandardMaterial({
      color: options?.emberColor ?? 0xf97316,
      emissive: options?.outerColor ?? 0xea580c,
      emissiveIntensity: 1.6,
    });

    const count = 26;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.rockGeo, i % 4 === 0 ? this.emberMat : this.rockMat);
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      const speed = 3.5 + Math.random() * (radius * 0.85);
      mesh.position.set(Math.cos(ang) * 0.6, 0.25, Math.sin(ang) * 0.6);
      mesh.scale.setScalar(0.6 + Math.random() * 0.9);
      mesh.castShadow = true;
      this.root.add(mesh);

      this.debris.push({
        mesh,
        vx: Math.cos(ang) * speed,
        vy: 4.5 + Math.random() * 5.2,
        vz: Math.sin(ang) * speed,
        rotSpeedX: (Math.random() - 0.5) * 12,
        rotSpeedZ: (Math.random() - 0.5) * 12,
      });
    }
  }

  public update(dt: number): boolean {
    this.elapsed += dt;
    const progress = Math.min(1, this.elapsed / this.duration);
    this.shaderMat.uniforms.uProgress.value = progress;

    for (const chunk of this.debris) {
      chunk.vy -= 18.0 * dt;
      chunk.mesh.position.x += chunk.vx * dt;
      chunk.mesh.position.y = Math.max(0.05, chunk.mesh.position.y + chunk.vy * dt);
      chunk.mesh.position.z += chunk.vz * dt;
      chunk.mesh.rotation.x += chunk.rotSpeedX * dt;
      chunk.mesh.rotation.z += chunk.rotSpeedZ * dt;
      const fadeScale = Math.max(0.01, 1 - Math.max(0, progress - 0.55) / 0.45);
      chunk.mesh.scale.setScalar(fadeScale);
    }

    return this.elapsed < this.duration;
  }

  public dispose(): void {
    this.ringPlane.geometry.dispose();
    this.shaderMat.dispose();
    this.rockGeo.dispose();
    this.rockMat.dispose();
    this.emberMat.dispose();
  }
}
